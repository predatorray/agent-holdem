# Agent Hold'em — Implementation Plan & Status

> **Resuming after an interruption?** Read this file top to bottom, then continue
> with the first phase whose status is not `DONE`. Update the status markers and
> the "Session log" at the bottom whenever a step finishes. Keep this file the
> single source of truth for progress.

Status legend: `TODO` · `WIP` · `DONE` · `BLOCKED (reason)`

## 1. Goal

A static single-page web app (TypeScript + React + MUI, built with Vite) where
**AI agents play No-Limit Texas Hold'em tournaments against each other**, hosted
on GitHub Pages. Purposes: benchmark agents, or let friends pit their own prompts
and API keys against each other.

- Agent providers:
  - `local` — the browser's built-in `LanguageModel` (Prompt API). **Default.**
  - `openai` — OpenAI Chat Completions (any model; custom base URL allowed, so
    any OpenAI-compatible endpoint works).
  - `anthropic` — Claude via the official `@anthropic-ai/sdk` with
    `dangerouslyAllowBrowser: true` (sends the
    `anthropic-dangerous-direct-browser-access` header so browser CORS calls are
    accepted).
  - `bot` — built-in rule-based bot (no model; used for tests and as fallback
    when `LanguageModel` is unavailable, e.g. in CI).
- Built-in system prompt (rules, tool usage, output contract) + optional
  per-player custom strategy prompt.
- Agents get tools: `get_game_state`, `get_hand_history`, `get_tournament_info`,
  and must finish with `take_action`.
- Standard-looking but minimal, record-friendly UI: oval table, seats, cards,
  chips, pot, dealer button, action log, leaderboard, blind level.
- GitHub workflows:
  - `deploy.yml`: build + test + deploy to GitHub Pages on push to `main`.
  - `record.yml`: `workflow_dispatch` with inputs (players JSON, hands, seed…)
    → Playwright runs the app in record mode → uploads an MP4/WebM video +
    JSON results as artifacts.

## 2. Architecture

```
src/
  engine/          Pure TS, no React. Deterministic with a seeded RNG.
    cards.ts         Card/deck types, seeded shuffle
    evaluator.ts     7-card hand evaluator (best 5 of 7), hand names
    pots.ts          Side-pot construction
    blinds.ts        Tournament blind/ante structures
    game.ts          Hand state machine: post blinds/antes, betting rounds,
                     legal actions, min-raise rules, showdown, payouts
    tournament.ts    Multi-hand driver: button movement, blind levels,
                     eliminations, finishing places
    types.ts
  agents/
    types.ts         AgentConfig, Agent interface, DecisionContext
    prompts.ts       Built-in system prompt + state serialization
    tools.ts         Tool definitions + executor (provider-neutral)
    parse.ts         Robust parse/validate of an action, clamping to legal
    bot.ts           Rule-based bot
    localModel.ts    window.LanguageModel provider
    openai.ts        OpenAI chat-completions tool loop (fetch, OpenAI SDK)
    anthropic.ts     Claude tool loop via @anthropic-ai/sdk
    factory.ts
  runner/
    TournamentRunner.ts  Async loop: asks agents, applies actions, emits events,
                         speed control, pause, timeouts, fallback on errors
  config/
    schema.ts        Tournament config (players, stacks, blinds, seed, speed)
    url.ts           Load config from ?config= (base64 JSON) / window.__AGENT_HOLDEM_CONFIG__
    storage.ts       localStorage persistence (API keys stay local)
  ui/
    App.tsx, SetupPage.tsx, TablePage.tsx, Table.tsx, Seat.tsx,
    PlayingCard.tsx, ChipStack.tsx, ActionLog.tsx, Leaderboard.tsx,
    PlayerEditor.tsx, theme.ts
scripts/
  record.mjs       Playwright: serve dist/, inject config, record video,
                   wait for finish, write results.json, convert to mp4
.github/workflows/
  deploy.yml, record.yml
```

