import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.IT_PORT ?? 5179);

/**
 * Integration tests (real browser):
 *   - project "app":         bundled Chromium, bots only — always runnable (CI).
 *   - project "local-model": branded Google Chrome with the built-in LanguageModel.
 *                            Skips itself when the on-device model is not available
 *                            (set REQUIRE_LOCAL_MODEL=1 to fail instead).
 * Run: npm run test:integration   (first time for the model: npm run setup:local-model)
 */
export default defineConfig({
  testDir: 'tests/integration',
  timeout: 15 * 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [['list'], ['json', { outputFile: 'test-results/integration.json' }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    viewport: { width: 1280, height: 720 },
    trace: 'off',
  },
  webServer: {
    command: `npx vite --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: 'app', testMatch: /app\.spec\.ts/, use: { browserName: 'chromium' } },
    { name: 'local-model', testMatch: /local-model\.spec\.ts/ },
  ],
});
