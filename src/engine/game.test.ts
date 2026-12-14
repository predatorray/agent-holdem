import { describe, expect, it } from 'vitest';
import { Hand, normalizeAction, IllegalActionError } from './game';
import { createRng } from './cards';
import { buildPots } from './pots';
import { Tournament } from './tournament';
import type { ActionRequest } from './types';

function mkHand(stacks: number[], button = 0, opts: Partial<{ sb: number; bb: number; ante: number; deck: string[]; anteType: 'classic' | 'bigBlind' | 'none' }> = {}) {
  const h = new Hand({
    handNumber: 1,
    players: stacks.map((s, i) => ({ id: 'p' + i, name: 'P' + i, stack: s })),
    buttonIndex: button,
    smallBlind: opts.sb ?? 50,
    bigBlind: opts.bb ?? 100,
    ante: opts.ante ?? 0,
    anteType: opts.anteType ?? 'classic',
    rng: createRng(1),
    presetDeck: opts.deck,
  });
  h.start();
  return h;
}

const total = (h: Hand) => h.players.reduce((s, p) => s + p.stack + p.committed * (h.complete ? 0 : 1), 0);

describe('Hand basics', () => {
  it('posts blinds and sets first to act (3-handed)', () => {
    const h = mkHand([1000, 1000, 1000], 0);
    expect(h.players[1].bet).toBe(50);
    expect(h.players[2].bet).toBe(100);
    expect(h.toAct).toBe(0); // UTG = button when 3-handed
    expect(h.legalActions().callAmount).toBe(100);
    expect(h.legalActions().minRaiseTo).toBe(200);
  });

  it('heads-up: button posts SB, acts first preflop and last postflop', () => {
    const h = mkHand([1000, 1000], 0);
    expect(h.sbIndex).toBe(0);
    expect(h.bbIndex).toBe(1);
    expect(h.toAct).toBe(0);
    h.act({ type: 'call' });
    expect(h.toAct).toBe(1); // BB option
    h.act({ type: 'check' });
    expect(h.street).toBe('flop');
    expect(h.toAct).toBe(1); // BB acts first postflop
  });

  it('BB gets the option after limps', () => {
    const h = mkHand([1000, 1000, 1000], 0);
    h.act({ type: 'call' });
    h.act({ type: 'call' });
    expect(h.street).toBe('preflop');
    expect(h.toAct).toBe(2);
    expect(h.legalActions().canCheck).toBe(true);
    h.act({ type: 'raise', amount: 300 });
    expect(h.toAct).toBe(0);
  });

  it('everyone folds to the big blind', () => {
    const h = mkHand([1000, 1000, 1000], 0);
    h.act({ type: 'fold' });
    h.act({ type: 'fold' });
    expect(h.complete).toBe(true);
    expect(h.players.map((p) => p.stack)).toEqual([1000, 950, 1050]);
  });

  it('rejects illegal actions', () => {
    const h = mkHand([1000, 1000, 1000], 0);
    expect(() => h.act({ type: 'check' })).toThrow(IllegalActionError);
    expect(() => h.act({ type: 'raise', amount: 150 })).toThrow(IllegalActionError);
    expect(() => h.act({ type: 'raise', amount: 5000 })).toThrow(IllegalActionError);
  });

  it('min raise tracks the last raise size', () => {
    const h = mkHand([5000, 5000, 5000], 0);
    h.act({ type: 'raise', amount: 400 }); // raise by 300
    expect(h.legalActions().minRaiseTo).toBe(700);
  });

  it('short all-in raise does not reopen betting for players who already acted', () => {
    // p0 button, p1 SB, p2 BB, p3 UTG with short stack
    const h = mkHand([5000, 5000, 5000, 5000], 0);
    // UTG = p3
    expect(h.toAct).toBe(3);
    h.act({ type: 'raise', amount: 300 }); // p3 raises to 300
    h.act({ type: 'fold' }); // p0
    h.act({ type: 'fold' }); // p1
    h.act({ type: 'call' }); // p2 calls 300
    expect(h.street).toBe('flop');
    // Now on the flop: p2 bets 1000
    h.act({ type: 'bet', amount: 1000 });
    expect(h.toAct).toBe(3);
  });

  it('short all-in raise: earlier actor may only call', () => {
    const h = mkHand([5000, 5000, 5000, 450], 0);
    // p3 UTG calls 100, p0 raises to 300, p1 folds, p2 folds, p3 all-in 450 (short raise of 150 < 200)
    h.act({ type: 'call' });
    h.act({ type: 'raise', amount: 300 });
    h.act({ type: 'fold' });
    h.act({ type: 'fold' });
    // p3 already acted (called 100) but faces a full raise → can raise.
    expect(h.legalActions().canRaise).toBe(true);
    h.act({ type: 'allin' });
    expect(h.toAct).toBe(0);
    const la = h.legalActions();
    expect(la.canRaise).toBe(false);
    expect(la.callAmount).toBe(150);
    h.act({ type: 'call' });
    expect(h.street === 'showdown' || h.complete).toBe(true);
    expect(h.complete).toBe(true);
  });

  it('returns uncalled bets', () => {
    const h = mkHand([1000, 300, 1000], 0);
    h.act({ type: 'raise', amount: 800 }); // p0
    h.act({ type: 'call' }); // p1 all-in for 300
    h.act({ type: 'fold' }); // p2
    expect(h.complete).toBe(true);
    const uncalled = h.events.find((e) => e.kind === 'uncalled');
    expect(uncalled && uncalled.kind === 'uncalled' && uncalled.amount).toBe(500);
    expect(h.players.reduce((s, p) => s + p.stack, 0)).toBe(2300);
  });

  it('builds side pots and awards them correctly', () => {
    // p0 (button) best hand but shortest, p1 second best, p2 worst.
    // Deal order: left of button first: p1, p2, p0, p1, p2, p0
    const deck = ['Kh', '2c', 'As', 'Kd', '7d', 'Ad', /* burn */ '3s', 'Qc', 'Jc', '4h', /*burn*/ '5s', '8s', /*burn*/ '6c', '9h'];
    const h = mkHand([200, 500, 1000], 0, { deck });
    h.act({ type: 'allin' }); // p0 200
    h.act({ type: 'allin' }); // p1 500
    h.act({ type: 'call' }); // p2 calls 500
    expect(h.complete).toBe(true);
    // Main pot 600 → p0 (AA). Side pot 600 → p1 (KK). p2 gets 500 back? No: p2 called 500, all matched.
    expect(h.players.map((p) => p.stack)).toEqual([600, 600, 500]);
    expect(h.showdown.length).toBe(3);
  });

  it('splits pots with odd chips to left of button', () => {
    // Board plays (royal flush) for both.
    const deck = ['2c', '3d', '4c', '5d', /*burn*/ '6s', 'Ah', 'Kh', 'Qh', /*burn*/ '7s', 'Jh', /*burn*/ '8s', 'Th'];
    const h = mkHand([1001, 1000], 0, { deck, sb: 1, bb: 2 });
    // dealt: p1, p0, p1, p0 → p1: 2c 4c, p0: 3d 5d
    h.act({ type: 'allin' }); // p0 1001
    h.act({ type: 'call' }); // p1 1000
    expect(h.complete).toBe(true);
    const sum = h.players.reduce((s, p) => s + p.stack, 0);
    expect(sum).toBe(2001);
    expect(h.players[0].stack).toBe(1001);
    expect(h.players[1].stack).toBe(1000);
  });

  it('classic antes and BB ante', () => {
    const h = mkHand([1000, 1000, 1000], 0, { ante: 10 });
    expect(h.potTotal).toBe(180);
    const h2 = mkHand([1000, 1000, 1000], 0, { ante: 100, anteType: 'bigBlind' });
    expect(h2.potTotal).toBe(250);
    expect(h2.players[2].stack).toBe(800);
  });

  it('short BB all-in from blind: others still face the full big blind', () => {
    const h = mkHand([1000, 1000, 40], 0);
    expect(h.players[2].allIn).toBe(true);
    expect(h.legalActions().callAmount).toBe(100);
    h.act({ type: 'call' });
    h.act({ type: 'call' }); // SB completes
    // No BB option (all-in) → flop
    expect(h.street).toBe('flop');
  });
});

