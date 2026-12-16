import { normalizeAction } from '../engine/game';
import { Tournament } from '../engine/tournament';
import type { BlindLevel } from '../engine/blinds';
import type { ActionRequest, HandSnapshot, LegalActions } from '../engine/types';
import { createAgent, providerLabel } from '../agents/factory';
import { BotAgent } from '../agents/bot';
import { buildPlayerView, describeEvent, positionsForHand, type PlayerView } from '../agents/view';
import type { Agent, AgentConfig, AgentDecision, InfoTools, OpponentStats } from '../agents/types';
import type { TournamentConfig } from '../config/schema';

export type RunnerStatus = 'idle' | 'preparing' | 'running' | 'paused' | 'finished' | 'stopped' | 'error';

export interface PlayerStats {
  decisions: number;
  totalLatencyMs: number;
  errors: number;
  /** Decisions that had to be corrected to a legal action. */
  corrections: number;
  toolCalls: number;
  inputTokens: number;
  outputTokens: number;
  handsDealt: number;
  vpipHands: number;
  pfrHands: number;
  bets: number;
  calls: number;
  showdowns: number;
  showdownWins: number;
  handsWon: number;
  biggestPot: number;
}

export interface LogEntry {
  id: number;
  handNumber: number;
  text: string;
  playerId?: string;
  kind: 'info' | 'action' | 'street' | 'win' | 'error' | 'elim';
  reasoning?: string;
  /** Wall-clock time (ms since epoch) when the entry was logged. */
  time: number;
}

/** Spectator record of one hand (includes everyone's hole cards — never shown to agents). */
export interface HandRecord {
  handNumber: number;
  startedAt: number;
  endedAt?: number;
  button: string;
  smallBlind: number;
  bigBlind: number;
  ante: number;
  players: Array<{ name: string; position: string; startStack: number; endStack?: number; holeCards: string[] }>;
  board: string[];
  winners: Array<{ names: string[]; amount: number; handName?: string }>;
  eliminated: Array<{ name: string; place: number }>;
}

/** One agent decision with timing and model details. */
export interface DecisionRecord {
  handNumber: number;
  street: string;
  player: string;
  startedAt: number;
  time: number;
  latencyMs: number;
  model?: string;
  holeCards: string[];
  board: string[];
  pot: number;
  toCall: number;
  stack: number;
  action: string;
  reasoning?: string;
  correction?: string;
  error?: string;
  toolCalls: Array<{ name: string; args: unknown }>;
  inputTokens?: number;
  outputTokens?: number;
}

export interface Transcript {
  title?: string;
  seed: number;
  startedAt: number;
  finishedAt?: number;
  settings: Record<string, unknown>;
  players: Array<{ name: string; provider: string; model?: string; persona?: string; strategyPrompt?: string; effort?: string; place?: number; finalChips?: number }>;
  hands: HandRecord[];
  decisions: DecisionRecord[];
  log: LogEntry[];
}

export interface SeatInfo {
  id: string;
  name: string;
  seat: number;
  stack: number;
  place?: number;
  color?: string;
  providerLabel: string;
  note?: string;
}

export interface RunnerState {
  status: RunnerStatus;
  statusMessage?: string;
  seats: SeatInfo[];
  hand: HandSnapshot | null;
  handsPlayed: number;
  level: BlindLevel;
  handsUntilNextLevel: number;
  thinkingId: string | null;
  lastAction: Record<string, { text: string; reasoning?: string; handNumber: number }>;
  log: LogEntry[];
  stats: Record<string, PlayerStats>;
  finished: boolean;
  /** Winner of the last completed hand(s), for highlight. */
  lastWinners: string[];
}

export interface TournamentResult {
  seed: number;
  handsPlayed: number;
  finishedAt: string;
  standings: Array<{
    place: number;
    id: string;
    name: string;
    provider: string;
    model?: string;
    chips: number;
    eliminatedAtHand?: number;
    stats: PlayerStats;
  }>;
}

