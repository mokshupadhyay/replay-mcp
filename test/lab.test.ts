import { test } from "node:test";
import assert from "node:assert/strict";
import { startPayApi } from "../demo/agent-lab/pay-api.js";
import { probeIdempotency } from "../src/probes.js";

// The agent demo only works if the lab API starts out broken. This test fails if someone leaves it fixed.
test("agent lab pay API starts with the replay bug", async () => {
  const { server, url } = await startPayApi();
  try {
    const r = await probeIdempotency({ url: `${url}/payments`, body: { amount: 100 }, stateUrl: `${url}/state`, stateField: "balance" });
    assert.equal(r.verdict, "UNSAFE");
    assert.ok(r.findings.some((f) => f.code === "REPLAY_DOUBLE_EFFECT"));
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
