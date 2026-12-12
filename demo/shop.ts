// A tiny payment API with deliberate bugs, so the probes have something to find.
// modes: buggy (no protection), racy (checks the key, but too late), fixed (correct).
import { createServer, type Server } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";

export type Mode = "buggy" | "racy" | "fixed";
export const WEBHOOK_SECRET = "whsec_demo_only";

interface Payment { status: string; amount: number }

export function startShop(mode: Mode, port = 0): Promise<{ server: Server; url: string }> {
  let balance = 0;
  let counter = 0;
  let payments: Record<string, Payment> = {};
  let keys = new Map<string, unknown>();
  let seen = new Set<string>();
  let pendingRefunds = new Map<string, number>();

  const reset = () => { balance = 0; counter = 0; payments = {}; keys = new Map(); seen = new Set(); pendingRefunds = new Map(); };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString();
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const url = req.url ?? "/";

    if (req.method === "GET" && url === "/state") return json(200, { balance, payments });
    if (req.method === "POST" && url === "/reset") { reset(); return json(200, { ok: true }); }

    if (req.method === "POST" && url === "/payments") {
      const { amount } = JSON.parse(raw || "{}") as { amount?: number };
      if (typeof amount !== "number") return json(400, { error: "amount required" });
      const key = req.headers["idempotency-key"] as string | undefined;
      const create = () => {
        const id = `pay_${++counter}`;
        payments[id] = { status: "succeeded", amount };
        balance += amount;
        return { id, amount };
      };
      if (mode === "buggy") return json(200, create());
      if (!key) return json(400, { error: "Idempotency-Key required" });
      if (mode === "racy") {
        if (keys.has(key)) return json(200, keys.get(key));
        await sleep(25); // the key is saved only after this gap: two requests can both pass the check
        const out = create();
        keys.set(key, out);
        return json(200, out);
      }
      if (keys.has(key)) return json(200, keys.get(key));
      const out = create(); // check and save happen in one step
      keys.set(key, out);
      return json(200, out);
    }

    if (req.method === "POST" && url === "/webhook") {
      if (mode === "fixed" || mode === "racy") {
        const sig = String(req.headers["x-signature"] ?? "");
        const want = createHmac("sha256", WEBHOOK_SECRET).update(raw).digest("hex");
        const ok = sig.length === want.length && timingSafeEqual(Buffer.from(sig), Buffer.from(want));
        if (!ok) return json(401, { error: "bad signature" });
      }
      const ev = JSON.parse(raw) as { id: string; type: string; paymentId: string; amount: number };
      if (mode !== "buggy") {
        if (seen.has(ev.id)) return json(200, { duplicate: true });
        seen.add(ev.id);
      }
      if (ev.type === "payment.succeeded") {
        balance += ev.amount;
        payments[ev.paymentId] = { status: "succeeded", amount: ev.amount };
        if (mode !== "buggy" && pendingRefunds.has(ev.paymentId)) {
          balance -= pendingRefunds.get(ev.paymentId)!;
          payments[ev.paymentId].status = "refunded";
          pendingRefunds.delete(ev.paymentId);
        }
      } else if (ev.type === "payment.refunded") {
        if (mode !== "buggy" && !payments[ev.paymentId]) {
          pendingRefunds.set(ev.paymentId, ev.amount); // refund arrived first: hold it
        } else {
          balance -= ev.amount;
          payments[ev.paymentId] = { status: "refunded", amount: ev.amount };
        }
      }
      return json(200, { ok: true });
    }
    json(404, { error: "not found" });
  });

  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () => {
      const addr = server.address();
      const p = typeof addr === "object" && addr ? addr.port : port;
      resolve({ server, url: `http://127.0.0.1:${p}` });
    }),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = (process.argv[2] ?? "buggy") as Mode;
  const { url } = await startShop(mode, Number(process.env.PORT ?? 4010));
  console.log(`demo shop (${mode}) on ${url}`);
}