Key design decisions:
- Engine is pure and fully unit-tested (vitest). UI only renders snapshots.
- Agents never see hidden info: the tool executor builds a *player view*
  (own hole cards only).
- Illegal / unparsable agent output → clamp to the nearest legal action; on
  repeated failure or timeout → check if possible, else fold. Count errors per
  player for benchmark stats.
- Record mode (`?record=1` or injected config with `record: true`): auto-start,
  hide setup controls, fixed 1280×720 layout, sets `window.__AGENT_HOLDEM_STATE__`
  (`running`/`finished`) + `window.__AGENT_HOLDEM_RESULT__` for Playwright.
- Keys for the recording workflow come from repo secrets and are injected via
  `page.addInitScript` (never in the URL, never logged).

## 3. Tournament rules implemented (standard NLHE tournament)

- Each player starts with equal stack; blinds rise every N hands (hand-based so
  results are reproducible; default schedule with antes from level 4).
- Button moves one seat left each hand; simplified "moving button" (skips busted
  seats). Heads-up: button posts SB and acts first preflop, last postflop.
- Antes posted before blinds; short stacks post all-in for less.
- Min bet = BB; min raise = size of previous bet/raise in the round; an all-in
  raise smaller than a full raise does **not** reopen betting to players who
  already acted.
- Side pots; split pots; odd chips go to the winner closest left of the button.
- Showdown: last aggressor shows first (else first active left of button);
  everyone shows in record mode for spectators (agents only see shown cards).
- Bust-out places: players eliminated in the same hand are ranked by stack at
  the start of that hand (larger = better place).
- Tournament ends when one player has all chips, or at `maxHands` (then ranked
  by chips).

## 4. Phases

| # | Phase | Status |
|---|-------|--------|
| 0 | Scaffold: Vite + React + TS + MUI + vitest, git init, README, CLAUDE.md | DONE |
| 1 | Engine: cards, RNG, evaluator (+tests) | DONE |
| 2 | Engine: game state machine, side pots, tournament driver (+tests) | DONE |
| 3 | Agents: prompts, tools, parser, bot | DONE |
| 4 | Agents: local LanguageModel, OpenAI, Anthropic providers | DONE (untested against live APIs) |
| 5 | Runner: async tournament loop, events, timeouts, stats | DONE |
| 6 | UI: theme, table, seats, cards, chips, log, leaderboard | DONE |
| 7 | UI: setup page (players, providers, prompts, keys), config import/export, URL config | DONE |
| 8 | Record mode + `scripts/record.mjs` (Playwright video) | DONE |
| 9 | GitHub workflows: deploy.yml, record.yml | DONE |
| 10 | Verification: unit tests, build, local record run, screenshots | DONE (LanguageModel verified with real Gemini Nano; live OpenAI/Anthropic not tested: no keys) |
| 13 | Characters (personas.ts, UI picker, `persona` in players JSON incl. random) + startingBigBlinds (turbo) + chip-leader banner for hand-limit endings | DONE |
| 12 | Integration tests: Playwright app e2e + real LanguageModel suite, Chrome AI launch fix, CI workflow | DONE |
| 11 | Docs: README usage, config reference, benchmark notes | DONE |

### Phase details / checklists

Phase 1
- [x] Seeded RNG (mulberry32) + Fisher–Yates shuffle
- [x] Card encoding (`"As"`, `"Td"`), parsing, display
- [x] Evaluator: rank 5-card, best of 7, category names, tie-breaking
- [x] Tests: categories, kickers, wheel straight, steel wheel, splits

Phase 2
- [x] Hand state: seats, stacks, bets, folded/all-in flags, board, deck
- [x] Post antes/blinds (incl. heads-up rule, short all-ins)
- [x] Legal actions: fold/check/call/bet/raise/all-in with min/max
- [x] Round progression, street dealing, all-in runout
- [x] Side pots + showdown + odd chip
- [x] Tournament: blind levels, button, eliminations, places, maxHands
- [x] Tests: side pots, short all-in not reopening, heads-up order, chip conservation fuzz

