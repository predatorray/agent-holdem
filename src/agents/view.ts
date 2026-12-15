import { type Card, RANK_NAME, rankValue } from '../engine/cards';
import { evaluate } from '../engine/evaluator';
import type { Hand } from '../engine/game';
import type { Tournament } from '../engine/tournament';
import type { HandEvent, LegalActions, Street } from '../engine/types';

/** Everything a player is allowed to know at decision time (no hidden cards). */
export interface PlayerView {
  handNumber: number;
  street: Street;
  board: Card[];
  you: {
    name: string;
    position: string;
    holeCards: Card[];
    /** Plain description of the hand, e.g. "Pocket Aces" preflop or "Flush, Ace high" postflop. */
    hand: string;
    stack: number;
    betThisStreet: number;
    stackInBigBlinds: number;
  };
  table: Array<{
    name: string;
    position: string;
    stack: number;
    betThisStreet: number;
    status: 'active' | 'folded' | 'all-in';
    isYou: boolean;
  }>;
  pot: number;
  currentBet: number;
  toCall: number;
  legalActions: string[];
  minRaiseTo: number | null;
  maxRaiseTo: number;
  blinds: { smallBlind: number; bigBlind: number; ante: number; level: number; handsUntilNextLevel: number };
  playersRemaining: number;
  actionsThisHand: string[];
}

/** Position labels in clockwise order starting at the button. */
export function positionLabels(n: number): string[] {
  if (n === 2) return ['BTN/SB', 'BB'];
  const rest: Record<number, string[]> = {
    0: [],
    1: ['CO'],
    2: ['HJ', 'CO'],
    3: ['UTG', 'HJ', 'CO'],
    4: ['UTG', 'MP', 'HJ', 'CO'],
    5: ['UTG', 'UTG+1', 'MP', 'HJ', 'CO'],
    6: ['UTG', 'UTG+1', 'UTG+2', 'MP', 'HJ', 'CO'],
    7: ['UTG', 'UTG+1', 'UTG+2', 'MP', 'MP+1', 'HJ', 'CO'],
  };
  return ['BTN', 'SB', 'BB', ...(rest[n - 3] ?? [])];
}

/** Map from hand player index → position label. */
export function positionsForHand(hand: Pick<Hand, 'players' | 'buttonIndex'>): string[] {
  const n = hand.players.length;
  const labels = positionLabels(n);
  const out: string[] = new Array(n);
  for (let k = 0; k < n; k++) out[(hand.buttonIndex + k) % n] = labels[k];
  return out;
}

export function describeEvent(e: HandEvent, nameOf: (id: string) => string, showReasoning = false): string | null {
  switch (e.kind) {
    case 'post':
      return `${nameOf(e.playerId)} posts ${e.what === 'ante' ? 'ante' : e.what.toUpperCase()} ${e.amount}${e.allIn ? ' (all-in)' : ''}`;
    case 'action': {
      const a = e.action;
      const who = nameOf(e.playerId);
      let s: string;
      switch (a.type) {
        case 'fold': s = `${who} folds`; break;
        case 'check': s = `${who} checks`; break;
        case 'call': s = `${who} calls ${a.added}`; break;
        case 'bet': s = `${who} bets ${a.toAmount}`; break;
        case 'raise': s = `${who} raises to ${a.toAmount}`; break;
      }
      if (a.allIn) s += ' (all-in)';
      if (showReasoning && e.reasoning) s += ` — "${e.reasoning}"`;
      return s;
    }
    case 'street':
      return `*** ${e.street.toUpperCase()} *** [${e.board.join(' ')}]`;
    case 'uncalled':
      return `Uncalled ${e.amount} returned to ${nameOf(e.playerId)}`;
    case 'showdown':
      return e.hands.map((h) => `${nameOf(h.playerId)} shows [${h.hole.join(' ')}] (${h.handName})`).join('; ');
    case 'award':
      return `${e.award.winners.map(nameOf).join(' & ')} ${e.award.winners.length > 1 ? 'split' : 'wins'} ${e.award.amount}${e.award.handName ? ` with ${e.award.handName}` : ''}${e.award.potIndex > 0 ? ` (side pot ${e.award.potIndex})` : ''}`;
    default:
      return null;
  }
}

