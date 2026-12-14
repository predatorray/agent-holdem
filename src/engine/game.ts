import { type Card, fullDeck, shuffle } from './cards';
import { evaluate, type HandValue } from './evaluator';
import { buildPots, splitPot } from './pots';
import type { AnteType } from './blinds';
import type {
  ActionRequest,
  AppliedAction,
  HandEvent,
  HandSnapshot,
  LegalActions,
  Pot,
  PotAward,
  SeatPlayer,
  ShowdownHand,
  Street,
} from './types';

export interface HandOptions {
  handNumber: number;
  /** Players still in the tournament, in clockwise seat order. */
  players: Array<{ id: string; name: string; stack: number }>;
  /** Index into `players` of the dealer button. */
  buttonIndex: number;
  smallBlind: number;
  bigBlind: number;
  ante: number;
  anteType: AnteType;
  rng: () => number;
  /** Testing: cards to draw first, in draw order (hole cards dealt one at a time from left of button, then burn+board). */
  presetDeck?: Card[];
}

export class IllegalActionError extends Error {}

/**
 * One hand of No-Limit Texas Hold'em. Mutable state machine.
 * Usage: `const h = new Hand(opts); h.start(); while (!h.complete) h.act(...)`.
 */
export class Hand {
  readonly handNumber: number;
  readonly players: SeatPlayer[];
  readonly buttonIndex: number;
  readonly sbIndex: number;
  readonly bbIndex: number;
  readonly smallBlind: number;
  readonly bigBlind: number;
  readonly ante: number;
  readonly anteType: AnteType;

  street: Street = 'preflop';
  board: Card[] = [];
  toAct: number | null = null;
  currentBet = 0;
  /** Minimum raise increment on this street. */
  minRaiseIncrement: number;
  events: HandEvent[] = [];
  awards: PotAward[] = [];
  showdown: ShowdownHand[] = [];
  complete = false;
  /** Index of last player to bet/raise on the final street (for show order). */
  lastAggressor: number | null = null;

  private deck: Card[];

  constructor(opts: HandOptions) {
    if (opts.players.length < 2) throw new Error('A hand needs at least 2 players');
    this.handNumber = opts.handNumber;
    this.players = opts.players.map((p) => ({
      id: p.id,
      name: p.name,
      stack: p.stack,
      startStack: p.stack,
      hole: [],
      bet: 0,
      committed: 0,
      folded: false,
      allIn: false,
      hasActed: false,
      actedAtBet: 0,
    }));
    this.buttonIndex = opts.buttonIndex;
    this.smallBlind = opts.smallBlind;
    this.bigBlind = opts.bigBlind;
    this.ante = opts.ante;
    this.anteType = opts.anteType;
    this.minRaiseIncrement = opts.bigBlind;
    const n = this.players.length;
    if (n === 2) {
      // Heads-up: button posts the small blind.
      this.sbIndex = this.buttonIndex;
      this.bbIndex = (this.buttonIndex + 1) % n;
    } else {
      this.sbIndex = (this.buttonIndex + 1) % n;
      this.bbIndex = (this.buttonIndex + 2) % n;
    }
    const shuffled = shuffle(fullDeck(), opts.rng);
    if (opts.presetDeck) {
      const rest = shuffled.filter((c) => !opts.presetDeck!.includes(c));
      this.deck = [...rest, ...opts.presetDeck.slice().reverse()];
    } else this.deck = shuffled;
  }

  // ---------------------------------------------------------------- setup

