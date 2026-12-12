import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startShop } from "../demo/shop.js";

test("MCP server over stdio: lists 3 tools and catches the buggy shop", async () => {
  const { server, url } = await startShop("buggy");
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StdioClientTransport({ command: "npx", args: ["tsx", "src/server.ts"] }));
  try {
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(tools, ["probe_event_ordering", "probe_idempotency", "probe_webhook_replay"]);

    const ok = (await client.callTool({
      name: "probe_idempotency",
      arguments: { url: `${url}/payments`, body: { amount: 100 }, stateUrl: `${url}/state`, stateField: "balance" },
    })) as { structuredContent?: { verdict: string }; isError?: boolean };
    assert.equal(ok.isError, false);
    assert.equal(ok.structuredContent?.verdict, "UNSAFE");

    const blocked = (await client.callTool({
      name: "probe_idempotency",
      arguments: { url: "https://api.stripe.com/v1/charges", stateUrl: "https://api.stripe.com/x", stateField: "a" },
    })) as { isError?: boolean; content: { text: string }[] };
    assert.equal(blocked.isError, true);
    assert.match(blocked.content[0].text, /Blocked/);
  } finally {
    await client.close();
    server.closeAllConnections();
    server.close();
  }
});
