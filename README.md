# replay-mcp

An MCP server that lets an AI agent test whether a payment or webhook endpoint **double-applies a replayed request**.

Retries are normal: a phone loses signal and the app resends, or a provider redelivers a webhook. If the endpoint is not built for that, the customer is charged twice. This tool lets an agent (Claude Code, Cursor, etc.) check that on a **test** system, and gives it evidence, not a guess.

Built for lablab.build Agent Stack 48 (Dec 2026). Everything here was written during the event.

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
npm test          # 10 tests: every probe against buggy and fixed targets, plus the MCP stdio round trip
npm run demo      # runs all probes against 3 demo shops (buggy, racy, fixed) and prints verdicts
```

Add to an MCP client (Claude Code example):

```bash
claude mcp add replay -- npx tsx /path/to/replay-mcp/src/server.ts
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
- Tested against the bundled demo shop and over MCP stdio. Not yet run against a real framework app.

## Layout

- `src/guard.ts` host allowlist · `src/http.ts` requests and signing · `src/probes.ts` the three probes · `src/server.ts` MCP server
- `demo/` shop and runner · `test/` tests