  start(): void {
    const n = this.players.length;
    this.events.push({
      kind: 'hand_start',
      handNumber: this.handNumber,
      button: this.players[this.buttonIndex].id,
      sb: this.smallBlind,
      bb: this.bigBlind,
      ante: this.ante,
    });

    // Antes are dead money: they count toward `committed` but not toward `bet`.
    if (this.ante > 0 && this.anteType === 'classic') {
      for (let i = 0; i < n; i++) this.postAnte(i, this.ante);
    }
    this.postBlind(this.sbIndex, this.smallBlind, 'sb');
    this.postBlind(this.bbIndex, this.bigBlind, 'bb');
    if (this.ante > 0 && this.anteType === 'bigBlind') {
      // Big-blind ante: the blind takes priority over the ante if short.
      this.postAnte(this.bbIndex, this.ante);
    }
    this.currentBet = Math.max(...this.players.map((p) => p.bet), this.bigBlind);

    // Deal two hole cards, one at a time, starting left of the button.
    for (let round = 0; round < 2; round++) {
      for (let k = 1; k <= n; k++) this.players[(this.buttonIndex + k) % n].hole.push(this.draw());
    }

    // First to act preflop: left of BB (heads-up: the button/SB).
    this.toAct = this.nextToAct(this.bbIndex);
    this.afterStateChange();
  }

  private postAnte(i: number, amount: number) {
    const p = this.players[i];
    const a = Math.min(amount, p.stack);
    if (a <= 0) return;
    p.stack -= a;
    p.committed += a;
    if (p.stack === 0) p.allIn = true;
    this.events.push({ kind: 'post', playerId: p.id, what: 'ante', amount: a, allIn: p.allIn });
  }

  private postBlind(i: number, amount: number, what: 'sb' | 'bb') {
    const p = this.players[i];
    const a = Math.min(amount, p.stack);
    if (a <= 0) return;
    p.stack -= a;
    p.bet += a;
    p.committed += a;
    if (p.stack === 0) p.allIn = true;
    this.events.push({ kind: 'post', playerId: p.id, what, amount: a, allIn: p.allIn });
  }

  private draw(): Card {
    const c = this.deck.pop();
    if (!c) throw new Error('Deck exhausted');
    return c;
  }

  // ---------------------------------------------------------------- queries

  get potTotal(): number {
    return this.players.reduce((s, p) => s + p.committed, 0);
  }

  /** Pots from chips already collected (excluding current street bets) — for display. */
  get collectedPots(): Pot[] {
    return buildPots(
      this.players.map((p) => ({ id: p.id, committed: p.committed - p.bet, folded: p.folded })),
    );
  }

  private canStillAct(p: SeatPlayer) {
    return !p.folded && !p.allIn;
  }

