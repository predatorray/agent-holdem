import { createRng } from './cards';
import { Hand } from './game';
import { type AnteType, type BlindLevel, defaultStructure, levelFor } from './blinds';

export interface TournamentPlayer {
  id: string;
  name: string;
  seat: number;
  stack: number;
  /** 1 = winner. Set when eliminated or when the tournament ends. */
  place?: number;
  eliminatedAtHand?: number;
}

export interface TournamentOptions {
  players: Array<{ id: string; name: string }>;
  startingStack: number;
  /** Starting stack in level-1 big blinds (default 100). */
  startingBigBlinds?: number;
  structure?: BlindLevel[];
  handsPerLevel: number;
  anteType: AnteType;
  seed: number;
  /** Stop after this many hands and rank by chips (0 = play to the end). */
  maxHands?: number;
}

export interface Elimination {
  playerId: string;
  place: number;
  handNumber: number;
}

export class Tournament {
  readonly players: TournamentPlayer[];
  readonly structure: BlindLevel[];
  readonly options: TournamentOptions;
  readonly rng: () => number;
  handsPlayed = 0;
  buttonSeat: number;
  currentHand: Hand | null = null;
  finished = false;
  eliminations: Elimination[] = [];

  constructor(opts: TournamentOptions) {
    if (opts.players.length < 2) throw new Error('Need at least 2 players');
    if (opts.players.length > 10) throw new Error('At most 10 players per table');
    this.options = opts;
    this.rng = createRng(opts.seed);
    this.structure = opts.structure ?? defaultStructure(opts.startingStack, opts.startingBigBlinds ?? 100);
    this.players = opts.players.map((p, seat) => ({ id: p.id, name: p.name, seat, stack: opts.startingStack }));
    // Draw for the button.
    this.buttonSeat = Math.floor(this.rng() * this.players.length);
  }

  get alive(): TournamentPlayer[] {
    return this.players.filter((p) => p.stack > 0 && p.place === undefined);
  }

  get level(): BlindLevel {
    return levelFor(this.structure, this.handsPlayed, this.options.handsPerLevel);
  }

  get handsUntilNextLevel(): number {
    const hpl = Math.max(1, this.options.handsPerLevel);
    return hpl - (this.handsPlayed % hpl);
  }

  /** Start the next hand. */
  nextHand(): Hand {
    if (this.finished) throw new Error('Tournament finished');
    if (this.currentHand && !this.currentHand.complete) throw new Error('Current hand not complete');
    const alive = this.alive;
    // Move button to the next live seat clockwise (first hand: the drawn seat, or next live).
    const n = this.players.length;
    const startFrom = this.handsPlayed === 0 ? this.buttonSeat - 1 : this.buttonSeat;
    for (let k = 1; k <= n; k++) {
      const seat = (((startFrom + k) % n) + n) % n;
      if (alive.some((p) => p.seat === seat)) {
        this.buttonSeat = seat;
        break;
      }
    }
    const lvl = this.level;
    const hand = new Hand({
      handNumber: this.handsPlayed + 1,
      players: alive.map((p) => ({ id: p.id, name: p.name, stack: p.stack })),
      buttonIndex: alive.findIndex((p) => p.seat === this.buttonSeat),
      smallBlind: lvl.smallBlind,
      bigBlind: lvl.bigBlind,
      ante: this.options.anteType === 'none' ? 0 : this.options.anteType === 'bigBlind' ? lvl.ante > 0 ? lvl.bigBlind : 0 : lvl.ante,
      anteType: this.options.anteType,
      rng: this.rng,
    });
    this.currentHand = hand;
    hand.start();
    return hand;
  }

  /** Apply results of the completed current hand. Returns new eliminations. */
  completeHand(): Elimination[] {
    const hand = this.currentHand;
    if (!hand || !hand.complete) throw new Error('No completed hand');
    for (const hp of hand.players) {
      const tp = this.players.find((p) => p.id === hp.id)!;
      tp.stack = hp.stack;
    }
    this.handsPlayed++;

    const busted = hand.players.filter((p) => p.stack === 0);
    // Ranked by stack at hand start: bigger start stack finishes higher.
    busted.sort((a, b) => a.startStack - b.startStack);
    const remainingBefore = this.players.filter((p) => p.place === undefined).length;
    const newElims: Elimination[] = [];
    const startStacks = busted.map((x) => x.startStack);
    busted.forEach((bp) => {
      const tp = this.players.find((p) => p.id === bp.id)!;
      // Lowest start stack gets the worst place; equal start stacks share the better place.
      const place = remainingBefore - startStacks.lastIndexOf(bp.startStack);
      tp.place = place;
      tp.eliminatedAtHand = hand.handNumber;
      newElims.push({ playerId: tp.id, place, handNumber: hand.handNumber });
    });
    this.eliminations.push(...newElims);

    const alive = this.alive;
    const maxHands = this.options.maxHands ?? 0;
    if (alive.length <= 1 || (maxHands > 0 && this.handsPlayed >= maxHands)) {
      this.finish();
    }
    return newElims;
  }

  private finish() {
    const alive = this.alive.slice().sort((a, b) => b.stack - a.stack);
    alive.forEach((p, i) => {
      p.place = i + 1;
    });
    this.finished = true;
  }

  /** Current standings: alive by chips, then eliminated by place. */
  standings(): TournamentPlayer[] {
    return this.players.slice().sort((a, b) => {
      const ap = a.place ?? 0;
      const bp = b.place ?? 0;
      const aAlive = a.place === undefined || this.finished;
      const bAlive = b.place === undefined || this.finished;
      if (this.finished) return ap - bp;
      if (aAlive && bAlive) return b.stack - a.stack;
      if (aAlive) return -1;
      if (bAlive) return 1;
      return ap - bp;
    });
  }
}
