import { test } from "node:test";
import assert from "node:assert/strict";
import { runScenario } from "../demo/scenario.js";
import handler from "../api/run.js";
import { createServer } from "node:http";

const verdicts = async (m: "buggy" | "racy" | "fixed") => (await runScenario(m)).map((r) => r.result.verdict);

test("scenario: buggy fails all three, racy fails only the race, fixed passes", async () => {
  assert.deepEqual(await verdicts("buggy"), ["UNSAFE", "UNSAFE", "UNSAFE"]);
  assert.deepEqual(await verdicts("racy"), ["UNSAFE", "SAFE", "SAFE"]);
  assert.deepEqual(await verdicts("fixed"), ["SAFE", "SAFE", "SAFE"]);
});

test("live endpoint returns verdicts and rejects unknown modes", async () => {
  const srv = createServer(handler);
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const port = (srv.address() as { port: number }).port;
  try {
    const ok = await (await fetch(`http://127.0.0.1:${port}/api/run?mode=buggy`)).json() as { results: { result: { verdict: string } }[] };
    assert.equal(ok.results[0].result.verdict, "UNSAFE");
    const bad = await fetch(`http://127.0.0.1:${port}/api/run?mode=../etc/passwd`);
    assert.equal(bad.status, 400);
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
});
