/**
 * Browser-side harness for integration tests (served by the Vite dev server).
 * Builds real game situations with the engine and asks a real agent to decide.
 */
import { Hand, normalizeAction } from '../../src/engine/game';
import { Tournament } from '../../src/engine/tournament';
import { buildPlayerView, legalActionNames } from '../../src/agents/view';
import { LocalModelAgent } from '../../src/agents/localModel';
import { localModelAvailability } from '../../src/agents/localAvailability';
import type { AgentConfig, InfoTools } from '../../src/agents/types';
import type { ActionRequest } from '../../src/engine/types';

export interface Scenario {
  name: string;
  /** Stacks in seat order; hero acts when `setup` is done. */
  stacks: number[];
  button: number;
  /** Cards in draw order: hole cards one at a time from left of the button, then burn + board. */
  deck: string[];
  /** Actions to apply before the hero decides. */
  setup: ActionRequest[];
}

/** Hand-crafted spots with an obviously good / bad answer. 4 players: p0 BTN, p1 SB, p2 BB, p3 UTG. */
export const SCENARIOS: Scenario[] = [
  {
    // Hero (BTN) holds AA facing a 3x open from UTG.
    name: 'aces-facing-open',
    stacks: [10000, 10000, 10000, 10000],
    button: 0,
    // deal order p1,p2,p3,p0,p1,p2,p3,p0
    deck: ['7c', '2d', 'Kh', 'As', '8c', '3d', 'Qh', 'Ad'],
    setup: [{ type: 'raise', amount: 300 }],
  },
  {
    // Hero (BB) holds 7-2 offsuit; everyone limps/calls → free check available.
    name: 'free-check-in-big-blind',
    stacks: [10000, 10000, 10000, 10000],
    button: 0,
    deck: ['9c', '7d', 'Jh', 'Ks', '8c', '2s', 'Th', 'Kd'],
    setup: [{ type: 'call' }, { type: 'call' }, { type: 'call' }],
  },
  {
    // Hero (BB) holds 7-2 offsuit facing a 100 BB all-in shove and a call.
    name: 'trash-facing-shove',
    stacks: [10000, 10000, 10000, 10000],
    button: 0,
    deck: ['Qc', '7d', 'Ah', 'Ks', 'Qd', '2s', 'Ac', 'Kd'],
    setup: [{ type: 'allin' }, { type: 'call' }, { type: 'fold' }],
  },
  {
    // Flop: hero (BB) flopped the nut flush, checked to.
    name: 'nut-flush-on-flop',
    stacks: [10000, 10000, 10000, 10000],
    button: 0,
    deck: ['9c', 'Ah', 'Jd', '4s', '8c', 'Kh', 'Td', '4c', /* burn */ '2s', '7h', '5h', '2h'],
    setup: [{ type: 'call' }, { type: 'call' }, { type: 'call' }, { type: 'check' }, /* flop: SB checks */ { type: 'check' }],
  },
];

function buildSpot(s: Scenario) {
  const t = new Tournament({
    players: s.stacks.map((_, i) => ({ id: `p${i}`, name: ['Button', 'Small', 'Big', 'Gun'][i] ?? `P${i}` })),
    startingStack: s.stacks[0],
    handsPerLevel: 10,
    anteType: 'none',
    seed: 1,
  });
  const hand = new Hand({
    handNumber: 1,
    players: t.players.map((p, i) => ({ id: p.id, name: p.name, stack: s.stacks[i] })),
    buttonIndex: s.button,
    smallBlind: t.level.smallBlind,
    bigBlind: t.level.bigBlind,
    ante: 0,
    anteType: 'none',
    rng: () => 0.5,
    presetDeck: s.deck,
  });
  hand.start();
  for (const a of s.setup) hand.act(a);
  t.currentHand = hand;
  const idx = hand.toAct!;
  const legal = hand.legalActions(idx);
  return { t, hand, idx, legal, view: buildPlayerView(t, hand, idx, legal) };
}

const noTools: InfoTools = {
  getGameState: () => {
    throw new Error('not used');
  },
  getHandHistory: () => [],
  getOpponentStats: () => ({}),
  getTournamentInfo: () => ({}),
};

let agent: LocalModelAgent | null = null;

async function decide(name: string, strategyPrompt?: string) {
  const s = SCENARIOS.find((x) => x.name === name);
  if (!s) throw new Error(`unknown scenario ${name}`);
  const spot = buildSpot(s);
  const cfg: AgentConfig = { id: 'hero', name: spot.view.you.name, provider: 'local', strategyPrompt };
  if (!agent || agent.config.strategyPrompt !== strategyPrompt) {
    agent?.dispose();
    agent = new LocalModelAgent(cfg);
    await agent.prepare();
  }
  const t0 = performance.now();
  const d = await agent.decide({ view: spot.view, legal: spot.legal, signal: new AbortController().signal, tools: { ...noTools, getGameState: () => spot.view } });
  const ms = Math.round(performance.now() - t0);
  const { action, note } = normalizeAction(spot.legal, d.action);
  // Applying the action must succeed after normalization.
  spot.hand.act(action);
  return {
    scenario: name,
    hole: spot.view.you.holeCards,
    board: spot.view.board,
    legal: legalActionNames(spot.legal),
    toCall: spot.legal.callAmount,
    raw: d.raw,
    parsed: d.action,
    normalized: action,
    correction: note ?? null,
    reasoning: d.reasoning ?? '',
    ms,
  };
}

declare global {
  interface Window {
    harness: {
      availability: typeof localModelAvailability;
      scenarios: string[];
      decide: typeof decide;
    };
  }
}

window.harness = { availability: localModelAvailability, scenarios: SCENARIOS.map((s) => s.name), decide };
document.title = 'harness ready';
