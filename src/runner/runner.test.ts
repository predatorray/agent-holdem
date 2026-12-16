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

import { PERSONAS } from '../agents/personas';
import { buildSystemPrompt } from '../agents/prompts';
describe('personas', () => {
  it('resolves random characters to distinct ones, deterministically', () => {
    const mk = () => normalizeConfig({ seed: 7, players: [0, 1, 2].map(() => ({ provider: 'local' as const, persona: 'random' })) });
    const a = mk();
    const ids = a.players.map((p) => p.persona);
    expect(new Set(ids).size).toBe(3);
    expect(ids.every((id) => PERSONAS.some((p) => p.id === id))).toBe(true);
    expect(mk().players.map((p) => p.persona)).toEqual(ids);
    // Default names come from the character.
    expect(a.players.map((p) => p.name)).toEqual(ids.map((id) => PERSONAS.find((p) => p.id === id)!.name));
    // Prompt contains the character, and re-normalizing does not duplicate it.
    const again = normalizeConfig(a);
    expect(again.players.map((p) => p.persona)).toEqual(ids);
    expect(buildSystemPrompt(again.players[0], 'json')).toContain('YOUR CHARACTER');
  });

  it('starting big blinds sets the first level', async () => {
    const cfg = normalizeConfig({ startingStack: 3000, startingBigBlinds: 25, actionDelayMs: 0, maxHands: 1, seed: 1, players: [0, 1].map((i) => ({ id: 'b' + i, name: 'B' + i, provider: 'bot' as const })) });
    const r = new TournamentRunner(cfg);
    expect(r.getState().level.bigBlind).toBe(120);
  });
});

describe('transcript', () => {
  it('records every hand, decision and log entry with times, without API keys', async () => {
    const cfg = normalizeConfig({
      players: [0, 1, 2].map((i) => ({ id: 'b' + i, name: 'B' + i, provider: 'bot' as const, apiKey: 'sk-secret-should-not-appear' })),
      maxHands: 4, actionDelayMs: 0, seed: 11,
    });
    const r = new TournamentRunner(cfg);
    await r.run();
    const tr = r.transcript();
    expect(tr.hands).toHaveLength(4);
    expect(tr.hands.every((h) => h.players.every((p) => p.holeCards.length === 2) && h.endedAt! >= h.startedAt)).toBe(true);
    expect(tr.decisions.length).toBeGreaterThan(4);
    expect(tr.decisions.every((d) => d.action && d.time >= d.startedAt)).toBe(true);
    expect(tr.log.length).toBeGreaterThan(tr.decisions.length);
    expect(tr.log.every((e) => typeof e.time === 'number')).toBe(true);
    expect(JSON.stringify(tr)).not.toContain('sk-secret');
  });
});

describe('log completeness', () => {
  it('logs the result of hands that end without any decision (blinds put players all-in)', async () => {
    let sawNoDecisionHand = false;
    for (let seed = 1; seed <= 40 && !sawNoDecisionHand; seed++) {
      const cfg = normalizeConfig({
        players: [0, 1, 2].map((i) => ({ id: 'b' + i, name: 'B' + i, provider: 'bot' as const, botStyle: 'random' as const })),
        startingStack: 100, startingBigBlinds: 5, handsPerLevel: 1, actionDelayMs: 0, seed,
      });
      const r = new TournamentRunner(cfg);
      await r.run();
      const tr = r.transcript();
      for (const h of tr.hands) {
        expect(tr.log.some((e) => e.handNumber === h.handNumber && e.kind === 'win'), `seed ${seed} hand ${h.handNumber} result logged`).toBe(true);
        if (!tr.decisions.some((d) => d.handNumber === h.handNumber)) sawNoDecisionHand = true;
      }
    }
    expect(sawNoDecisionHand).toBe(true);
  });
});
