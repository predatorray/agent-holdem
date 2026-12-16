#!/usr/bin/env node
/**
 * Record a tournament to video with Playwright.
 *
 *   npm run build && node scripts/record.mjs --players '[{"name":"A","provider":"local"},{"name":"B","provider":"bot"}]'
 *
 * Options (CLI flag or env var):
 *   --players <json|@file>     PLAYERS        Player list (AgentConfig[]). Default: 2 local + 2 bots.
 *                              A player may set "persona": "maniac" | "shark" | "cowboy" | "bluffer" | "bully" | "robot" | "random".
 *   --hands <n>                MAX_HANDS      Stop after n hands (0 = until one winner). Default 0.
 *   --seed <n>                 SEED           Deterministic seed. Default random.
 *   --speed <ms>               SPEED_MS       Delay per action. Default 700.
 *   --stack <n>                STARTING_STACK Default 10000.
 *   --bbs <n>                  STARTING_BBS   Starting stack in big blinds (100 deep, 20–30 turbo). Default 100.
 *   --hands-per-level <n>      HANDS_PER_LEVEL Default 10.
 *   --title <text>             TITLE
 *   --out <dir>                OUT_DIR        Default recordings/
 *   --timeout-min <n>          TIMEOUT_MIN    Hard limit for the whole run. Default 60.
 *   --url <url>                APP_URL        Use a deployed app instead of serving dist/.
 *   --channel <chrome|...>     BROWSER_CHANNEL Use an installed Chrome (needed for the built-in LanguageModel).
 *                              Or set CHROME_AI_PATH. The model is kept in CHROME_AI_PROFILE (default .chrome-ai-profile);
 *                              download it once with `npm run setup:local-model`.
 *   --strict                   STRICT=1       Fail instead of falling back to the bot when an agent can't start.
 *
 * API keys come from the environment only (never from the players JSON in CI):
 *   OPENAI_API_KEY, ANTHROPIC_API_KEY, optional OPENAI_BASE_URL, ANTHROPIC_BASE_URL.
 *   A player may set "apiKeyEnv": "SOME_ENV_NAME" to use a different secret.
 */
