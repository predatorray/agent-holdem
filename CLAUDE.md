# Agent Hold'em — notes for Claude

- **Start every session by reading `PLAN.md`**: it holds the phase table, checklists and a session log.
  Continue from the first phase that is not DONE, and update the status and the session log as you go.
- Commands: `npm test` (vitest), `npx tsc -p .` (typecheck), `npm run build`, `node scripts/record.mjs --help`,
  `npm run test:integration:app`, `npm run setup:local-model` + `npm run test:local-model` (real Gemini Nano).
- Built-in AI under Playwright: always launch Chrome via `scripts/chrome-ai.mjs` (default Playwright flags break it).
  In the cloud sandbox, install Chrome from dl.google.com (`apt-get install ./chrome.deb`) and set
  `CHROME_AI_PROFILE` to a persistent dir; the model download is ~4 GB / ~4 min.
- Engine (`src/engine`) is pure and deterministic; keep it free of React/browser APIs and covered by tests.
- Agents never see hidden information: build what they get via `buildPlayerView` / `InfoTools` only.
- Never log or persist API keys; configs injected by the recorder are not saved to localStorage.
- Local Playwright is pinned to 1.63.0 to match the preinstalled browsers in the cloud sandbox.
