// Live demo endpoint: starts the demo shop inside this request, runs the real probes
// against it over loopback, and returns the verdicts. Nothing is stored between requests.
import type { IncomingMessage, ServerResponse } from "node:http";
import { MODES, runScenario } from "../demo/scenario.js";
import type { Mode } from "../demo/shop.js";

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const mode = new URL(req.url ?? "/", "http://localhost").searchParams.get("mode") ?? "";
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  if (!MODES.includes(mode as Mode)) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: `mode must be one of ${MODES.join(", ")}` }));
    return;
  }
  try {
    const started = Date.now();
    const results = await runScenario(mode as Mode);
    res.end(JSON.stringify({ mode, ms: Date.now() - started, results }));
  } catch (e) {
    res.statusCode = 500;
    res.end(JSON.stringify({ error: (e as Error).message }));
  }
}