const emptyStats = (): PlayerStats => ({
  decisions: 0, totalLatencyMs: 0, errors: 0, corrections: 0, toolCalls: 0, inputTokens: 0, outputTokens: 0,
  handsDealt: 0, vpipHands: 0, pfrHands: 0, bets: 0, calls: 0, showdowns: 0, showdownWins: 0, handsWon: 0, biggestPot: 0,
});

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (ms <= 0) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });

export class TournamentRunner {
  readonly config: TournamentConfig;
  readonly tournament: Tournament;
  private agents = new Map<string, Agent>();
  private agentNotes = new Map<string, string>();
  private listeners = new Set<(s: RunnerState) => void>();
  private state: RunnerState;
  private logId = 0;
  private history: string[] = [];
  /** Complete log (the UI state keeps only the most recent entries). */
  private fullLog: LogEntry[] = [];
  private handRecords: HandRecord[] = [];
  private decisionRecords: DecisionRecord[] = [];
  private startedAt = Date.now();
  private finishedAt?: number;
  private stopCtl = new AbortController();
  private pauseWaiters: Array<() => void> = [];
  private paused = false;
  /** Delay after each action (ms); can be changed live. */
  speedMs: number;

  constructor(config: TournamentConfig) {
    this.config = config;
    this.speedMs = config.actionDelayMs;
    this.tournament = new Tournament({
      players: config.players.map((p) => ({ id: p.id, name: p.name })),
      startingStack: config.startingStack,
      startingBigBlinds: config.startingBigBlinds,
      handsPerLevel: config.handsPerLevel,
      anteType: config.anteType,
      seed: config.seed,
      maxHands: config.maxHands,
    });
    const stats: Record<string, PlayerStats> = {};
    for (const p of config.players) stats[p.id] = emptyStats();
    this.state = {
      status: 'idle',
      seats: this.seatInfo(),
      hand: null,
      handsPlayed: 0,
      level: this.tournament.level,
      handsUntilNextLevel: this.tournament.handsUntilNextLevel,
      thinkingId: null,
      lastAction: {},
      log: [],
      stats,
      finished: false,
      lastWinners: [],
    };
  }

  // ------------------------------------------------------------ subscription