  /** Next player clockwise after `from` who can act, or null. */
  private nextToAct(from: number): number | null {
    const n = this.players.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + k) % n;
      if (this.canStillAct(this.players[i])) return i;
    }
    return null;
  }

  legalActions(i: number | null = this.toAct): LegalActions {
    if (i === null) throw new Error('No player to act');
    const p = this.players[i];
    const toCall = Math.max(0, this.currentBet - p.bet);
    const callAmount = Math.min(toCall, p.stack);
    const maxRaiseTo = p.bet + p.stack;
    const isBet = this.currentBet === 0;
    const minFull = isBet ? this.bigBlind : this.currentBet + this.minRaiseIncrement;
    // Re-open rule: a player who already acted may only raise if facing at least a full raise since.
    const reopened = !p.hasActed || this.currentBet - p.actedAtBet >= this.minRaiseIncrement;
    const othersCanRespond = this.players.some((q, j) => j !== i && this.canStillAct(q));
    const canRaise = maxRaiseTo > this.currentBet && reopened && othersCanRespond;
    return {
      canFold: true,
      canCheck: toCall === 0,
      callAmount,
      canCall: toCall > 0,
      isBet,
      canRaise,
      minRaiseTo: Math.min(minFull, maxRaiseTo),
      maxRaiseTo,
      currentBet: this.currentBet,
      playerBet: p.bet,
      stack: p.stack,
      pot: this.potTotal,
    };
  }

  // ---------------------------------------------------------------- actions

  /**
   * Apply an action for the player to act. Throws IllegalActionError if the
   * request is not legal; use `normalizeAction` first to coerce agent output.
   */
  act(req: ActionRequest, reasoning?: string): AppliedAction {
    if (this.complete || this.toAct === null) throw new IllegalActionError('Hand is not awaiting an action');
    const i = this.toAct;
    const p = this.players[i];
    const legal = this.legalActions(i);
    let applied: AppliedAction;

    switch (req.type) {
      case 'fold':
        p.folded = true;
        applied = { type: 'fold', added: 0, toAmount: p.bet, allIn: false };
        break;
      case 'check':
        if (!legal.canCheck) throw new IllegalActionError(`Cannot check: ${legal.callAmount} to call`);
        applied = { type: 'check', added: 0, toAmount: p.bet, allIn: false };
        break;
      case 'call': {
        if (!legal.canCall) throw new IllegalActionError('Nothing to call');
        applied = this.putIn(p, legal.callAmount, 'call');
        break;
      }
      case 'bet':
      case 'raise':
      case 'allin': {
        const target = req.type === 'allin' ? legal.maxRaiseTo : Math.floor(req.amount ?? NaN);
        if (!Number.isFinite(target)) throw new IllegalActionError('Bet/raise needs an amount');
        if (req.type === 'allin' && target <= this.currentBet) {
          // All-in for less than (or equal to) a call is a call.
          applied = this.putIn(p, legal.callAmount, 'call');
          break;
        }
        if (!legal.canRaise) throw new IllegalActionError('Raising is not allowed (action not re-opened)');
        if (target > legal.maxRaiseTo) throw new IllegalActionError(`Max is ${legal.maxRaiseTo}`);
        if (target < legal.minRaiseTo) throw new IllegalActionError(`Min is ${legal.minRaiseTo}`);
        if (target <= this.currentBet) throw new IllegalActionError('Raise must exceed current bet');
        const increment = target - this.currentBet;
        const wasBet = this.currentBet === 0;
        applied = this.putIn(p, target - p.bet, wasBet ? 'bet' : 'raise');
        if (increment >= this.minRaiseIncrement) this.minRaiseIncrement = increment; // full raise
        this.currentBet = target;
        this.lastAggressor = i;
        break;
      }
      default:
        throw new IllegalActionError(`Unknown action ${(req as ActionRequest).type}`);
    }

    p.hasActed = true;
    p.actedAtBet = this.currentBet;
    this.events.push({ kind: 'action', playerId: p.id, street: this.street, action: applied, reasoning });
    this.advance(i);
    return applied;
  }

  private putIn(p: SeatPlayer, amount: number, type: AppliedAction['type']): AppliedAction {
    const a = Math.min(amount, p.stack);
    p.stack -= a;
    p.bet += a;
    p.committed += a;
    if (p.stack === 0) p.allIn = true;
    return { type, added: a, toAmount: p.bet, allIn: p.allIn };
  }

  // ---------------------------------------------------------------- flow

  private advance(lastIndex: number) {
    const live = this.players.filter((p) => !p.folded);
    if (live.length === 1) {
      this.returnUncalled();
      this.finishUncontested(live[0]);
      return;
    }
    if (this.roundComplete()) {
      this.endStreet();
      return;
    }
    this.toAct = this.nextToAct(lastIndex);
    this.afterStateChange();
  }

  private roundComplete(): boolean {
    const actors = this.players.filter((p) => this.canStillAct(p));
    if (actors.length === 0) return true;
    const allMatched = actors.every((p) => p.hasActed && p.bet === this.currentBet);
    if (allMatched) return true;
    // One player left who can act, and nobody else is betting more than them → nothing to decide.
    if (actors.length === 1 && actors[0].bet >= this.currentBet) return true;
    return false;
  }

  /** Re-check after blinds/street deals: maybe nobody can act (all-in situations). */
  private afterStateChange() {
    if (this.complete) return;
    if (this.toAct === null || this.roundComplete()) {
      this.endStreet();
    }
  }

  private returnUncalled() {
    const bets = this.players.map((p) => p.bet).sort((a, b) => b - a);
    const max = bets[0];
    const second = bets[1] ?? 0;
    if (max > second) {
      const p = this.players.find((q) => q.bet === max)!;
      const amount = max - second;
      p.bet -= amount;
      p.committed -= amount;
      p.stack += amount;
      if (p.stack > 0) p.allIn = false;
      this.events.push({ kind: 'uncalled', playerId: p.id, amount });
    }
  }

  private endStreet() {
    this.returnUncalled();
    for (const p of this.players) {
      p.bet = 0;
      p.hasActed = false;
      p.actedAtBet = 0;
    }
    this.currentBet = 0;
    this.minRaiseIncrement = this.bigBlind;

    const live = this.players.filter((p) => !p.folded);
    if (live.length === 1) {
      this.finishUncontested(live[0]);
      return;
    }
    if (this.street === 'river') {
      this.doShowdown();
      return;
    }
    // Deal next street.
    this.draw(); // burn
    if (this.street === 'preflop') {
      this.board.push(this.draw(), this.draw(), this.draw());
      this.street = 'flop';
    } else if (this.street === 'flop') {
      this.board.push(this.draw());
      this.street = 'turn';
    } else {
      this.board.push(this.draw());
      this.street = 'river';
    }
    this.lastAggressor = null;
    this.events.push({ kind: 'street', street: this.street, board: this.board.slice() });

    // Postflop: first active player left of the button acts first.
    const actors = this.players.filter((p) => this.canStillAct(p));
    if (actors.length <= 1) {
      // Run it out.
      this.toAct = null;
      this.endStreet();
      return;
    }
    this.toAct = this.nextToAct(this.buttonIndex);
  }

  private finishUncontested(winner: SeatPlayer) {
    const amount = this.potTotal;
    winner.stack += amount;
    const award: PotAward = { potIndex: 0, amount, winners: [winner.id], shares: { [winner.id]: amount } };
    this.awards.push(award);
    this.events.push({ kind: 'award', award });
    this.finish();
  }

  /** Players ordered clockwise starting left of the button (odd-chip priority). */
  private clockwiseFromButton(): SeatPlayer[] {
    const n = this.players.length;
    const out: SeatPlayer[] = [];
    for (let k = 1; k <= n; k++) out.push(this.players[(this.buttonIndex + k) % n]);
    return out;
  }

  private doShowdown() {
    this.street = 'showdown';
    this.toAct = null;
    const live = this.players.filter((p) => !p.folded);
    const values = new Map<string, HandValue>();
    for (const p of live) values.set(p.id, evaluate([...p.hole, ...this.board]));

    // Show order: last aggressor first, then clockwise; otherwise first live left of button.
    const order = this.clockwiseFromButton().filter((p) => !p.folded);
    if (this.lastAggressor !== null) {
      const agg = this.players[this.lastAggressor];
      const k = order.indexOf(agg);
      if (k > 0) order.push(...order.splice(0, k));
    }
    this.showdown = order.map((p) => ({
      playerId: p.id,
      hole: p.hole.slice(),
      handName: values.get(p.id)!.name,
      bestCards: values.get(p.id)!.cards,
    }));
    this.events.push({ kind: 'showdown', hands: this.showdown });

    const pots = buildPots(this.players.map((p) => ({ id: p.id, committed: p.committed, folded: p.folded })));
    const priority = this.clockwiseFromButton().map((p) => p.id);
    pots.forEach((pot, potIndex) => {
      let best = -1;
      let winners: string[] = [];
      for (const id of pot.eligible) {
        const s = values.get(id)!.score;
        if (s > best) {
          best = s;
          winners = [id];
        } else if (s === best) winners.push(id);
      }
      winners.sort((a, b) => priority.indexOf(a) - priority.indexOf(b));
      const shares = splitPot(pot.amount, winners);
      for (const [id, amt] of Object.entries(shares)) this.players.find((p) => p.id === id)!.stack += amt;
      const award: PotAward = {
        potIndex,
        amount: pot.amount,
        winners,
        shares,
        handName: values.get(winners[0])!.name,
      };
      this.awards.push(award);
      this.events.push({ kind: 'award', award });
    });
    this.finish();
  }

  private finish() {
    this.complete = true;
    this.street = this.street === 'showdown' ? 'showdown' : 'complete';
    this.toAct = null;
    for (const p of this.players) p.allIn = p.allIn && p.stack === 0;
    this.events.push({ kind: 'hand_end', handNumber: this.handNumber });
  }

  // ---------------------------------------------------------------- snapshot

  snapshot(): HandSnapshot {
    return structuredClone({
      handNumber: this.handNumber,
      street: this.street,
      board: this.board,
      players: this.players,
      buttonIndex: this.buttonIndex,
      sbIndex: this.sbIndex,
      bbIndex: this.bbIndex,
      toAct: this.toAct,
      pots: this.complete ? [] : this.collectedPots,
      potTotal: this.complete ? 0 : this.potTotal,
      currentBet: this.currentBet,
      minRaiseIncrement: this.minRaiseIncrement,
      smallBlind: this.smallBlind,
      bigBlind: this.bigBlind,
      ante: this.ante,
      events: this.events,
      awards: this.awards,
      showdown: this.showdown,
      complete: this.complete,
    });
  }
}