import { createServer } from 'node:http';
import { readFile, mkdir, rename, writeFile, readdir, stat, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { chromeAiLaunchOptions } from './chrome-ai.mjs';

// ------------------------------------------------------------------ args
const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  const src = await readFile(new URL(import.meta.url), 'utf8');
  console.log(src.split('*/')[0].replace(/^#!.*\n\/\*\*?/, '').replace(/^ \* ?/gm, ''));
  process.exit(0);
}
function arg(name, env, def) {
  const i = argv.indexOf(`--${name}`);
  if (i >= 0) {
    const v = argv[i + 1];
    return v === undefined || v.startsWith('--') ? 'true' : v;
  }
  if (env && process.env[env] !== undefined && process.env[env] !== '') return process.env[env];
  return def;
}

async function readPlayers() {
  let raw = arg('players', 'PLAYERS', '');
  if (!raw) {
    return [
      { name: 'Nano-1', provider: 'local' },
      { name: 'Nano-2', provider: 'local' },
      { name: 'TightBot', provider: 'bot', botStyle: 'tight' },
      { name: 'AggroBot', provider: 'bot', botStyle: 'aggressive' },
    ];
  }
  if (raw.startsWith('@')) raw = await readFile(raw.slice(1), 'utf8');
  const players = JSON.parse(raw);
  if (!Array.isArray(players) || players.length < 2) throw new Error('players must be an array of at least 2 players');
  return players;
}

const players = (await readPlayers()).map((p, i) => {
  const out = { ...p };
  delete out.apiKey; // never accept keys inline
  const envName = p.apiKeyEnv || (p.provider === 'openai' ? 'OPENAI_API_KEY' : p.provider === 'anthropic' ? 'ANTHROPIC_API_KEY' : null);
  if (envName && process.env[envName]) out.apiKey = process.env[envName];
  if (!out.baseUrl && p.provider === 'openai' && process.env.OPENAI_BASE_URL) out.baseUrl = process.env.OPENAI_BASE_URL;
  if (!out.baseUrl && p.provider === 'anthropic' && process.env.ANTHROPIC_BASE_URL) out.baseUrl = process.env.ANTHROPIC_BASE_URL;
  delete out.apiKeyEnv;
  out.id = out.id || `p${i + 1}`;
  if ((p.provider === 'openai' || p.provider === 'anthropic') && !out.apiKey && !out.baseUrl) {
    console.warn(`[record] warning: no API key for ${p.name ?? out.id} (${p.provider}); set ${envName}`);
  }
  return out;
});

const strict = arg('strict', 'STRICT', '') === 'true' || process.env.STRICT === '1';
const config = {
  title: arg('title', 'TITLE', "Agent Hold'em"),
  players,
  startingStack: Number(arg('stack', 'STARTING_STACK', 10000)),
  startingBigBlinds: Number(arg('bbs', 'STARTING_BBS', 100)),
  handsPerLevel: Number(arg('hands-per-level', 'HANDS_PER_LEVEL', 10)),
  maxHands: Number(arg('hands', 'MAX_HANDS', 0)),
  seed: Number(arg('seed', 'SEED', Math.floor(Math.random() * 1e9))),
  actionDelayMs: Number(arg('speed', 'SPEED_MS', 700)),
  anteType: arg('antes', 'ANTE_TYPE', 'bigBlind'),
  fallbackToBot: !strict,
  showHoleCards: true,
  record: true,
  autoStart: true,
};
const outDir = resolve(arg('out', 'OUT_DIR', 'recordings'));
const timeoutMin = Number(arg('timeout-min', 'TIMEOUT_MIN', 60));
const channel = arg('channel', 'BROWSER_CHANNEL', '');
const appUrl = arg('url', 'APP_URL', '');

// ------------------------------------------------------------------ static server for dist/
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
async function serveDist() {
  const root = resolve('dist');
  if (!existsSync(join(root, 'index.html'))) throw new Error('dist/index.html not found — run `npm run build` first');
  const server = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = join(root, p);
      if (!file.startsWith(root)) throw new Error('bad path');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

// ------------------------------------------------------------------ run
await mkdir(outDir, { recursive: true });
const { server, url } = appUrl ? { server: null, url: appUrl } : await serveDist();
const headless = !process.env.HEADED;
const extraArgs = ['--autoplay-policy=no-user-gesture-required', ...(process.env.CHROME_FLAGS ? process.env.CHROME_FLAGS.split(' ') : [])];
// Branded Chrome (channel or CHROME_AI_PATH) → enable the built-in LanguageModel; see scripts/chrome-ai.mjs.
const useChromeAi = !!channel || !!process.env.CHROME_AI_PATH;
const launchOpts = useChromeAi
  ? chromeAiLaunchOptions({ executablePath: process.env.CHROME_AI_PATH, channel, headless, extraArgs })
  : { headless, args: extraArgs, ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}) };
// Honour HTTPS_PROXY (e.g. corporate or sandbox egress proxies): browsers launched by Playwright ignore it otherwise.
const httpsProxy = process.env.HTTPS_PROXY || process.env.https_proxy;
// Only the local game server bypasses the proxy (RECORD_PROXY_BYPASS to override); NO_PROXY lists can contain API hosts.
if (httpsProxy) launchOpts.proxy = { server: httpsProxy, bypass: process.env.RECORD_PROXY_BYPASS || 'localhost,127.0.0.1' };
// The on-device model lives in the Chrome profile: reuse one so it is downloaded only once.
const userDataDir = process.env.CHROME_USER_DATA_DIR || (useChromeAi ? resolve(process.env.CHROME_AI_PROFILE ?? '.chrome-ai-profile') : '');
if (userDataDir) console.log('[record] using persistent profile', userDataDir);

const videoDir = join(outDir, '.video');
const contextOpts = {
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: videoDir, size: { width: 1280, height: 720 } },
};
let browser = null;
let context;
if (userDataDir) {
  context = await chromium.launchPersistentContext(userDataDir, { ...launchOpts, ...contextOpts });
} else {
  browser = await chromium.launch(launchOpts);
  context = await browser.newContext(contextOpts);
}

