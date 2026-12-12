// One place that runs all three probes against one demo shop mode.
// Used by the terminal demo (run-demo.ts) and by the live endpoint (api/run.ts).
import { startShop, WEBHOOK_SECRET, type Mode } from "./shop.js";
import { probeIdempotency, probeOrdering, probeWebhookReplay, type ProbeResult } from "../src/probes.js";

export const MODES: Mode[] = ["buggy", "racy", "fixed"];

export interface ScenarioResult {
  title: string;
  result: ProbeResult;
}

export async function runScenario(mode: Mode): Promise<ScenarioResult[]> {
  const { server, url } = await startShop(mode);
  try {
    const state = { stateUrl: `${url}/state`, stateField: "balance" };
    return [
      { title: "payment replay + race", result: await probeIdempotency({ url: `${url}/payments`, body: { amount: 100 }, ...state }) },
      {
        title: "webhook replay",
        result: await probeWebhookReplay({
          url: `${url}/webhook`, ...state, signingSecret: WEBHOOK_SECRET,
          event: { id: "evt_1", type: "payment.succeeded", paymentId: "pay_x", amount: 50 },
        }),
      },
      {
        title: "event order",
        result: await probeOrdering({
          url: `${url}/webhook`, resetUrl: `${url}/reset`, stateUrl: `${url}/state`,
          signingSecret: mode === "buggy" ? undefined : WEBHOOK_SECRET,
          events: [
            { id: "e1", type: "payment.succeeded", paymentId: "pay_9", amount: 30 },
            { id: "e2", type: "payment.refunded", paymentId: "pay_9", amount: 30 },
          ],
        }),
      },
    ];
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