export function legalActionNames(legal: LegalActions): string[] {
  const out: string[] = ['fold'];
  if (legal.canCheck) out.push('check');
  if (legal.canCall) out.push('call');
  if (legal.canRaise) out.push(legal.isBet ? 'bet' : 'raise', 'allin');
  else if (legal.canCall && legal.callAmount >= legal.stack) out.push('allin');
  return out;
}

export function buildPlayerView(t: Tournament, hand: Hand, playerIndex: number, legal: LegalActions): PlayerView {
  const p = hand.players[playerIndex];
  const pos = positionsForHand(hand);
  const nameOf = (id: string) => hand.players.find((q) => q.id === id)?.name ?? id;
  const lvl = t.level;
  return {
    handNumber: hand.handNumber,
    street: hand.street,
    board: hand.board.slice(),
    you: {
      name: p.name,
      position: pos[playerIndex],
      holeCards: p.hole.slice(),
      hand: describeHoldings(p.hole, hand.board),
      stack: p.stack,
      betThisStreet: p.bet,
      stackInBigBlinds: Math.round((p.stack / hand.bigBlind) * 10) / 10,
    },
    table: hand.players.map((q, i) => ({
      name: q.name,
      position: pos[i],
      stack: q.stack,
      betThisStreet: q.bet,
      status: q.folded ? 'folded' : q.allIn ? 'all-in' : 'active',
      isYou: i === playerIndex,
    })),
    pot: hand.potTotal,
    currentBet: hand.currentBet,
    toCall: legal.callAmount,
    legalActions: legalActionNames(legal),
    minRaiseTo: legal.canRaise ? legal.minRaiseTo : null,
    maxRaiseTo: legal.maxRaiseTo,
    blinds: {
      smallBlind: hand.smallBlind,
      bigBlind: hand.bigBlind,
      ante: hand.ante,
      level: lvl.level,
      handsUntilNextLevel: t.handsUntilNextLevel,
    },
    playersRemaining: t.alive.length,
    actionsThisHand: hand.events.map((e) => describeEvent(e, nameOf)).filter((s): s is string => !!s),
  };
}

/** "Pocket Aces", "Ace-King suited", "Seven-Two offsuit" preflop; best made hand postflop. */
export function describeHoldings(hole: Card[], board: Card[]): string {
  if (hole.length !== 2) return '';
  if (board.length >= 3) return evaluate([...hole, ...board]).name;
  const [a, b] = hole.slice().sort((x, y) => rankValue(y) - rankValue(x));
  const name = (c: Card) => RANK_NAME[c[0]];
  if (a[0] === b[0]) return `Pocket ${name(a) === 'Six' ? 'Sixes' : name(a) + 's'}`;
  return `${name(a)}-${name(b)} ${a[1] === b[1] ? 'suited' : 'offsuit'}`;
}

/** Compact text rendering of the view, used in prompts. */
export function renderViewText(v: PlayerView): string {
  const lines: string[] = [];
  lines.push(`Hand #${v.handNumber} — ${v.street.toUpperCase()} — Level ${v.blinds.level}: blinds ${v.blinds.smallBlind}/${v.blinds.bigBlind}${v.blinds.ante ? ` ante ${v.blinds.ante}` : ''} (next level in ${v.blinds.handsUntilNextLevel} hands). Players remaining: ${v.playersRemaining}.`);
  lines.push(`Your cards: ${v.you.holeCards.join(' ')} (${v.you.hand}) | Position: ${v.you.position} | Stack: ${v.you.stack} (${v.you.stackInBigBlinds} BB)`);
  lines.push(`Board: ${v.board.length ? v.board.join(' ') : '(none)'}`);
  lines.push(`Pot: ${v.pot} | Current bet: ${v.currentBet} | Your bet this street: ${v.you.betThisStreet} | To call: ${v.toCall}`);
  lines.push('Table (clockwise):');
  for (const s of v.table) {
    lines.push(`  ${s.isYou ? '*' : ' '} ${s.name} [${s.position}] stack ${s.stack}, bet ${s.betThisStreet}, ${s.status}`);
  }
  lines.push('Action so far this hand:');
  for (const a of v.actionsThisHand) lines.push(`  - ${a}`);
  lines.push(`Legal actions: ${v.legalActions.join(', ')}${v.minRaiseTo !== null ? ` (bet/raise TO between ${v.minRaiseTo} and ${v.maxRaiseTo})` : ''}`);
  return lines.join('\n');
}