const page = context.pages()[0] ?? (await context.newPage());
// Video time 0 ≈ when the page (and its video) is created; transcript times are converted relative to this.
const videoStartedAt = Date.now();
await page.addInitScript((cfg) => {
  window.__AGENT_HOLDEM_CONFIG__ = cfg;
  window.__AGENT_HOLDEM_WAIT_FOR_CLICK__ = true;
}, config);
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') console.log(`[page ${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => console.log('[page error]', e.message));
if (process.env.RECORD_DEBUG_NET) {
  // Debug: log model API calls (status, header NAMES only — never values — and error bodies).
  page.on('response', async (res) => {
    const u = res.url();
    if (!/api\.anthropic\.com|api\.openai\.com|openrouter\.ai|googleapis\.com/.test(u)) return;
    const req = res.request();
    const names = Object.keys(await req.allHeaders()).filter((h) => /auth|key|anthropic|origin/.test(h)).join(',');
    const body = res.status() >= 400 ? (await res.text().catch(() => '')).slice(0, 300) : '';
    console.log(`[net] ${req.method()} ${u.replace(/\?.*/, '')} → ${res.status()} [${names}] ${body}`);
  });
}

const started = Date.now();
console.log(`[record] seed=${config.seed} players=${players.map((p) => `${p.name ?? p.id}:${p.provider}${p.model ? '/' + p.model : ''}`).join(', ')}`);
await page.goto(url + (url.includes('?') ? '&' : '?') + 'record=1');
await page.waitForLoadState('networkidle').catch(() => {});
await page.mouse.click(640, 700); // user gesture → starts the tournament

let state = 'running';
let lastLog = 0;
try {
  while (Date.now() - started < timeoutMin * 60_000) {
    state = await page.evaluate(() => window.__AGENT_HOLDEM_STATE__ ?? 'idle');
    if (state === 'finished' || state === 'error' || state === 'stopped') break;
    if (Date.now() - lastLog > 30_000) {
      lastLog = Date.now();
      const info = await page.evaluate(() => document.querySelector('body')?.innerText.match(/HAND\s*#(\d+)/)?.[1]);
      console.log(`[record] ${Math.round((Date.now() - started) / 1000)}s elapsed, hand #${info ?? '?'}`);
    }
    await page.waitForTimeout(1000);
  }
} catch (e) {
  console.error('[record] error while waiting:', e.message);
  state = 'error';
}
if (state !== 'finished' && state !== 'error') {
  console.warn(`[record] time limit reached (${timeoutMin} min) — stopping`);
  state = 'timeout';
}
// Let the final state (winner banner) stay on screen.
await page.waitForTimeout(4000);
const result = await page.evaluate(() => window.__AGENT_HOLDEM_RESULT__ ?? null);
const transcript = await page.evaluate(() => (window.__AGENT_HOLDEM_TRANSCRIPT__ ? window.__AGENT_HOLDEM_TRANSCRIPT__() : null)).catch(() => null);
await page.screenshot({ path: join(outDir, 'final.png') });
const video = page.video();
await context.close();
if (browser) await browser.close();
server?.close();

// ------------------------------------------------------------------ outputs
const webm = join(outDir, 'tournament.webm');
if (video) {
  await rename(await video.path(), webm);
} else {
  const files = (await readdir(videoDir)).filter((f) => f.endsWith('.webm'));
  if (files[0]) await rename(join(videoDir, files[0]), webm);
}
let mp4 = null;
const ff = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(outDir, 'tournament.mp4')]);
if (ff.status === 0) mp4 = join(outDir, 'tournament.mp4');
else console.warn('[record] ffmpeg conversion skipped:', ff.error?.message ?? ff.stderr?.toString().slice(0, 300));

await writeFile(join(outDir, 'results.json'), JSON.stringify({ state, ...(result ?? {}) }, null, 2));
if (transcript) await writeTranscript(transcript);

