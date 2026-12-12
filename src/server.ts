#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { probeIdempotency, probeOrdering, probeWebhookReplay, type ProbeResult } from "./probes.js";

const server = new McpServer({ name: "replay-mcp", version: "0.1.0" });

const headers = z.record(z.string()).optional().describe("Extra request headers, e.g. an auth token for a test account");
const stateUrl = z.string().describe("URL that returns JSON with the system's own state, e.g. a balance or order count");
const stateField = z.string().describe("Dot path to a NUMBER in that JSON that the request changes, e.g. balance");

function asResult(r: ProbeResult) {
  const lines = [`VERDICT: ${r.verdict}`, ...r.findings.map((f) => `- ${f.code}: ${f.detail}`)];
  if (!r.findings.length && r.verdict === "SAFE") lines.push("- No double effect found in the cases tried.");
  return {
    content: [{ type: "text" as const, text: lines.join("\n") + "\n\nEvidence:\n" + JSON.stringify(r.evidence, null, 2) }],
    structuredContent: { verdict: r.verdict, findings: r.findings, evidence: r.evidence },
    isError: false,
  };
}

const fail = (e: unknown) => ({ content: [{ type: "text" as const, text: `ERROR: ${(e as Error).message}` }], isError: true });

server.registerTool(
  "probe_idempotency",
  {
    description:
      "Test a payment or order endpoint for double effects. Sends the same request with the same Idempotency-Key several times in a row and then all at once, and measures what changed in the system's own state. Finds replay double-charges, race conditions and inconsistent replies. Loopback hosts only unless the server owner allows more.",
    inputSchema: {
      url: z.string().describe("The endpoint to call"),
      method: z.string().optional().describe("HTTP method, default POST"),
      headers,
      body: z.unknown().optional().describe("JSON body to send"),
      keyHeader: z.string().optional().describe("Name of the idempotency header, default Idempotency-Key"),
      repeats: z.number().int().min(2).max(25).optional().describe("How many times to send, default 5"),
      stateUrl,
      stateField,
    },
  },
  async (args) => {
    try { return asResult(await probeIdempotency(args)); } catch (e) { return fail(e); }
  },
);

server.registerTool(
  "probe_webhook_replay",
  {
    description:
      "Test a webhook receiver. Delivers the same signed event several times (providers retry) and checks the effect happens once. If a signing secret is given, also sends an event signed with the wrong secret and checks it is rejected.",
    inputSchema: {
      url: z.string().describe("The webhook endpoint"),
      event: z.record(z.unknown()).describe("The event JSON, including its id"),
      headers,
      times: z.number().int().min(2).max(25).optional().describe("How many deliveries, default 4"),
      stateUrl,
      stateField,
      signingSecret: z.string().optional().describe("TEST secret used to sign events (HMAC-SHA256 hex). Use a test value, never a live key"),
      signatureHeader: z.string().optional().describe("Signature header name, default X-Signature"),
    },
  },
  async (args) => {
    try { return asResult(await probeWebhookReplay(args)); } catch (e) { return fail(e); }
  },
);

server.registerTool(
  "probe_event_ordering",
  {
    description:
      "Test whether a webhook receiver ends in the same state when events arrive in reverse order. Needs a reset URL (POST) that clears the TEST system. Never point this at a live system.",
    inputSchema: {
      url: z.string().describe("The webhook endpoint"),
      events: z.array(z.record(z.unknown())).min(2).describe("Events in their natural order"),
      headers,
      resetUrl: z.string().describe("POST endpoint that resets the test system to empty"),
      stateUrl: z.string().describe("URL that returns the full state as JSON"),
      signingSecret: z.string().optional(),
      signatureHeader: z.string().optional(),
    },
  },
  async (args) => {
    try { return asResult(await probeOrdering(args)); } catch (e) { return fail(e); }
  },
);

await server.connect(new StdioServerTransport());