/**
 * Coerce any (possibly sloppy) action request into a legal one.
 * Returns the legal request plus a note if it had to be changed.
 */
export function normalizeAction(legal: LegalActions, req: ActionRequest): { action: ActionRequest; note?: string } {
  const t = req.type;
  if (t === 'fold') {
    // Folding when you can check is legal but almost always a mistake; keep it (agents are benchmarked).
    return { action: { type: 'fold' } };
  }
  if (t === 'check') {
    if (legal.canCheck) return { action: { type: 'check' } };
    return { action: { type: 'fold' }, note: `check not allowed (${legal.callAmount} to call) → fold` };
  }
  if (t === 'call') {
    if (legal.canCall) return { action: { type: 'call' } };
    return { action: { type: 'check' }, note: 'nothing to call → check' };
  }
  if (t === 'allin') {
    if (legal.canRaise || legal.maxRaiseTo <= legal.currentBet) return { action: { type: 'allin' } };
    return legal.canCall ? { action: { type: 'call' }, note: 'raise not allowed → call' } : { action: { type: 'check' }, note: 'raise not allowed → check' };
  }
  // bet / raise
  if (!legal.canRaise) {
    return legal.canCall
      ? { action: { type: 'call' }, note: 'raise not allowed → call' }
      : { action: { type: 'check' }, note: 'raise not allowed → check' };
  }
  let amount = Math.floor(Number(req.amount));
  let note: string | undefined;
  if (!Number.isFinite(amount)) {
    amount = legal.minRaiseTo;
    note = `missing amount → min ${amount}`;
  }
  if (amount <= legal.currentBet && amount > 0 && amount + legal.currentBet <= legal.maxRaiseTo && !legal.isBet) {
    // Probably meant "raise BY amount".
    const by = legal.currentBet + amount;
    note = `raise to ${amount} ≤ current bet → interpreted as raise by, to ${by}`;
    amount = by;
  }
  if (amount < legal.minRaiseTo) {
    note = `${amount} below min → ${legal.minRaiseTo}`;
    amount = legal.minRaiseTo;
  }
  if (amount >= legal.maxRaiseTo) {
    if (amount > legal.maxRaiseTo) note = `${amount} above stack → all-in ${legal.maxRaiseTo}`;
    return { action: { type: 'allin' }, note };
  }
  return { action: { type: legal.isBet ? 'bet' : 'raise', amount }, note };
}