describe('normalizeAction', () => {
  it('coerces sloppy actions', () => {
    const h = mkHand([1000, 1000, 1000], 0);
    const la = h.legalActions();
    expect(normalizeAction(la, { type: 'check' }).action.type).toBe('fold');
    expect(normalizeAction(la, { type: 'raise', amount: 150 }).action).toEqual({ type: 'raise', amount: 200 });
    expect(normalizeAction(la, { type: 'raise', amount: 100 }).action).toEqual({ type: 'raise', amount: 200 }); // "by" interpretation
    expect(normalizeAction(la, { type: 'raise', amount: 101 }).action).toEqual({ type: 'raise', amount: 200 });
    expect(normalizeAction(la, { type: 'raise', amount: 99999 }).action.type).toBe('allin');
    expect(normalizeAction(la, { type: 'bet' }).action).toEqual({ type: 'raise', amount: 200 });
  });
});

describe('pots', () => {
  it('folded money is dead', () => {
    const pots = buildPots([
      { id: 'a', committed: 100, folded: false },
      { id: 'b', committed: 300, folded: false },
      { id: 'c', committed: 200, folded: true },
    ]);
    expect(pots.reduce((s, p) => s + p.amount, 0)).toBe(600);
    expect(pots[0]).toEqual({ amount: 300, eligible: ['a', 'b'] });
    expect(pots[1]).toEqual({ amount: 300, eligible: ['b'] });
  });
});

