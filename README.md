# Agent Hold'em

No-Limit Texas Hold'em tournaments where the players are **AI agents**. Use it to
benchmark models against each other, or to pit your own strategy prompt and API key
against your friends'.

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

![table](docs/table.png)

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

The on-device model needs desktop Chrome with built-in AI (Prompt API) and enough disk and memory
for Gemini Nano. The setup page shows whether it's available. If it isn't, and
"Replace agents that can't start" is on, those players are played by the built-in bot and marked "fallback".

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

The run uploads an artifact with `tournament.mp4`, `tournament.webm`, `results.json`, `summary.md`
and `final.png`. The results table also appears in the run summary.

> **About the local model in CI:** GitHub-hosted runners have no GPU and limited disk, and Playwright's
> Chromium does not ship the on-device model. With the default `chromium` browser, `local` players fall back
> to the built-in bot. The `chrome` option installs Google Chrome, frees disk space and runs it headed under
> Xvfb so that Chrome *can* try to download Gemini Nano. This is best-effort and may still fall back.
> For a real on-device benchmark, run the recorder on your own machine (below).

### Recording locally

```bash
npm run build
node scripts/record.mjs --players @players.json --hands 50 --seed 42 --speed 500 --out recordings
# Use your installed Chrome (needed for the built-in LanguageModel), with a visible window:
HEADED=1 node scripts/record.mjs --channel chrome --players @players.json
```

Run `node scripts/record.mjs --help` or read the header of `scripts/record.mjs` for all options.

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
