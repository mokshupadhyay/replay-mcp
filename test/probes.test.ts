import { test } from "node:test";
import assert from "node:assert/strict";
import { startShop, WEBHOOK_SECRET, type Mode } from "../demo/shop.js";
import { probeIdempotency, probeOrdering, probeWebhookReplay } from "../src/probes.js";
import { assertAllowedUrl } from "../src/guard.js";

const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code).sort();

async function withShop<T>(mode: Mode, fn: (url: string) => Promise<T>): Promise<T> {
  const { server, url } = await startShop(mode);
  try { return await fn(url); } finally { server.closeAllConnections(); server.close(); }
}

const pay = (url: string) => ({
  url: `${url}/payments`, body: { amount: 100 }, stateUrl: `${url}/state`, stateField: "balance",
});
const hook = (url: string) => ({
  url: `${url}/webhook`, stateUrl: `${url}/state`, stateField: "balance",
  event: { id: "evt_1", type: "payment.succeeded", paymentId: "pay_x", amount: 50 },
  signingSecret: WEBHOOK_SECRET,
});

test("buggy shop: replay and race both double-charge", () =>
  withShop("buggy", async (url) => {
    const r = await probeIdempotency(pay(url));
    assert.equal(r.verdict, "UNSAFE");
    assert.deepEqual(codes(r), ["RACE_DOUBLE_EFFECT", "REPLAY_DOUBLE_EFFECT", "REPLAY_RESPONSE_DIFFERS"]);
  }));

test("racy shop: sequential replays are safe, the race is not", () =>
  withShop("racy", async (url) => {
    const r = await probeIdempotency(pay(url));
    assert.equal(r.verdict, "UNSAFE");
    assert.deepEqual(codes(r), ["RACE_DOUBLE_EFFECT"]);
  }));

test("fixed shop: idempotency probe is SAFE", () =>
  withShop("fixed", async (url) => {
    const r = await probeIdempotency(pay(url));
    assert.equal(r.verdict, "SAFE", JSON.stringify(r));
  }));

test("buggy shop: duplicate webhook applied and bad signature accepted", () =>
  withShop("buggy", async (url) => {
    const r = await probeWebhookReplay(hook(url));
    assert.deepEqual(codes(r), ["BAD_SIGNATURE_ACCEPTED", "DUPLICATE_EVENT_APPLIED"]);
  }));

test("fixed shop: webhook replay is SAFE", () =>
  withShop("fixed", async (url) => {
    const r = await probeWebhookReplay(hook(url));
    assert.equal(r.verdict, "SAFE", JSON.stringify(r));
  }));

const seq = (url: string) => ({
  url: `${url}/webhook`, resetUrl: `${url}/reset`, stateUrl: `${url}/state`, signingSecret: WEBHOOK_SECRET,
  events: [
    { id: "e1", type: "payment.succeeded", paymentId: "pay_9", amount: 30 },
    { id: "e2", type: "payment.refunded", paymentId: "pay_9", amount: 30 },
  ],
});

test("buggy shop: end state depends on event order", () =>
  withShop("buggy", async (url) => {
    const r = await probeOrdering({ ...seq(url), signingSecret: undefined });
    assert.deepEqual(codes(r), ["ORDER_DEPENDENT"]);
  }));

test("fixed shop: same end state in either order", () =>
  withShop("fixed", async (url) => {
    const r = await probeOrdering(seq(url));
    assert.equal(r.verdict, "SAFE", JSON.stringify(r.evidence));
  }));

test("probe says INCONCLUSIVE when the request changes nothing", () =>
  withShop("fixed", async (url) => {
    const r = await probeIdempotency({ ...pay(url), url: `${url}/state`, method: "GET", body: undefined });
    assert.equal(r.verdict, "INCONCLUSIVE");
  }));

test("guard: loopback allowed, other hosts blocked unless named", () => {
  assert.doesNotThrow(() => assertAllowedUrl("http://localhost:3000/x", {}));
  assert.doesNotThrow(() => assertAllowedUrl("http://127.0.0.1/x", {}));
  assert.throws(() => assertAllowedUrl("https://api.stripe.com/v1/charges", {}), /Blocked/);
  assert.doesNotThrow(() => assertAllowedUrl("https://staging.example.com/x", { REPLAY_ALLOW_HOSTS: "staging.example.com" }));
  assert.throws(() => assertAllowedUrl("file:///etc/passwd", {}), /http and https/);
});