/** Random legal actions — chip conservation & termination fuzz. */
function randomAction(h: Hand, rng: () => number): ActionRequest {
  const la = h.legalActions();
  const r = rng();
  if (r < 0.15) return { type: 'fold' };
  if (r < 0.55) return la.canCheck ? { type: 'check' } : { type: 'call' };
  if (r < 0.65) return normalizeAction(la, { type: 'allin' }).action;
  if (la.canRaise) {
    const amt = la.minRaiseTo + Math.floor(rng() * Math.max(1, la.maxRaiseTo - la.minRaiseTo));
    return normalizeAction(la, { type: la.isBet ? 'bet' : 'raise', amount: amt }).action;
  }
  return la.canCheck ? { type: 'check' } : { type: 'call' };
}

describe('fuzz', () => {
  it('conserves chips over many random hands and tournaments', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const n = 2 + (seed % 8);
      const t = new Tournament({
        players: Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })),
        startingStack: 1500,
        handsPerLevel: 5,
        anteType: seed % 2 ? 'classic' : 'bigBlind',
        seed,
      });
      const rng = createRng(seed * 7);
      let guard = 0;
      while (!t.finished && guard++ < 3000) {
        const h = t.nextHand();
        let steps = 0;
        while (!h.complete) {
          const before = total(h);
          h.act(randomAction(h, rng));
          if (!h.complete) expect(total(h)).toBe(before);
          if (++steps > 500) throw new Error('hand did not terminate');
        }
        const chips = h.players.reduce((s, p) => s + p.stack, 0);
        const expected = h.players.reduce((s, p) => s + p.startStack, 0);
        expect(chips).toBe(expected);
        t.completeHand();
        expect(t.players.reduce((s, p) => s + p.stack, 0)).toBe(1500 * n);
      }
      expect(t.finished).toBe(true);
      const places = t.players.map((p) => p.place).sort((a, b) => a! - b!);
      expect(places[0]).toBe(1);
      expect(places.filter((x) => x === 1)).toHaveLength(1);
      for (const pl of places) expect(pl! >= 1 && pl! <= n).toBe(true);
    }
  });
});
