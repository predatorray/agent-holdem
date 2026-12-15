import type { AnteType } from '../engine/blinds';
import type { AgentConfig, ProviderKind } from '../agents/types';
import { getPersona, pickPersonas } from '../agents/personas';

export interface TournamentConfig {
  /** Title shown on the table (e.g. "Benchmark #3"). */
  title?: string;
  players: AgentConfig[];
  startingStack: number;
  /** Starting stack measured in level-1 big blinds (100 = deep, 20–30 = turbo). */
  startingBigBlinds: number;
  handsPerLevel: number;
  anteType: AnteType;
  seed: number;
  /** 0 = play until one player has all chips. */
  maxHands: number;
  /** Delay after each action, ms (spectator pacing). */
  actionDelayMs: number;
  /** Default per-decision timeout for model providers, ms. */
  decisionTimeoutMs: number;
  /** If an agent cannot start (e.g. no LanguageModel), replace it with the bot. */
  fallbackToBot: boolean;
  /** Show all hole cards to spectators. */
  showHoleCards: boolean;
  /** Recording mode: auto-start, hide controls, fixed 16:9 layout. */
  record?: boolean;
  /** Auto-start the tournament on load. */
  autoStart?: boolean;
}

export const SEAT_COLORS = ['#ef5350', '#42a5f5', '#66bb6a', '#ffa726', '#ab47bc', '#26c6da', '#ec407a', '#d4e157', '#8d6e63', '#78909c'];

const NAMES = ['Ada', 'Blaise', 'Cantor', 'Dijkstra', 'Euler', 'Fermat', 'Gauss', 'Hopper', 'Ito', 'Jacobi'];

export function newPlayer(i: number, provider: ProviderKind = 'local'): AgentConfig {
  return {
    id: `p${i + 1}-${Math.random().toString(36).slice(2, 7)}`,
    name: NAMES[i % NAMES.length],
    provider,
    color: SEAT_COLORS[i % SEAT_COLORS.length],
    botStyle: 'balanced',
  };
}

export function defaultConfig(): TournamentConfig {
  return {
    title: "Agent Hold'em",
    players: [newPlayer(0, 'local'), newPlayer(1, 'local'), newPlayer(2, 'bot'), newPlayer(3, 'bot')].map((p, i) =>
      i >= 2 ? { ...p, botStyle: i === 2 ? 'tight' : 'aggressive' } : p,
    ),
    startingStack: 10000,
    startingBigBlinds: 100,
    handsPerLevel: 10,
    anteType: 'bigBlind',
    seed: Math.floor(Math.random() * 1e9),
    maxHands: 0,
    actionDelayMs: 800,
    decisionTimeoutMs: 120000,
    fallbackToBot: true,
    showHoleCards: true,
  };
}

/** Fill defaults and sanitize a (possibly partial / user-supplied) config. */
export function normalizeConfig(input: Omit<Partial<TournamentConfig>, 'players'> & { players?: Array<Partial<AgentConfig>> }): TournamentConfig {
  const d = defaultConfig();
  const players = (input.players?.length ? input.players : d.players).slice(0, 10).map((p, i) => {
    const base = newPlayer(i, (p.provider as ProviderKind) ?? 'local');
    const merged: AgentConfig = { ...base, ...p } as AgentConfig;
    if (!merged.id) merged.id = base.id;
    if (!p.name && merged.persona && merged.persona !== 'random') merged.name = getPersona(merged.persona)?.name ?? base.name;
    if (!merged.name) merged.name = base.name;
    if (!merged.color) merged.color = base.color;
    return merged;
  });
  // Resolve "random" characters to concrete, distinct ones (deterministic for the seed).
  const seedForPersonas = Number.isFinite(Number(input.seed)) ? Number(input.seed) >>> 0 : d.seed;
  const randoms = players.filter((p) => p.persona === 'random');
  if (randoms.length) {
    const picks = pickPersonas(randoms.length, seedForPersonas, players.map((p) => p.persona ?? '').filter((x) => x !== 'random'));
    randoms.forEach((p, i) => {
      const original = input.players?.find((q) => q.id === p.id) ?? input.players?.[players.indexOf(p)];
      p.persona = picks[i].id;
      if (!original?.name) p.name = picks[i].name;
    });
  }
  for (const p of players) if (p.persona && !getPersona(p.persona)) delete p.persona;
  // Ensure unique ids and names.
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  for (const p of players) {
    while (seenIds.has(p.id)) p.id += 'x';
    seenIds.add(p.id);
    let n = p.name;
    let k = 2;
    while (seenNames.has(n)) n = `${p.name} ${k++}`;
    p.name = n;
    seenNames.add(n);
  }
  const num = (v: unknown, def: number, min: number, max: number) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : def;
  };
  return {
    title: input.title ?? d.title,
    players,
    startingStack: num(input.startingStack, d.startingStack, 100, 1e9),
    startingBigBlinds: num(input.startingBigBlinds, 100, 5, 1000),
    handsPerLevel: num(input.handsPerLevel, d.handsPerLevel, 1, 1000),
    anteType: input.anteType === 'classic' || input.anteType === 'none' || input.anteType === 'bigBlind' ? input.anteType : d.anteType,
    seed: num(input.seed, d.seed, 0, 2 ** 32 - 1),
    maxHands: num(input.maxHands, 0, 0, 100000),
    actionDelayMs: num(input.actionDelayMs, d.actionDelayMs, 0, 60000),
    decisionTimeoutMs: num(input.decisionTimeoutMs, d.decisionTimeoutMs, 1000, 600000),
    fallbackToBot: input.fallbackToBot ?? d.fallbackToBot,
    showHoleCards: input.showHoleCards ?? d.showHoleCards,
    record: !!input.record,
    autoStart: !!input.autoStart || !!input.record,
  };
}

/** Copy of the config without secrets (for sharing / results). */
export function stripSecrets(cfg: TournamentConfig): TournamentConfig {
  return { ...cfg, players: cfg.players.map(({ apiKey: _apiKey, ...p }) => p) };
}
