# Agent Hold'em — notes for Claude

- **Start every session by reading `PLAN.md`**: it holds the phase table, checklists and a session log.
  Continue from the first phase that is not DONE, and update the status and the session log as you go.
- Commands: `npm test` (vitest), `npx tsc -p .` (typecheck), `npm run build`, `node scripts/record.mjs --help`.
- Engine (`src/engine`) is pure and deterministic; keep it free of React/browser APIs and covered by tests.
- Agents never see hidden information: build what they get via `buildPlayerView` / `InfoTools` only.
- Never log or persist API keys; configs injected by the recorder are not saved to localStorage.
- Local Playwright is pinned to 1.63.0 to match the preinstalled browsers in the cloud sandbox.
