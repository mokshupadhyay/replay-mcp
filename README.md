# replay-mcp

[![CI](https://github.com/mokshupadhyay/replay-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/mokshupadhyay/replay-mcp/actions/workflows/ci.yml)

**If a payment request is sent twice, the customer must be charged once. replay-mcp lets an AI coding agent (Claude Code, Cursor) check that on a test system, and returns evidence instead of a guess.** It is an MCP server with three tools: payment retries, webhook redelivery, and event order.

- Live demo (no sign-in, runs the real probes): https://replay-mcp.vercel.app
- Demo video: (link added after upload)
- Built for lablab.build Agent Stack 48, track Tools and Toolkits for AI Agents. Team Crebit pay.

Retries are normal: a phone loses signal and the app resends, or a provider redelivers a webhook. If the endpoint is not built for that, the customer is charged twice.

**Why an MCP tool and not a curl loop?** A curl loop only shows replies. These tools also read the system's own number (a balance, an order count) before and after, send the repeats both in a row and all at once, and return a verdict with the numbers, so an agent can act on it: find the bug, fix the code, run the check again. See `demo/agent-lab/PROMPT.md` for that loop.

## 2-minute judge tour

1. Open https://replay-mcp.vercel.app and click **Buggy shop**. Three probes run live: 5 identical payments move the balance by 500 instead of 100, a webhook is applied 4 times, and a forged signature is accepted.
2. Click **Racy shop**. Sequential retries are safe, but 5 simultaneous requests all go through. Only the race check fails.
3. Click **Fixed shop**. All three pass.
4. Where the work is: `src/probes.ts` (the three probes), `src/server.ts` (the MCP tools), `src/guard.ts` (the safety rule), `demo/shop.ts` (the demo shop with planted bugs).
5. Want to see an agent use it? `npm run demo:lab` starts a payments API with a real replay bug; `demo/agent-lab/PROMPT.md` has the prompt. The agent finds it, fixes the file and re-checks. (Agent wording varies between runs.)
6. Run `npm test`: 13 tests, including a real MCP round trip over stdio.

![Buggy shop, live run](docs/screenshots/live-buggy.png)
*The buggy shop fails all three probes. Same page, live run.*

![Fixed shop, live run](docs/screenshots/live-fixed.png)
*The fixed shop passes all three.*

## Tools

| Tool | What it does | Findings it can report |
|---|---|---|
| `probe_idempotency` | Sends the same request with the same `Idempotency-Key` N times in a row, then N at once, and measures the change in a number you point it at (a balance, an order count) | `REPLAY_DOUBLE_EFFECT`, `RACE_DOUBLE_EFFECT`, `REPLAY_RESPONSE_DIFFERS` |
| `probe_webhook_replay` | Delivers the same signed event N times; optionally also one signed with the wrong secret | `DUPLICATE_EVENT_APPLIED`, `BAD_SIGNATURE_ACCEPTED` |
| `probe_event_ordering` | Sends events in order, then in reverse, from a clean state, and compares the final state | `ORDER_DEPENDENT` |

Each returns `SAFE`, `UNSAFE` or `INCONCLUSIVE` (for example when the request changes nothing you can measure), the findings, and the numbers behind them.

## Safety

- **Loopback only by default.** Replaying requests at a real payment API can charge real people. The tools refuse any host except `localhost` / `127.0.0.1` / `::1`. The owner of the server can allow a staging host with `REPLAY_ALLOW_HOSTS=staging.example.com`. The agent cannot change this.
- It never needs a live key. Use test secrets and a test account.
- `probe_event_ordering` calls a reset URL you give it. Point it only at a test system.
- A `SAFE` verdict means no double effect was found in the cases tried. It is not a proof.

## Run it

```bash
npm ci
npm test          # 13 tests: every probe against buggy and fixed targets, plus the MCP stdio round trip
npm run demo      # runs all probes against 3 demo shops (buggy, racy, fixed) and prints verdicts
```

Add to an MCP client (Claude Code example):

```bash
claude mcp add replay-mcp -- npx tsx /path/to/replay-mcp/src/server.ts   # or open this folder in Claude Code: .mcp.json already attaches it
```

Then ask: "Start the demo shop with `npm run demo:shop buggy`, then check its /payments endpoint for double charges. State is at /state, field `balance`."

## The demo shop

`demo/shop.ts` is a small payment API with deliberate bugs:

| Mode | Payments | Webhooks |
|---|---|---|
| `buggy` | ignores the key, charges every time | no signature check, no dedupe, order matters |
| `racy` | remembers the key, but saves it after a gap, so simultaneous requests all pass | correct |
| `fixed` | check and save in one step | signature, dedupe, holds a refund that arrives before its payment |

Result of `npm run demo` (real output): `buggy` fails all three probes (5 requests moved the balance by 500 instead of 100); `racy` fails only the simultaneous-request check; `fixed` passes all.

## Limits (honest)

- Measures one number you name. It does not read a database or a ledger directly.
- A handler that dedupes only for a short time window is not detected (replays are sent seconds apart).
- Ordering is tested with two orders (forward, reverse), not every permutation.
- Tested against the bundled demo shop and a small lab API, both written by the author with planted bugs, and over MCP stdio. Not yet run against a real framework app or someone else's code, so the tool has not yet found a bug nobody planted.

## What's next (plan, not done)

- A CI command that exits non-zero when a probe finds a problem, so teams without an agent can use it.
- A one-line fix hint on each finding.
- A Claude Code skill.
- Runs against a real framework app and someone else's code.

## Layout

- `src/guard.ts` host allowlist · `src/http.ts` requests and signing · `src/probes.ts` the three probes · `src/server.ts` MCP server
- `demo/` shop, runner and the agent lab · `test/` tests

## How it works

```
AI agent (Claude Code, Cursor)  --MCP stdio-->  replay-mcp server
                                                   |  guard.ts: loopback hosts only
                                                   v
              probes.ts: read state -> send request(s) -> read state again
                                                   |
                                                   v
                       target on localhost (your test system, or demo/shop.ts)
```

A probe reads a number you name (a balance, an order count) before and after, sends the replay, and compares the change with the effect of one single request. More than one request's worth of change is a finding.

## What is new

Everything in this repository was written during Agent Stack 48 (from 12 Dec 2026; see the commit history). No code was taken from an earlier project. Third-party code is the MCP SDK and zod; the demo shop is original and exists only to be tested.

## Security and privacy

- Stores nothing. No database, no logs of request bodies, no accounts, no analytics.
- Sends requests only to the URLs the agent gives it, and only to loopback hosts unless the server owner sets `REPLAY_ALLOW_HOSTS`. The agent cannot change that. See `src/guard.ts` and its test.
- Needs no API keys. Use test secrets only. The webhook signing secret in the demo is a fixed demo value.
- The live page's endpoint runs the demo shop inside one request and returns the result. It accepts only the three fixed mode names.
- Reviewed by running its own tests and reading the guard; no outside security review was done.

## AI use

Written with AI assistance (Claude Code). The author chose the idea and the scope, ran every test, and checked the results before publishing. The demo output on the page and in the screenshots comes from running the code, not from a model.

## Licence

MIT. See `LICENSE`.