  subscribe(fn: (s: RunnerState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  getState() {
    return this.state;
  }

  private emit(patch: Partial<RunnerState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }

  private log(entry: Omit<LogEntry, 'id' | 'handNumber' | 'time'> & { handNumber?: number }) {
    const e: LogEntry = { id: ++this.logId, handNumber: entry.handNumber ?? this.tournament.currentHand?.handNumber ?? 0, time: Date.now(), ...entry };
    this.fullLog.push(e);
    const log = this.state.log.length > 400 ? this.state.log.slice(-300) : this.state.log.slice();
    log.push(e);
    this.state = { ...this.state, log };
  }

  private seatInfo(): SeatInfo[] {
    return this.tournament.players.map((p) => {
      const cfg = this.config.players.find((c) => c.id === p.id)!;
      return {
        id: p.id, name: p.name, seat: p.seat, stack: p.stack, place: p.place, color: cfg.color,
        providerLabel: providerLabel(cfg), note: this.agentNotes.get(p.id),
      };
    });
  }

  // ------------------------------------------------------------ controls

  pause() {
    this.paused = true;
    this.emit({ status: 'paused' });
  }

  resume() {
    this.paused = false;
    const w = this.pauseWaiters;
    this.pauseWaiters = [];
    w.forEach((f) => f());
    if (!this.state.finished) this.emit({ status: 'running' });
  }

  stop() {
    this.stopCtl.abort();
    this.resume();
    for (const a of this.agents.values()) a.dispose?.();
    if (!this.state.finished) this.emit({ status: 'stopped', thinkingId: null });
  }

  private async waitIfPaused() {
    if (!this.paused) return;
    await new Promise<void>((r) => this.pauseWaiters.push(r));
  }

  // ------------------------------------------------------------ info tools

  private infoTools(playerIndex: number): InfoTools {
    const t = this.tournament;
    return {
      getGameState: () => {
        const h = t.currentHand!;
        return buildPlayerView(t, h, playerIndex, h.legalActions(playerIndex));
      },
      getHandHistory: (n) => this.history.slice(-n),
      getOpponentStats: () => {
        const out: Record<string, OpponentStats> = {};
        for (const p of t.players) {
          const s = this.state.stats[p.id];
          const pct = (x: number) => (s.handsDealt ? Math.round((x / s.handsDealt) * 100) : 0);
          out[p.name] = {
            handsDealt: s.handsDealt,
            vpip: pct(s.vpipHands),
            pfr: pct(s.pfrHands),
            aggressionFactor: s.calls ? Math.round((s.bets / s.calls) * 10) / 10 : s.bets,
            showdowns: s.showdowns,
            showdownWins: s.showdownWins,
          };
        }
        return out;
      },
      getTournamentInfo: () => ({
        handsPlayed: t.handsPlayed,
        currentLevel: t.level,
        handsPerLevel: this.config.handsPerLevel,
        handsUntilNextLevel: t.handsUntilNextLevel,
        nextLevels: t.structure.slice(t.level.level, t.level.level + 3),
        anteType: this.config.anteType,
        standings: t.standings().map((p) => ({ name: p.name, chips: p.stack, place: p.place ?? null })),
        maxHands: this.config.maxHands || null,
      }),
    };
  }

  // ------------------------------------------------------------ main loop

  async run(): Promise<TournamentResult | null> {
    try {
      await this.prepareAgents();
      if (this.stopCtl.signal.aborted) return null;
      this.emit({ status: 'running', statusMessage: undefined });
      const t = this.tournament;
      while (!t.finished && !this.stopCtl.signal.aborted) {
        await this.playHand();
        if (this.stopCtl.signal.aborted) break;
        await sleep(this.speedMs * 2.5, this.stopCtl.signal);
      }
      if (this.stopCtl.signal.aborted) return null;
      const byLimit = t.players.filter((p) => p.stack > 0).length > 1;
      this.log({ kind: 'info', text: byLimit ? `Hand limit reached after ${t.handsPlayed} hands. Chip leader: ${t.standings()[0].name}` : `Tournament finished after ${t.handsPlayed} hands. Winner: ${t.standings()[0].name}` });
      this.finishedAt = Date.now();
      this.emit({ status: 'finished', finished: true, seats: this.seatInfo(), thinkingId: null });
      return this.result();
    } catch (e) {
      this.log({ kind: 'error', text: `Runner error: ${(e as Error).message}` });
      this.emit({ status: 'error', statusMessage: (e as Error).message });
      throw e;
    }
  }

  private async prepareAgents() {
    this.emit({ status: 'preparing', statusMessage: 'Preparing agents…' });
    for (const cfg of this.config.players) {
      let agent = await createAgent(cfg, this.config.seed);
      if (agent.prepare) {
        try {
          const note = await agent.prepare((msg) => this.emit({ statusMessage: `${cfg.name}: ${msg}` }));
          if (note) this.log({ kind: 'info', text: `${cfg.name}: ${note}` });
        } catch (e) {
          const msg = (e as Error).message;
          if (this.config.fallbackToBot) {
            agent = new BotAgent({ ...cfg, provider: 'bot', botStyle: 'balanced' }, this.config.seed);
            this.agentNotes.set(cfg.id, 'fallback: bot');
            this.log({ kind: 'error', text: `${cfg.name}: ${msg} → using built-in bot instead.` });
          } else {
            throw new Error(`${cfg.name}: ${msg}`);
          }
        }
      }
      this.agents.set(cfg.id, agent);
    }
    this.emit({ seats: this.seatInfo() });
  }

  private async playHand() {
    const t = this.tournament;
    const hand = t.nextHand();
    const nameOf = (id: string) => hand.players.find((p) => p.id === id)?.name ?? id;
    this.log({ kind: 'info', text: `— Hand #${hand.handNumber} · blinds ${hand.smallBlind}/${hand.bigBlind}${hand.ante ? ` · ante ${hand.ante}` : ''} · button ${hand.players[hand.buttonIndex].name}` });
    for (const p of hand.players) this.state.stats[p.id].handsDealt++;
    const positions = positionsForHand(hand);
    const record: HandRecord = {
      handNumber: hand.handNumber,
      startedAt: Date.now(),
      button: hand.players[hand.buttonIndex].name,
      smallBlind: hand.smallBlind,
      bigBlind: hand.bigBlind,
      ante: hand.ante,
      players: hand.players.map((p, i) => ({ name: p.name, position: positions[i], startStack: p.startStack, holeCards: p.hole.slice() })),
      board: [],
      winners: [],
      eliminated: [],
    };
    this.handRecords.push(record);
    this.emit({
      hand: hand.snapshot(), handsPlayed: t.handsPlayed, level: t.level, handsUntilNextLevel: t.handsUntilNextLevel,
      lastAction: {}, lastWinners: [], seats: this.seatInfo(),
    });
    // Skip only the opening events (hand start, blinds/antes). Anything after them — e.g. a board run out
    // during start() because the blinds put everyone all-in — is still logged.
    let eventCursor = 0;
    while (eventCursor < hand.events.length && ['hand_start', 'post'].includes(hand.events[eventCursor].kind)) eventCursor++;
    const vpip = new Set<string>();
    const pfr = new Set<string>();

    while (!hand.complete) {
      if (this.stopCtl.signal.aborted) return;
      await this.waitIfPaused();
      const idx = hand.toAct!;
      const player = hand.players[idx];
      const legal = hand.legalActions(idx);
      const view = buildPlayerView(t, hand, idx, legal);
      this.emit({ thinkingId: player.id, hand: hand.snapshot() });

      const decisionStarted = Date.now();
      const decision = await this.askAgent(player.id, view, legal, idx);
      const { action, note } = normalizeAction(legal, decision.action);
      const decisionRecord: DecisionRecord = {
        handNumber: hand.handNumber,
        street: hand.street,
        player: player.name,
        startedAt: decisionStarted,
        time: Date.now(),
        latencyMs: Date.now() - decisionStarted,
        model: decision.model,
        holeCards: player.hole.slice(),
        board: hand.board.slice(),
        pot: hand.potTotal,
        toCall: legal.callAmount,
        stack: player.stack,
        action: '',
        reasoning: decision.reasoning,
        correction: note,
        error: decision.error,
        toolCalls: decision.toolCalls.map((c) => ({ name: c.name, args: c.args })),
        inputTokens: decision.usage?.inputTokens,
        outputTokens: decision.usage?.outputTokens,
      };
      this.decisionRecords.push(decisionRecord);
      const stats = this.state.stats[player.id];
      if (note) stats.corrections++;
      if (hand.street === 'preflop') {
        if (action.type === 'call' || action.type === 'bet' || action.type === 'raise' || action.type === 'allin') vpip.add(player.id);
        if (action.type === 'raise' || action.type === 'bet' || (action.type === 'allin' && legal.maxRaiseTo > legal.currentBet)) pfr.add(player.id);
      }
      const street = hand.street;
      let applied;
      try {
        applied = hand.act(action as ActionRequest, decision.reasoning);
      } catch (e) {
        // Should not happen after normalization; fall back to safest legal action.
        stats.errors++;
        applied = hand.act(legal.canCheck ? { type: 'check' } : { type: 'fold' }, `engine rejected: ${(e as Error).message}`);
      }
      if (applied.type === 'bet' || applied.type === 'raise') stats.bets++;
      if (applied.type === 'call') stats.calls++;

      // Log new events.
      const newEvents = hand.events.slice(eventCursor);
      eventCursor = hand.events.length;
      for (const ev of newEvents) {
        const text = describeEvent(ev, nameOf);
        if (!text) continue;
        if (ev.kind === 'action') {
          this.log({ kind: 'action', text: text + (note ? ` [corrected: ${note}]` : ''), playerId: ev.playerId, reasoning: decision.reasoning });
        } else if (ev.kind === 'street') this.log({ kind: 'street', text });
        else if (ev.kind === 'award' || ev.kind === 'showdown') this.log({ kind: 'win', text });
        else this.log({ kind: 'info', text });
      }
      const actionText = describeEvent({ kind: 'action', playerId: player.id, street, action: applied }, () => '')!.trim();
      decisionRecord.action = actionText;
      decisionRecord.time = Date.now();
      this.emit({
        hand: hand.snapshot(),
        thinkingId: null,
        lastAction: { ...this.state.lastAction, [player.id]: { text: actionText, reasoning: decision.reasoning, handNumber: hand.handNumber } },
        stats: { ...this.state.stats },
      });
      // Pause a bit longer when a new street is dealt.
      const dealt = newEvents.some((e) => e.kind === 'street');
      await sleep(this.speedMs * (dealt ? 1.5 : 1), this.stopCtl.signal);
    }

    // Hand complete. Log any events not yet logged — e.g. a hand that ends without a single decision
    // because blinds/antes put everyone all-in, so the board runs out inside hand.start().
    for (const ev of hand.events.slice(eventCursor)) {
      const text = describeEvent(ev, nameOf);
      if (!text) continue;
      if (ev.kind === 'street') this.log({ kind: 'street', text });
      else if (ev.kind === 'award' || ev.kind === 'showdown') this.log({ kind: 'win', text });
      else this.log({ kind: 'info', text });
    }
    eventCursor = hand.events.length;
    for (const id of vpip) this.state.stats[id].vpipHands++;
    for (const id of pfr) this.state.stats[id].pfrHands++;
    const winners = new Set<string>();
    for (const a of hand.awards) {
      for (const w of a.winners) {
        winners.add(w);
        this.state.stats[w].biggestPot = Math.max(this.state.stats[w].biggestPot, a.amount);
      }
    }
    for (const w of winners) this.state.stats[w].handsWon++;
    for (const s of hand.showdown) {
      this.state.stats[s.playerId].showdowns++;
      if (winners.has(s.playerId)) this.state.stats[s.playerId].showdownWins++;
    }
    record.board = hand.board.slice();
    record.winners = hand.awards.map((a) => ({ names: a.winners.map(nameOf), amount: a.amount, handName: a.handName }));
    record.players.forEach((rp, i) => (rp.endStack = hand.players[i].stack));
    record.endedAt = Date.now();
    const elims = t.completeHand();
    record.eliminated = elims.map((e) => ({ name: nameOf(e.playerId), place: e.place }));
    for (const e of elims) this.log({ kind: 'elim', text: `${nameOf(e.playerId)} is eliminated in place #${e.place}` });
    this.history.push(this.summarizeHand(hand.handNumber, nameOf));
    this.emit({
      hand: hand.snapshot(),
      thinkingId: null,
      handsPlayed: t.handsPlayed,
      seats: this.seatInfo(),
      lastWinners: [...winners],
      stats: { ...this.state.stats },
      level: t.level,
      handsUntilNextLevel: t.handsUntilNextLevel,
    });
  }

  private summarizeHand(handNumber: number, nameOf: (id: string) => string): string {
    const h = this.tournament.currentHand!;
    const lines = h.events.map((e) => describeEvent(e, nameOf)).filter(Boolean);
    return `Hand #${handNumber} (blinds ${h.smallBlind}/${h.bigBlind}, button ${h.players[h.buttonIndex].name}):\n` + lines.map((l) => `  ${l}`).join('\n');
  }

  private async askAgent(playerId: string, view: PlayerView, legal: LegalActions, idx: number): Promise<AgentDecision> {
    const agent = this.agents.get(playerId)!;
    const cfg: AgentConfig = agent.config;
    const stats = this.state.stats[playerId];
    const timeoutMs = cfg.timeoutMs ?? (cfg.provider === 'bot' ? 10_000 : this.config.decisionTimeoutMs);
    const ctl = new AbortController();
    const onStop = () => ctl.abort();
    this.stopCtl.signal.addEventListener('abort', onStop, { once: true });
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const started = performance.now();
    try {
      const d = await Promise.race([
        agent.decide({ view, legal, signal: ctl.signal, tools: this.infoTools(idx) }),
        new Promise<never>((_, rej) => ctl.signal.addEventListener('abort', () => rej(new Error(`timeout after ${timeoutMs} ms`)), { once: true })),
      ]);
      stats.decisions++;
      stats.totalLatencyMs += performance.now() - started;
      stats.toolCalls += d.toolCalls.length;
      stats.inputTokens += d.usage?.inputTokens ?? 0;
      stats.outputTokens += d.usage?.outputTokens ?? 0;
      return d;
    } catch (e) {
      stats.decisions++;
      stats.errors++;
      stats.totalLatencyMs += performance.now() - started;
      const full = this.stopCtl.signal.aborted ? 'stopped' : (e as Error).message;
      const msg = full.length > 140 ? full.slice(0, 140) + '…' : full;
      if (!this.stopCtl.signal.aborted) this.log({ kind: 'error', text: `${cfg.name}: ${msg} → ${legal.canCheck ? 'check' : 'fold'}`, playerId });
      return { action: legal.canCheck ? { type: 'check' } : { type: 'fold' }, reasoning: `(error: ${msg})`, toolCalls: [], error: full };
    } finally {
      clearTimeout(timer);
      this.stopCtl.signal.removeEventListener('abort', onStop);
    }
  }

  /** Full spectator transcript: every hand, decision and log entry with wall-clock times. No API keys. */
  transcript(): Transcript {
    const c = this.config;
    return {
      title: c.title,
      seed: c.seed,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      settings: {
        startingStack: c.startingStack,
        startingBigBlinds: c.startingBigBlinds,
        handsPerLevel: c.handsPerLevel,
        anteType: c.anteType,
        maxHands: c.maxHands,
        blindStructure: this.tournament.structure.slice(0, 8),
      },
      players: c.players.map((p) => {
        const tp = this.tournament.players.find((q) => q.id === p.id);
        return {
          name: p.name,
          provider: this.agentNotes.get(p.id) ? `${p.provider} (fallback: bot)` : p.provider,
          model: p.provider === 'bot' ? p.botStyle : p.model,
          persona: p.persona,
          strategyPrompt: p.strategyPrompt,
          effort: p.effort,
          place: tp?.place,
          finalChips: tp?.stack,
        };
      }),
      hands: structuredClone(this.handRecords),
      decisions: structuredClone(this.decisionRecords),
      log: this.fullLog.slice(),
    };
  }

  result(): TournamentResult {
    const t = this.tournament;
    return {
      seed: this.config.seed,
      handsPlayed: t.handsPlayed,
      finishedAt: new Date().toISOString(),
      standings: t.standings().map((p, i) => {
        const cfg = this.config.players.find((c) => c.id === p.id)!;
        return {
          place: p.place ?? i + 1,
          id: p.id,
          name: p.name,
          provider: this.agentNotes.get(p.id) ? `${cfg.provider} (fallback: bot)` : cfg.provider,
          model: cfg.provider === 'bot' ? cfg.botStyle : cfg.model,
          chips: p.stack,
          eliminatedAtHand: p.eliminatedAtHand,
          stats: this.state.stats[p.id],
        };
      }),
    };
  }
}