/** transcript.json (machine-readable) + transcript.md (human-readable), times as seconds into the video. */
async function writeTranscript(tr) {
  const vt = (ms) => (typeof ms === 'number' ? Math.max(0, Math.round((ms - videoStartedAt) / 100) / 10) : undefined);
  const out = {
    ...tr,
    videoStartedAt,
    note: 'videoTime = seconds from the start of tournament.mp4 / tournament.webm (±0.5 s).',
    hands: tr.hands.map((h) => ({ ...h, videoStart: vt(h.startedAt), videoEnd: vt(h.endedAt) })),
    decisions: tr.decisions.map((d) => ({ ...d, videoThinkingStart: vt(d.startedAt), videoTime: vt(d.time) })),
    log: tr.log.map((e) => ({ ...e, videoTime: vt(e.time) })),
  };
  await writeFile(join(outDir, 'transcript.json'), JSON.stringify(out, null, 2));
  const mmss = (t) => (t === undefined ? '--:--' : `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`);
  const L = [`# ${tr.title ?? 'Tournament'} — transcript`, '', `Seed ${tr.seed}. Times are positions in the video (mm:ss).`, '', '## Players', ''];
  for (const p of tr.players) L.push(`- **${p.name}**: ${p.provider}${p.model ? ` · ${p.model}` : ''}${p.effort ? ` · effort ${p.effort}` : ''}${p.persona ? ` · character ${p.persona}` : ''} → place ${p.place ?? '?'}, ${p.finalChips ?? '?'} chips`);
  for (const h of out.hands) {
    L.push('', `## Hand #${h.handNumber} (${mmss(h.videoStart)}–${mmss(h.videoEnd)}) · blinds ${h.smallBlind}/${h.bigBlind}${h.ante ? ` ante ${h.ante}` : ''} · button ${h.button}`, '');
    L.push(h.players.map((p) => `${p.name} [${p.position}] ${p.holeCards.join(' ')} (${p.startStack}→${p.endStack ?? '?'})`).join(' · '), '');
    for (const d of out.decisions.filter((x) => x.handNumber === h.handNumber)) {
      const extra = [d.correction && `corrected: ${d.correction}`, d.error && `ERROR: ${d.error}`, d.toolCalls.length > 1 && `tools: ${d.toolCalls.map((c) => c.name).join(', ')}`]
        .filter(Boolean)
        .join('; ');
      L.push(`- ${mmss(d.videoThinkingStart)}→${mmss(d.videoTime)} (${(d.latencyMs / 1000).toFixed(1)} s) **${d.player}** [${d.street}, ${d.holeCards.join(' ')}${d.board.length ? ` | ${d.board.join(' ')}` : ''}, pot ${d.pot}, to call ${d.toCall}]: **${d.action}**${extra ? ` _(${extra})_` : ''}`);
      if (d.reasoning) L.push(`  > ${d.reasoning.replace(/\n+/g, ' ')}`);
    }
    for (const e of out.log.filter((x) => x.handNumber === h.handNumber && (x.kind === 'street' || x.kind === 'win' || x.kind === 'elim'))) L.push(`- ${mmss(e.videoTime)} ${e.text}`);
  }
  await writeFile(join(outDir, 'transcript.md'), L.join('\n') + '\n');
}

const lines = [`## Agent Hold'em recording`, '', `State: **${state}** · seed \`${config.seed}\` · duration ${Math.round((Date.now() - started) / 1000)}s`, ''];
if (result?.standings) {
  lines.push('| # | Player | Agent | Chips | Out at hand | Decisions | Avg s/decision | Errors | Corrections |', '|---|---|---|---|---|---|---|---|---|');
  for (const s of result.standings) {
    const avg = s.stats.decisions ? (s.stats.totalLatencyMs / s.stats.decisions / 1000).toFixed(2) : '–';
    lines.push(`| ${s.place} | ${s.name} | ${s.provider}${s.model ? ' · ' + s.model : ''} | ${s.chips} | ${s.eliminatedAtHand ?? '–'} | ${s.stats.decisions} | ${avg} | ${s.stats.errors} | ${s.stats.corrections} |`);
  }
} else if (result?.error) {
  lines.push(`Error: ${result.error}`);
}
const summary = lines.join('\n') + '\n';
await writeFile(join(outDir, 'summary.md'), summary);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
console.log(summary);
for (const f of [webm, mp4].filter(Boolean)) console.log(`[record] wrote ${f} (${((await stat(f)).size / 1e6).toFixed(1)} MB)`);
process.exit(state === 'finished' ? 0 : 1);
