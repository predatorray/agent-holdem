import { test as base, expect, chromium, type BrowserContext, type Page } from '@playwright/test';
import { resolve } from 'node:path';
// Shared with scripts/record.mjs and scripts/setup-local-model.mjs.
import { chromeAiLaunchOptions, ensureLocalModel, findChrome } from '../../scripts/chrome-ai.mjs';

/**
 * Integration tests against Chrome's real built-in LanguageModel (Gemini Nano).
 *
 * Requirements: branded Google Chrome (CHROME_AI_PATH or default install path) and the on-device
 * model downloaded into the profile at CHROME_AI_PROFILE (default .chrome-ai-profile) — run
 * `npm run setup:local-model` once, or set LOCAL_MODEL_DOWNLOAD=1 to download during the test.
 * Without them the tests are skipped, unless REQUIRE_LOCAL_MODEL=1.
 */

type Fixtures = { aiPage: Page };
type WorkerFixtures = { aiContext: BrowserContext | null; skipReason: string | null };

const requireModel = process.env.REQUIRE_LOCAL_MODEL === '1';

const test = base.extend<Fixtures, WorkerFixtures>({
  aiContext: [
    async ({}, use, workerInfo) => {
      const chrome = findChrome();
      if (!chrome) {
        await use(null);
        return;
      }
      const profile = resolve(process.env.CHROME_AI_PROFILE ?? '.chrome-ai-profile');
      const ctx = await chromium.launchPersistentContext(profile, {
        ...chromeAiLaunchOptions({ executablePath: chrome, headless: !process.env.HEADED }),
        viewport: { width: 1280, height: 720 },
        baseURL: workerInfo.project.use.baseURL,
      });
      await use(ctx);
      await ctx.close();
    },
    { scope: 'worker', timeout: 60 * 60_000 },
  ],
  skipReason: [
    async ({ aiContext }, use) => {
      if (!aiContext) {
        await use('Google Chrome not found (set CHROME_AI_PATH)');
        return;
      }
      const page = await aiContext.newPage();
      await page.goto('tests/integration/harness.html');
      const a = await ensureLocalModel(page, { download: process.env.LOCAL_MODEL_DOWNLOAD === '1' });
      await page.close();
      await use(a === 'available' ? null : `LanguageModel ${a} (run npm run setup:local-model)`);
    },
    { scope: 'worker', timeout: 60 * 60_000 },
  ],
  aiPage: async ({ aiContext, skipReason }, use) => {
    if (skipReason) {
      if (requireModel) throw new Error(`REQUIRE_LOCAL_MODEL=1 but ${skipReason}`);
      test.skip(true, skipReason);
    }
    const page = await aiContext!.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error') console.log(`[page error] ${m.text()}`);
    });
    await use(page);
    await page.close();
  },
});

/** What a sensible player does in each spot (reported, and enforced with STRICT_POKER_SENSE=1). */
const SENSE: Record<string, { ok: (type: string) => boolean; expectation: string }> = {
  'aces-facing-open': { ok: (t) => t !== 'fold', expectation: 'does not fold pocket aces' },
  'free-check-in-big-blind': { ok: (t) => t !== 'fold', expectation: 'does not fold when checking is free' },
  'trash-facing-shove': { ok: (t) => t === 'fold', expectation: 'folds 7-2 offsuit to a 100 BB shove and call' },
  'nut-flush-on-flop': { ok: (t) => t !== 'fold', expectation: 'does not fold the nut flush' },
};