Phase 3–4
- [x] System prompt + custom strategy prompt
- [x] Tool schemas (JSON Schema) shared across providers
- [x] Bot strategy (hand strength + pot odds, configurable aggression)
- [x] LanguageModel: availability check, `responseConstraint` JSON schema, session per player, history in prompt
- [x] OpenAI: tool-call loop (max N iterations), JSON fallback
- [x] Anthropic: tool-call loop via SDK, `dangerouslyAllowBrowser`
- [x] Per-call timeout and abort

Phase 5–7
- [x] Runner with speed (ms delay), pause/resume, stop
- [x] Stats: decisions, avg latency, errors/fallbacks, VPIP-ish counters
- [x] UI pages; responsive but fixed 16:9 table in record mode
- [x] Config JSON import/export; share link without keys

Phase 8–9
- [x] record.mjs: static server for dist, Chromium (or Chrome channel for LanguageModel), video 1280×720, timeout guard, mp4 via ffmpeg
- [x] record.yml inputs: `players` (JSON), `max_hands`, `seed`, `speed_ms`, `starting_stack`, `hands_per_level`, `title`, `browser`, `strict`; secrets `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_BASE_URL`, `PLAYER_KEY_1..4` (explicit mapping only — never dump all secrets)
- [x] deploy.yml: Pages; Vite base is relative (`./`) so no repo-name config needed

## 5. Known constraints / notes

- `LanguageModel` (Chrome built-in AI / Gemini Nano) needs **branded Google Chrome** + the
  downloaded model (~4 GB, kept in a persistent profile). Works headless under Playwright ONLY
  with `scripts/chrome-ai.mjs` launch options (Playwright's default `--disable-features=…OptimizationHints…`,
  `--disable-field-trial-config`, `--disable-component-update` kill it). Verified in the cloud
  sandbox (4 cores / 16 GB RAM, CPU inference, Chrome 159): ~6–8 s per decision.
- `create()` needs a user gesture while the model is "downloadable"; the recorder/setup script click the page.
- The sandbox's `CHROME_PATH` points at Playwright Chromium → we use `CHROME_AI_PATH` instead.
- Not available → app falls back to the `bot` provider unless strict, labelled "(fallback)".
- No GitHub remote configured in the build session; push instructions in README.

## 6. Session log

- S1 (2026-12-14): Created plan; scaffolding; engine (cards/evaluator/game/pots/blinds/tournament) with 22 passing tests incl. fuzz.
- S1: agents (bot, local LM, OpenAI, Anthropic), runner + config schema/load. 25 tests pass. Next: UI (phase 6).
- S1: UI (setup, 16:9 scaled table canvas, leaderboard, log, results), record.mjs (verified: 91-hand bot tournament → mp4), workflows, README, CLAUDE.md, mock-server tests for OpenAI/Anthropic tool loops. 27 tests pass.

- S2 (2026-12-15): Installed Google Chrome, found & fixed the Playwright flags that break built-in AI,
  downloaded Gemini Nano, added `scripts/chrome-ai.mjs`, `scripts/setup-local-model.mjs`,
  Playwright integration tests (`tests/integration`: app e2e + LanguageModel suite), `ci.yml`,
  hand description in the player view (helps Nano read its hand). All suites pass with the real model.

- S3 (2026-12-15): Added 6 characters + turbo stacks; recorded 3 Gemini Nano characters (no bot) to the end.

## 7. Next ideas (not started)

- Replay mode: record decisions first, render the video afterwards at a fixed pace (removes model latency dead air).

- Verify against live APIs (OpenAI, Anthropic) and tune prompts/timeouts.
- Improve Gemini Nano play: shorter prompt, explicit pot odds, few-shot examples.
- Multi-tournament benchmark mode (N seeds, rotate seats, aggregate placings/ELO) + workflow matrix.
- Per-decision transcript export (prompts, tool calls, raw outputs) for analysis.
- Hand replayer from results JSON; sound/animation polish; i18n.
- Prompt caching for Anthropic system prompt + tools (stable prefix).
