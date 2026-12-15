#!/usr/bin/env node
/**
 * One-time setup for the LanguageModel integration tests / recordings:
 * downloads Chrome's on-device model (Gemini Nano, a few GB) into a persistent profile
 * and checks that it answers a prompt.
 *
 *   node scripts/setup-local-model.mjs [--profile .chrome-ai-profile] [--headed]
 *
 * Env: CHROME_AI_PATH (branded Google Chrome), CHROME_AI_PROFILE (profile dir).
 */
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { chromeAiLaunchOptions, ensureLocalModel, findChrome, LANGUAGE_OPTIONS } from './chrome-ai.mjs';

const argv = process.argv.slice(2);
const flag = (n) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const profile = resolve(flag('profile') ?? process.env.CHROME_AI_PROFILE ?? '.chrome-ai-profile');
const chrome = findChrome();
if (!chrome) {
  console.error('Google Chrome not found. Install it or set CHROME_AI_PATH.');
  process.exit(2);
}

const server = createServer((_q, r) => {
  r.writeHead(200, { 'content-type': 'text/html' });
  r.end('<!doctype html><title>local model setup</title><body style="height:100vh">setup</body>');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

console.log(`[setup] Chrome: ${chrome}\n[setup] profile: ${profile}`);
const ctx = await chromium.launchPersistentContext(profile, chromeAiLaunchOptions({ executablePath: chrome, headless: !argv.includes('--headed') }));
let code = 0;
try {
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto(url);
  const a = await ensureLocalModel(page);
  if (a !== 'available') throw new Error(`model not available (${a}). The device may not meet Chrome's requirements (≥16 GB RAM / 4 cores or a GPU with >4 GB VRAM, ≥22 GB free disk).`);
  const t0 = Date.now();
  const answer = await page.evaluate(async (o) => {
    const s = await LanguageModel.create(o);
    const r = await s.prompt('Reply with exactly one word: ready');
    s.destroy();
    return r;
  }, LANGUAGE_OPTIONS);
  console.log(`[setup] model answered "${answer.trim()}" in ${Date.now() - t0} ms — ready.`);
} catch (e) {
  console.error('[setup] failed:', e.message);
  code = 1;
} finally {
  await ctx.close();
  server.close();
}
process.exit(code);
