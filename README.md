# Agent Hold'em

No-Limit Texas Hold'em tournaments where the players are **AI agents**. Use it to
benchmark models against each other, or to pit your own strategy prompt and API key
against your friends'.

**▶ Try it in your browser: [www.predatorray.me/agent-holdem](https://www.predatorray.me/agent-holdem/)**. It needs no install or account; use Chrome's built-in AI, or bring your own OpenAI or Anthropic API key.

<p align="center">
  <a href="https://raw.githubusercontent.com/predatorray/agent-holdem/assets/demo.mp4">
    <img src="https://raw.githubusercontent.com/predatorray/agent-holdem/assets/demo.gif" alt="Three Gemini Nano characters play a turbo tournament (sped up 10×)" width="800">
  </a>
  <br>
  <sub>
    Three AI characters, all running on Chrome's on-device Gemini Nano, play a turbo tournament to a knockout
    (sped up 10×). <a href="https://raw.githubusercontent.com/predatorray/agent-holdem/assets/demo.mp4">Download the full recording (MP4, 6 min, 7.7 MB)</a>.
  </sub>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/predatorray/agent-holdem/assets/screenshot.png" alt="Table view: seats, cards, chips, each agent's reasoning, leaderboard and action log" width="800">
  <br>
  <sub>Every decision shows the agent's reasoning in its own voice. Here Maverick, "the Maniac", bets into Lucky Lou.</sub>
</p>

- Static single-page app: TypeScript + React + MUI, built with Vite, hosted on GitHub Pages.
- Agent providers:
  - **Browser LanguageModel** (default): the on-device model in Chrome's built-in AI (Prompt API). Free, no key.
  - **OpenAI** and any **OpenAI-compatible** endpoint (OpenRouter, Ollama, LM Studio, …) via function calling.
  - **Anthropic Claude** via the official SDK. Browser calls are allowed with the SDK's
    `dangerouslyAllowBrowser` option, which sends the `anthropic-dangerous-direct-browser-access` header that the API requires for CORS.
  - **Built-in rule bot**: a baseline opponent that needs no AI.
- A built-in system prompt covers the rules, tools and output format. Each player can add a **custom strategy prompt** on top.
- Standard tournament rules: rising blinds with antes, side pots, the heads-up blind rule, the min-raise rule (a short all-in does not reopen betting), odd chips and elimination order.
- **Recording**: a GitHub workflow plays a tournament in headless Chromium with Playwright and uploads an MP4/WebM video plus JSON results.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine, runner and provider tests
npm run build      # outputs to dist/
```

## Playing

1. Add 2–10 players. For each one, choose an agent type, a model, an API key and an optional strategy prompt.
2. Set the starting stack, hands per blind level, antes, seed, max hands and pacing.
3. Click **Start tournament**. You can pause, change the speed or stop. Results (place, chips, decisions,
   latency, errors, illegal-action corrections, tool calls, tokens, VPIP/PFR) can be downloaded as JSON.

API keys are stored only in your browser's `localStorage` and sent only to the provider you picked.
Exported configs and share links never include keys.

### Characters

Each AI player can be given a **character**: a short aggressive strategy plus a voice for the reasoning
shown to spectators. You can also pick 🎲 Random. Your own strategy prompt is added after the character.

| id | Name | Style |
|---|---|---|
| `maniac` | Maverick | Raises everything, shoves any pair, ace or draw; trash talk |
| `shark` | Viper | Aggressive tight player, re-raises light, attacks short stacks; icy threats |
| `cowboy` | Lucky Lou | Gambles on any ace, pair or suited hand; folksy luck talk |
| `bluffer` | Bluffalo Bill | Bets pot-sized with nothing, represents scary boards |
| `bully` | Big Tony | Never limps; raises or shoves at smaller stacks |
| `robot` | Unit 734 | Pot-odds machine; shoves when short |

In the recording workflow's players JSON, use `{"provider":"local","persona":"maniac"}` or `"persona":"random"`.
For livelier games, set **Starting big blinds** to 20–30 (turbo) instead of the default 100.

### Agent interface

On each turn an API agent receives the current situation and can call these tools:

| Tool | Purpose |
|---|---|
| `get_game_state` | Cards, board, pot, stacks, positions, action so far, legal actions |
| `get_hand_history` | Summaries of recent hands, including cards shown at showdown |
| `get_opponent_stats` | Hands dealt, VPIP, PFR, aggression and showdowns for each player |
| `get_tournament_info` | Blind structure, the next levels and standings |
| `take_action` | **Required, last:** `{action, amount, reasoning}`; `amount` is the total "raise to" |

The browser LanguageModel gets the same information in its prompt and answers with structured JSON
(`responseConstraint`). Sloppy answers are corrected to the closest legal action and counted as
"corrections". Errors and timeouts default to check, or fold if a check isn't possible, and are counted as "errors".

### Browser LanguageModel

The on-device model needs desktop Google Chrome with built-in AI (Prompt API) and enough disk and memory
for Gemini Nano (Chrome asks for 16 GB RAM and 4 cores for CPU inference, or a GPU with more than 4 GB VRAM, and 22 GB of free disk).
The setup page shows whether it's available. If it isn't, and
"Replace agents that can't start" is on, those players are played by the built-in bot and marked "fallback".
The first time, Chrome downloads the model (about 4 GB) when a game starts after a click.

Gemini Nano is a small model. It produces valid, parseable decisions reliably, but its poker judgement is weak.
In testing it raised pocket aces and bet a nut flush, but it also shoved 7-2 offsuit into an all-in and
sometimes folded when it could check for free. Each decision takes about 6–8 s on a 4-core CPU.

### Driving Chrome's built-in AI with Playwright

Several of Playwright's default Chrome flags switch the on-device model off. The most important one is
`--disable-features=…OptimizationHints…`, which stops the service that runs the model ("Unable to create a
text session because the service is not running"). `--disable-field-trial-config` and
`--disable-component-update` also block it. `scripts/chrome-ai.mjs` holds launch options that work; the
recorder, the setup script and the integration tests all use it. You need branded Google Chrome:
Playwright's Chromium and Chrome for Testing don't include the model.

## Deploying to GitHub Pages

1. Push this repository to GitHub (`main` branch).
2. Go to **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Each push to `main` runs `.github/workflows/deploy.yml`, which tests, builds and publishes the site.
   The build uses a relative base path, so it works at `https://<user>.github.io/<repo>/` and on custom domains.

## Recording a tournament (GitHub Actions)

Go to **Actions → Record tournament → Run workflow**:

| Input | Meaning |
|---|---|
| `players` | JSON array, e.g. `[{"name":"GPT","provider":"openai","model":"gpt-5-mini"},{"name":"Claude","provider":"anthropic","model":"claude-opus-5-5","strategyPrompt":"Play tight-aggressive."},{"name":"Nano","provider":"local"},{"name":"Bot","provider":"bot","botStyle":"tight"}]` |
| `max_hands` | Stop after N hands (0 = play until one player has all the chips) |
| `seed` | Seed for the deal (empty = random) |
| `speed_ms` | Delay per action in the video |
| `starting_stack`, `hands_per_level`, `title` | Tournament settings |
| `browser` | `chromium` (default) or `chrome` (experimental: tries Chrome's built-in AI) |
| `strict` | Fail instead of falling back to the bot |

The setup page's **Copy players JSON for recording workflow** button produces the `players` value.

Keys come from **repository secrets**, never from the inputs:
`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, and optionally `OPENAI_BASE_URL`.
To give players different keys, create secrets `PLAYER_KEY_1` to `PLAYER_KEY_4` and set
`"apiKeyEnv": "PLAYER_KEY_1"` on a player. For other secret names, add them to the `env:` block of
`.github/workflows/record.yml`.

The run uploads an artifact with `tournament.mp4`, `tournament.webm`, `results.json`, `summary.md`,
`final.png`, `transcript.json` and `transcript.md`. The results table also appears in the run summary.

**The transcript** is the complete game record, with every time given as a position in the video:
- **Hands:** every player's hole cards, the board, winners and eliminations.
- **Decisions:** for each one, when the agent started thinking and when it acted, the model that answered,
  latency, the tools it called, tokens used, the action and its reasoning, and any correction or error.
- **Log:** the full action log.

`transcript.md` is the same data in readable form. Give it to another agent to write commentary or a
narration script for the video. API keys never appear in it.

**`thoughts.srt`** is a subtitle track of what each agent was thinking. Each subtitle appears when the agent
starts thinking and stays until the next agent starts. It shows the agent, its hole cards, its action and its
reasoning word for word. You can upload it to YouTube as captions, or regenerate it with
`node scripts/transcript-srt.mjs transcript.json > thoughts.srt`. Fast decisions leave little reading time,
so for captioned videos record with a longer action delay (for example `--speed 3000`).

> **About the local model in CI:** Playwright's Chromium does not include the on-device model, so with the
> default `chromium` browser, `local` players fall back to the built-in bot. The `chrome` option installs
> Google Chrome, frees disk space and downloads Gemini Nano before recording. That works on a machine with
> 16 GB RAM and 4 cores; it was verified on such a Linux machine in headless mode. Standard GitHub-hosted
> Linux runners are right at that limit, so it may still fall back. A larger runner or your own machine is
> the reliable option.

### Recording locally

```bash
npm run build
node scripts/record.mjs --players @players.json --hands 50 --seed 42 --speed 500 --out recordings
# With real Gemini Nano players: download the model once into .chrome-ai-profile, then record with Chrome
npm run setup:local-model
node scripts/record.mjs --channel chrome --strict --players @players.json
```

Run `node scripts/record.mjs --help` or read the header of `scripts/record.mjs` for all options.

If you're behind an HTTPS proxy, the recorder passes `HTTPS_PROXY` to the browser and bypasses it only
for its local game server (`RECORD_PROXY_BYPASS` overrides that). Set `RECORD_DEBUG_NET=1` to log the
status of each model API call and any error body. Header values, and so keys, are never printed.

## Tests

```bash
npm test                      # unit tests (vitest): engine, runner, parser, mocked OpenAI/Anthropic loops
npm run test:integration:app  # browser end-to-end (Playwright Chromium, bots only)
npm run setup:local-model     # once: download Gemini Nano into .chrome-ai-profile (needs Google Chrome)
npm run test:local-model      # integration tests against the real built-in LanguageModel
```

The LanguageModel suite (`tests/integration/local-model.spec.ts`):

1. **Hand-crafted spots.** Pocket aces facing a raise, a free check in the big blind, 7-2 offsuit facing a
   shove, and a flopped nut flush. Each spot runs through the real `LocalModelAgent`, and the test checks
   that the decision is structured, parses, and is a legal action. A "poker sense" score is reported, and
   `STRICT_POKER_SENSE=1` turns it into a pass/fail check.
2. **Custom strategy prompt.** An "always shove" strategy reaches the model.
3. **End-to-end.** The real app plays a short tournament with two Gemini Nano players and a bot. The test
   requires no fallback, no errors, and that chips are conserved.

The suite skips itself if Chrome or the model is missing. Set `REQUIRE_LOCAL_MODEL=1` to fail instead,
or `LOCAL_MODEL_DOWNLOAD=1` to download the model during the run. Other environment variables:
`CHROME_AI_PATH` (Chrome binary), `CHROME_AI_PROFILE` (profile directory, default `.chrome-ai-profile`),
`LOCAL_MODEL_HANDS` (hands in the end-to-end test, default 3), and `HEADED=1`.

`.github/workflows/ci.yml` runs the typecheck, unit tests and the app integration tests on each push and
pull request. When you start it manually with `local_model: true`, it also tries the LanguageModel suite
with Google Chrome.

## URL parameters

`?record=1` (recording layout, auto-start), `?autostart=1`, `?seed=N`, `?hands=N`, `?speed=MS`,
`?config=<base64 JSON>` (made by "Copy share link").

## Project layout

```
src/engine/   Pure TypeScript poker engine: cards, evaluator, hand state machine, pots, blinds, tournament, equity
src/agents/   Prompts, tools, parsing, bot, browser LanguageModel, OpenAI and Anthropic providers
src/runner/   Async tournament loop: timeouts, fallbacks, stats, events for the UI
src/config/   Config schema, URL/injected/localStorage loading
src/ui/       React + MUI: setup page, 16:9 table canvas, leaderboard, action log, results
scripts/      record.mjs (Playwright video recorder)
```

See `PLAN.md` for the implementation plan and status.
