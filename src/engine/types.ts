import type { Card } from './cards';

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'complete';

export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';

/** An action request. For bet/raise, `amount` is the TOTAL street bet ("raise to"). */
export interface ActionRequest {
  type: ActionType;
  amount?: number;
}

/** A fully resolved, legal action as applied by the engine. */
export interface AppliedAction {
  type: Exclude<ActionType, 'allin'>;
  /** Chips the player added to the pot with this action. */
  added: number;
  /** Player's total bet on this street after the action. */
  toAmount: number;
  allIn: boolean;
}

export interface LegalActions {
  canFold: boolean;
  canCheck: boolean;
  /** Chips needed to call (0 if check is possible). Capped at stack. */
  callAmount: number;
  canCall: boolean;
  /** True if no bet yet this street (so an aggressive action is a "bet"). */
  isBet: boolean;
  canRaise: boolean;
  /** Minimum total street bet for a bet/raise (may equal maxRaiseTo if short-stacked). */
  minRaiseTo: number;
  /** Maximum total street bet (= all-in). */
  maxRaiseTo: number;
  currentBet: number;
  playerBet: number;
  stack: number;
  pot: number;
}

export interface SeatPlayer {
  id: string;
  name: string;
  stack: number;
  hole: Card[];
  /** Bet on the current street. */
  bet: number;
  /** Total chips put in this hand (antes included). */
  committed: number;
  folded: boolean;
  allIn: boolean;
  hasActed: boolean;
  /** The table's current bet the last time this player acted (for re-open rule). */
  actedAtBet: number;
  /** Stack at the start of the hand. */
  startStack: number;
}

export interface Pot {
  amount: number;
  eligible: string[]; // player ids
}

export interface PotAward {
  potIndex: number;
  amount: number;
  winners: string[];
  shares: Record<string, number>;
  handName?: string;
}

export interface ShowdownHand {
  playerId: string;
  hole: Card[];
  handName: string;
  bestCards: Card[];
}

export type HandEvent =
  | { kind: 'hand_start'; handNumber: number; button: string; sb: number; bb: number; ante: number }
  | { kind: 'post'; playerId: string; what: 'ante' | 'sb' | 'bb'; amount: number; allIn: boolean }
  | { kind: 'action'; playerId: string; street: Street; action: AppliedAction; reasoning?: string }
  | { kind: 'street'; street: Street; board: Card[] }
  | { kind: 'uncalled'; playerId: string; amount: number }
  | { kind: 'showdown'; hands: ShowdownHand[] }
  | { kind: 'award'; award: PotAward }
  | { kind: 'hand_end'; handNumber: number };

export interface HandSnapshot {
  handNumber: number;
  street: Street;
  board: Card[];
  players: SeatPlayer[];
  buttonIndex: number;
  sbIndex: number;
  bbIndex: number;
  toAct: number | null;
  pots: Pot[];
  /** Pot total including current street bets. */
  potTotal: number;
  currentBet: number;
  minRaiseIncrement: number;
  smallBlind: number;
  bigBlind: number;
  ante: number;
  events: HandEvent[];
  awards: PotAward[];
  showdown: ShowdownHand[];
  complete: boolean;
}