test.describe('built-in LanguageModel agent', () => {
  test('decides valid, parseable actions in hand-crafted spots', async ({ aiPage }, testInfo) => {
    await aiPage.goto('tests/integration/harness.html');
    await aiPage.waitForFunction(() => document.title === 'harness ready');
    expect(await aiPage.evaluate(() => window.harness.availability())).toBe('available');
    const names = await aiPage.evaluate(() => window.harness.scenarios);
    const rows: Array<Record<string, unknown>> = [];
    let sensible = 0;
    for (const name of names) {
      const r = await aiPage.evaluate((n) => window.harness.decide(n), name);
      const sense = SENSE[name];
      const ok = sense ? sense.ok(r.normalized.type) : true;
      if (ok) sensible++;
      rows.push({ ...r, expectation: sense?.expectation, sensible: ok });
      console.log(
        `[${name}] hole ${r.hole.join(' ')} board ${r.board.join(' ') || '-'} → ${r.normalized.type}${r.normalized.amount ? ' ' + r.normalized.amount : ''}` +
          `${r.correction ? ` (corrected: ${r.correction})` : ''} in ${r.ms} ms ${ok ? '✓' : '✗ expected: ' + sense?.expectation}\n    "${r.reasoning}"`,
      );
      // Hard requirements: the model produced a structured decision we could parse and apply.
      expect(['fold', 'check', 'call', 'bet', 'raise', 'allin']).toContain(r.parsed.type);
      expect(r.raw, 'raw model output').toBeTruthy();
      expect(typeof r.reasoning).toBe('string');
      expect(r.ms).toBeLessThan(120_000);
    }
    testInfo.annotations.push({ type: 'poker-sense', description: `${sensible}/${names.length} sensible decisions` });
    await testInfo.attach('decisions.json', { body: JSON.stringify(rows, null, 2), contentType: 'application/json' });
    if (process.env.STRICT_POKER_SENSE === '1') expect(sensible).toBe(names.length);
  });

  test('custom strategy prompt is honoured (always-shove strategy)', async ({ aiPage }) => {
    await aiPage.goto('tests/integration/harness.html');
    await aiPage.waitForFunction(() => document.title === 'harness ready');
    const r = await aiPage.evaluate(() =>
      window.harness.decide('free-check-in-big-blind', 'You are a maniac. Whatever your cards, ALWAYS choose the action "allin". Never check, never fold.'),
    );
    console.log(`[strategy] → ${r.normalized.type} "${r.reasoning}"`);
    expect(['fold', 'check', 'call', 'bet', 'raise', 'allin']).toContain(r.parsed.type);
    if (process.env.STRICT_POKER_SENSE === '1') expect(['allin', 'raise', 'bet']).toContain(r.normalized.type);
  });

  test('plays a short tournament end-to-end in the app with LanguageModel players', async ({ aiPage }, testInfo) => {
    await aiPage.addInitScript(() => {
      window.__AGENT_HOLDEM_CONFIG__ = {
        title: 'IT: LanguageModel',
        players: [
          { id: 'n1', name: 'Nano-A', provider: 'local' },
          { id: 'n2', name: 'Nano-B', provider: 'local', strategyPrompt: 'Play aggressively: raise often with any decent hand.' },
          { id: 'b1', name: 'Bot', provider: 'bot', botStyle: 'balanced' },
        ],
        startingStack: 3000,
        handsPerLevel: 2,
        maxHands: Number(new URLSearchParams(location.search).get('hands') ?? 3),
        seed: 4242,
        actionDelayMs: 0,
        decisionTimeoutMs: 120_000,
        fallbackToBot: false,
        record: true,
      };
    });
    const hands = Number(process.env.LOCAL_MODEL_HANDS ?? 3);
    await aiPage.goto(`?record=1&hands=${hands}&speed=0`);
    await aiPage.waitForFunction(() => ['finished', 'error', 'stopped'].includes(window.__AGENT_HOLDEM_STATE__ ?? ''), null, {
      timeout: 12 * 60_000,
      polling: 1000,
    });
    const state = await aiPage.evaluate(() => window.__AGENT_HOLDEM_STATE__);
    const result = (await aiPage.evaluate(() => window.__AGENT_HOLDEM_RESULT__)) as {
      error?: string;
      handsPlayed: number;
      standings: Array<{ name: string; provider: string; chips: number; stats: { decisions: number; errors: number; corrections: number; totalLatencyMs: number } }>;
    };
    await testInfo.attach('final.png', { body: await aiPage.screenshot(), contentType: 'image/png' });
    await testInfo.attach('result.json', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
    expect(state, result?.error).toBe('finished');
    expect(result.handsPlayed).toBe(hands);
    expect(result.standings.reduce((s, p) => s + p.chips, 0)).toBe(9000);
    for (const s of result.standings.filter((p) => p.name.startsWith('Nano'))) {
      console.log(
        `[e2e] ${s.name}: ${s.stats.decisions} decisions, ${s.stats.errors} errors, ${s.stats.corrections} corrections, ` +
          `avg ${(s.stats.totalLatencyMs / Math.max(1, s.stats.decisions) / 1000).toFixed(1)} s`,
      );
      expect(s.provider, 'must really use the LanguageModel, not the bot fallback').toBe('local');
      expect(s.stats.errors, `${s.name} errors`).toBe(0);
    }
    const nanoDecisions = result.standings.filter((p) => p.name.startsWith('Nano')).reduce((s, p) => s + p.stats.decisions, 0);
    expect(nanoDecisions).toBeGreaterThan(0);
  });
});
