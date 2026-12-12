// Runs the three probes against each demo shop and prints the verdicts (the video shows this).
import { startShop, WEBHOOK_SECRET, type Mode } from "./shop.js";
import { probeIdempotency, probeOrdering, probeWebhookReplay, type ProbeResult } from "../src/probes.js";

const show = (title: string, r: ProbeResult) => {
  console.log(`  ${title}: ${r.verdict}`);
  for (const f of r.findings) console.log(`     - ${f.code}: ${f.detail}`);
};

for (const mode of ["buggy", "racy", "fixed"] as Mode[]) {
  const { server, url } = await startShop(mode);
  console.log(`\n=== demo shop: ${mode} ===`);
  const state = { stateUrl: `${url}/state`, stateField: "balance" };
  show("payment replay + race", await probeIdempotency({ url: `${url}/payments`, body: { amount: 100 }, ...state }));
  show("webhook replay", await probeWebhookReplay({
    url: `${url}/webhook`, ...state, signingSecret: WEBHOOK_SECRET,
    event: { id: "evt_1", type: "payment.succeeded", paymentId: "pay_x", amount: 50 },
  }));
  show("event order", await probeOrdering({
    url: `${url}/webhook`, resetUrl: `${url}/reset`, stateUrl: `${url}/state`,
    signingSecret: mode === "buggy" ? undefined : WEBHOOK_SECRET,
    events: [
      { id: "e1", type: "payment.succeeded", paymentId: "pay_9", amount: 30 },
      { id: "e2", type: "payment.refunded", paymentId: "pay_9", amount: 30 },
    ],
  }));
  server.closeAllConnections();
  server.close();
}
