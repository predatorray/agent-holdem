import { expect, test } from '@playwright/test';

/** End-to-end smoke tests of the real app in Chromium, bots only (no AI needed). */

test('setup page renders and lists default players', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: "Agent Hold'em" })).toBeVisible();
  await expect(page.getByText(/Players \(4\/10\)/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start tournament' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('plays a bots-only tournament to the end in record mode', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__AGENT_HOLDEM_CONFIG__ = {
      title: 'IT bots',
      players: [
        { id: 'a', name: 'Alpha', provider: 'bot', botStyle: 'aggressive' },
        { id: 'b', name: 'Bravo', provider: 'bot', botStyle: 'loose' },
        { id: 'c', name: 'Charlie', provider: 'bot', botStyle: 'random' },
      ],
      startingStack: 1500,
      handsPerLevel: 3,
      seed: 99,
      actionDelayMs: 0,
      record: true,
    };
  });
  await page.goto('/?record=1');
  await page.waitForFunction(() => window.__AGENT_HOLDEM_STATE__ === 'finished', null, { timeout: 120_000 });
  const result = (await page.evaluate(() => window.__AGENT_HOLDEM_RESULT__)) as {
    standings: Array<{ place: number; chips: number; stats: { errors: number } }>;
  };
  expect(result.standings.map((s) => s.place)).toEqual([1, 2, 3]);
  expect(result.standings.reduce((s, p) => s + p.chips, 0)).toBe(4500);
  expect(result.standings[0].chips).toBe(4500);
  expect(result.standings.every((s) => s.stats.errors === 0)).toBe(true);
  await expect(page.getByText(/wins!/)).toBeVisible();
  expect(errors).toEqual([]);
});
