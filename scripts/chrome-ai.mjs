/**
 * Launch options for Google Chrome with the built-in AI (Prompt API / LanguageModel) working
 * under Playwright. Shared by scripts/record.mjs, scripts/setup-local-model.mjs and the
 * integration tests.
 *
 * Why this is needed — several Playwright default flags break Chrome's on-device model:
 *  - `--disable-features=…,OptimizationHints,…` disables the optimization guide that hosts the
 *    on-device model service ("Unable to create a text session because the service is not running").
 *    We pass our own `--disable-features` later on the command line; Chrome keeps the last one.
 *  - `--disable-field-trial-config`, `--disable-component-update`, `--disable-background-networking`
 *    stop the model from being configured/downloaded.
 * Branded Google Chrome is required (Playwright's bundled Chromium / Chrome for Testing do not ship it).
 */
import { existsSync } from 'node:fs';

export const CHROME_AI_FEATURES = 'OptimizationGuideOnDeviceModel:BypassPerfRequirement/true,PromptAPIForGeminiNano';

export const CHROME_AI_IGNORED_DEFAULT_ARGS = [
  '--disable-field-trial-config',
  '--disable-component-update',
  '--disable-background-networking',
  '--disable-component-extensions-with-background-pages',
];

const CANDIDATES = [
  '/opt/google/chrome/chrome',
  '/opt/google/chrome-beta/chrome',
  '/opt/google/chrome-unstable/chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

/**
 * Path of an installed branded Google Chrome: $CHROME_AI_PATH or a well-known install location.
 * (The generic $CHROME_PATH is deliberately ignored: it often points at Chromium / Chrome for
 * Testing, which do not ship the on-device model.)
 */
export function findChrome() {
  if (process.env.CHROME_AI_PATH) return process.env.CHROME_AI_PATH;
  return CANDIDATES.find((p) => existsSync(p)) ?? null;
}

/**
 * @param {{ executablePath?: string | null, channel?: string, headless?: boolean, extraArgs?: string[] }} [opts]
 */
export function chromeAiLaunchOptions(opts = {}) {
  const { executablePath, channel, headless = true, extraArgs = [] } = opts;
  return {
    ...(executablePath ? { executablePath } : {}),
    ...(channel && !executablePath ? { channel } : {}),
    headless,
    ignoreDefaultArgs: CHROME_AI_IGNORED_DEFAULT_ARGS,
    args: [`--enable-features=${CHROME_AI_FEATURES}`, '--disable-features=Translate', ...extraArgs],
  };
}

export const LANGUAGE_OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

/**
 * Ensure the on-device model is ready in `page` (a page on an http(s)/localhost origin).
 * Downloads it if needed (requires a user gesture → we click the page).
 * @param {import('playwright').Page} page
 * @param {{ download?: boolean, timeoutMs?: number, log?: (s: string) => void }} [opts]
 * @returns {Promise<string>} final availability
 */
export async function ensureLocalModel(page, opts = {}) {
  const { download = true, timeoutMs = 60 * 60_000, log = console.log } = opts;
  const avail = () => page.evaluate((o) => (typeof LanguageModel === 'undefined' ? 'unsupported' : LanguageModel.availability(o)), LANGUAGE_OPTIONS);
  let a = await avail();
  log(`[local-model] availability: ${a}`);
  if (a === 'available' || a === 'unavailable' || a === 'unsupported' || !download) return a;
  await page.evaluate((o) => {
    window.__lmDownload = { state: 'waiting', progress: 0 };
    document.addEventListener(
      'pointerdown',
      () => {
        window.__lmDownload.state = 'downloading';
        LanguageModel.create({
          ...o,
          monitor(m) {
            m.addEventListener('downloadprogress', (e) => (window.__lmDownload.progress = e.loaded));
          },
        }).then(
          (s) => {
            s.destroy();
            window.__lmDownload.state = 'done';
          },
          (e) => {
            window.__lmDownload.state = 'error';
            window.__lmDownload.error = `${e.name}: ${e.message}`;
          },
        );
      },
      { once: true },
    );
  }, LANGUAGE_OPTIONS);
  await page.mouse.click(5, 5);
  const t0 = Date.now();
  let lastPct = -1;
  while (Date.now() - t0 < timeoutMs) {
    const st = await page.evaluate(() => window.__lmDownload);
    const pct = Math.floor(st.progress * 100);
    if (pct !== lastPct && pct % 10 === 0) log(`[local-model] download ${pct}%`);
    lastPct = pct;
    if (st.state === 'done') break;
    if (st.state === 'error') throw new Error(`On-device model download failed: ${st.error}`);
    await page.waitForTimeout(2000);
  }
  a = await avail();
  log(`[local-model] availability after download: ${a}`);
  return a;
}
