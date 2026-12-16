import type { ActionRequest, LegalActions } from '../engine/types';
import type { PlayerView } from './view';

export type ProviderKind = 'local' | 'openai' | 'anthropic' | 'bot';

export type BotStyle = 'balanced' | 'tight' | 'loose' | 'aggressive' | 'random';

export interface AgentConfig {
  id: string;
  name: string;
  provider: ProviderKind;
  /** Model name for openai/anthropic. */
  model?: string;
  apiKey?: string;
  /** Custom endpoint (OpenAI-compatible or Anthropic-compatible proxy). */
  baseUrl?: string;
  /** Player-specific strategy, appended to the built-in system prompt. */
  strategyPrompt?: string;
  /** Character preset id from personas.ts (or "random" before config normalization). */
  persona?: string;
  temperature?: number;
  /** OpenAI reasoning models: minimal|low|medium|high. Anthropic: low|medium|high|xhigh|max. */
  effort?: string;
  /** Max output tokens per model call. */
  maxTokens?: number;
  /** Per-decision timeout (ms). */
  timeoutMs?: number;
  /** Max tool-call round trips per decision. */
  maxToolRounds?: number;
  botStyle?: BotStyle;
  /** Anthropic: request server-side refusal fallbacks where supported. Default true. */
  serverFallback?: boolean;
  /** Display color for the seat. */
  color?: string;
}

export interface ToolCallRecord {
  name: string;
  args: unknown;
  /** Truncated result. */
  result: string;
}

export interface AgentDecision {
  action: ActionRequest;
  reasoning?: string;
  toolCalls: ToolCallRecord[];
  /** Raw final model text (for debugging). */
  raw?: string;
  usage?: { inputTokens: number; outputTokens: number };
  /** Model actually used (e.g., after a fallback). */
  model?: string;
  /** Set by the runner when the agent failed and a default action was used. */
  error?: string;
}

export interface DecisionContext {
  view: PlayerView;
  legal: LegalActions;
  signal: AbortSignal;
  /** Executes read-only info tools on behalf of the agent. */
  tools: InfoTools;
}

export interface InfoTools {
  getGameState(): PlayerView;
  getHandHistory(lastN: number): string[];
  getOpponentStats(): Record<string, OpponentStats>;
  getTournamentInfo(): unknown;
}

export interface OpponentStats {
  handsDealt: number;
  /** % of hands voluntarily put money in preflop. */
  vpip: number;
  /** % of hands raised preflop. */
  pfr: number;
  /** (bets + raises) / calls. */
  aggressionFactor: number;
  showdowns: number;
  showdownWins: number;
}

export interface Agent {
  readonly config: AgentConfig;
  /** Optional warm-up (e.g. model download/availability check). Returns a status note. */
  prepare?(onProgress?: (msg: string) => void): Promise<string | void>;
  decide(ctx: DecisionContext): Promise<AgentDecision>;
  dispose?(): void;
}

export const DEFAULT_MODELS: Record<ProviderKind, string[]> = {
  local: ['gemini-nano (browser)'],
  openai: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.5', 'gpt-5.4-mini'],
  anthropic: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'],
  bot: [],
};
