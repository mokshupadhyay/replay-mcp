# Agent demo (the main scene of the video)

Setup (once): `npm ci`. Then, in this repo folder, start the pay API in one terminal:

    npm run demo:lab

In a second terminal, in this repo folder, start Claude Code (the `.mcp.json` in the repo root attaches replay-mcp):

    claude

Check that replay-mcp shows as connected (`/mcp`). Then paste this prompt:

    The payments API on http://127.0.0.1:4020 may charge a customer twice when a request is retried.
    Use the replay-mcp tools to check POST /payments (body {"amount":100}; state at GET /state, field "balance").
    If the check fails, fix demo/agent-lab/pay-api.ts, restart the API, and run the check again until it passes.

What should happen: the agent calls `probe_idempotency`, gets `UNSAFE` (REPLAY_DOUBLE_EFFECT, balance moved by 500, expected 100), edits `pay-api.ts` to remember the key, restarts, and gets `SAFE`.

Reset for another take: `git checkout demo/agent-lab/pay-api.ts`.

Honest note: the agent's own words and steps vary from run to run. Record two takes; keep the clean one. If it does not restart the API itself, tell it to.
