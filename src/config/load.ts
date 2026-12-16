import { defaultConfig, normalizeConfig, stripSecrets, type TournamentConfig } from './schema';

declare global {
  interface Window {
    /** Injected by the recording script (Playwright addInitScript). May contain API keys. */
    __AGENT_HOLDEM_CONFIG__?: Partial<TournamentConfig>;
    __AGENT_HOLDEM_STATE__?: 'idle' | 'running' | 'finished' | 'error' | 'stopped';
    __AGENT_HOLDEM_RESULT__?: unknown;
    __AGENT_HOLDEM_WAIT_FOR_CLICK__?: boolean;
    /** Returns the full spectator transcript of the current/last tournament (no API keys). */
    __AGENT_HOLDEM_TRANSCRIPT__?: () => unknown;
  }
}

const STORAGE_KEY = 'agent-holdem:config:v1';

export function encodeConfig(cfg: TournamentConfig): string {
  const json = JSON.stringify(stripSecrets(cfg));
  return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeConfig(s: string): Partial<TournamentConfig> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(decodeURIComponent(escape(atob(b64))));
}

/**
 * Initial config priority: injected global > ?config= URL param > localStorage > defaults.
 * URL flags: ?record=1, ?autostart=1, ?seed=N, ?hands=N, ?speed=MS
 */
export function loadInitialConfig(): { config: TournamentConfig; source: 'injected' | 'url' | 'storage' | 'default' } {
  const params = new URLSearchParams(window.location.search);
  let source: 'injected' | 'url' | 'storage' | 'default' = 'default';
  let partial: Partial<TournamentConfig> | null = null;
  if (window.__AGENT_HOLDEM_CONFIG__) {
    partial = window.__AGENT_HOLDEM_CONFIG__;
    source = 'injected';
  } else if (params.get('config')) {
    try {
      partial = decodeConfig(params.get('config')!);
      source = 'url';
      // Re-attach locally stored keys for matching player ids.
      const stored = readStored();
      if (stored && partial.players) {
        partial.players = partial.players.map((p) => ({ ...p, apiKey: stored.players.find((s) => s.provider === p.provider && s.apiKey)?.apiKey }));
      }
    } catch {
      partial = null;
    }
  }
  if (!partial) {
    const stored = readStored();
    if (stored) {
      partial = { ...stored, seed: params.get('seed') ? stored.seed : defaultConfig().seed };
      source = 'storage';
    }
  }
  const cfg = normalizeConfig(partial ?? {});
  if (params.get('record') === '1') cfg.record = true;
  if (params.get('autostart') === '1' || cfg.record) cfg.autoStart = true;
  if (params.get('seed')) cfg.seed = Number(params.get('seed')) >>> 0;
  if (params.get('hands')) cfg.maxHands = Math.max(0, Number(params.get('hands')) | 0);
  if (params.get('speed')) cfg.actionDelayMs = Math.max(0, Number(params.get('speed')) | 0);
  return { config: cfg, source };
}

function readStored(): TournamentConfig | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeConfig(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Persist config locally (including API keys — they never leave this browser except to call the provider). */
export function saveConfig(cfg: TournamentConfig) {
  try {
    const { record: _r, autoStart: _a, ...rest } = cfg;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
  } catch {
    /* ignore quota / privacy mode */
  }
}
