import { describe, expect, it } from 'vitest';
import { TournamentRunner } from './TournamentRunner';
import { normalizeConfig } from '../config/schema';
import { parseDecisionText, fromObject } from '../agents/parse';

describe('TournamentRunner (bots)', () => {
  it('plays a full bot tournament to completion', async () => {
    const styles = ['balanced', 'tight', 'loose', 'aggressive', 'random', 'balanced'] as const;
    const cfg = normalizeConfig({
      players: styles.map((s, i) => ({ id: 'b' + i, name: 'Bot' + i, provider: 'bot', botStyle: s })),
      startingStack: 3000,
      handsPerLevel: 5,
      seed: 1234,
      actionDelayMs: 0,
    });
    const r = new TournamentRunner(cfg);
    const res = await r.run();
    expect(res).not.toBeNull();
    expect(res!.standings[0].place).toBe(1);
    expect(res!.standings[0].chips).toBe(3000 * 6);
    expect(res!.standings.every((s) => s.stats.errors === 0)).toBe(true);
    expect(r.getState().status).toBe('finished');
  }, 60_000);

  it('respects maxHands', async () => {
    const cfg = normalizeConfig({
      players: [0, 1, 2].map((i) => ({ id: 'b' + i, name: 'B' + i, provider: 'bot' })),
      maxHands: 3, actionDelayMs: 0, seed: 5,
    });
    const res = await new TournamentRunner(cfg).run();
    expect(res!.handsPlayed).toBe(3);
  });
});

describe('parse', () => {
  it('parses JSON and free text', () => {
    expect(parseDecisionText('```json\n{"action":"raise","amount":"1,200","reasoning":"x"}\n```')?.action).toEqual({ type: 'raise', amount: 1200 });
    expect(parseDecisionText('I think I will call here.')?.action).toEqual({ type: 'call' });
    expect(parseDecisionText('Let me raise to 600.')?.action).toEqual({ type: 'raise', amount: 600 });
    expect(parseDecisionText('ALL-IN!')?.action.type).toBe('allin');
    expect(fromObject({ action: 'All In' })?.action.type).toBe('allin');
    expect(parseDecisionText('hmm')).toBeNull();
  });
});

import { describeHoldings } from '../agents/view';
describe('describeHoldings', () => {
  it('names starting hands and made hands', () => {
    expect(describeHoldings(['As', 'Ad'], [])).toBe('Pocket Aces');
    expect(describeHoldings(['2s', '7d'], [])).toBe('Seven-Two offsuit');
    expect(describeHoldings(['Kh', 'Ah'], [])).toBe('Ace-King suited');
    expect(describeHoldings(['Ah', 'Kh'], ['7h', '5h', '2h'])).toBe('Flush, Ace high');
  });
});
