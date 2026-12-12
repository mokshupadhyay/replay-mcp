// A small payments API for the agent demo. It has a real-looking bug: a retried request is charged again.
// In the video, an AI agent finds this with replay-mcp, fixes THIS file, and re-checks.
// To reset it for another take:  git checkout demo/agent-lab/pay-api.ts
import { createServer, type Server } from "node:http";
import { fileURLToPath } from "node:url";

export function startPayApi(port = 0): Promise<{ server: Server; url: string }> {
  let balance = 0;
  let counter = 0;

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString();
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };

    if (req.method === "GET" && req.url === "/state") return json(200, { balance });
    if (req.method === "POST" && req.url === "/reset") { balance = 0; counter = 0; return json(200, { ok: true }); }

    if (req.method === "POST" && req.url === "/payments") {
      const { amount } = JSON.parse(raw || "{}") as { amount?: number };
      if (typeof amount !== "number") return json(400, { error: "amount required" });
      // BUG: the Idempotency-Key header is ignored, so a retry charges the customer again.
      const id = `pay_${++counter}`;
      balance += amount;
      return json(200, { id, amount });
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
  const { url } = await startPayApi(Number(process.env.PORT ?? 4020));
  console.log(`pay api on ${url}  (POST /payments, GET /state, POST /reset)`);
}
