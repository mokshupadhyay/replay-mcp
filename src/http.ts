import { createHmac } from "node:crypto";
import { assertAllowedUrl } from "./guard.js";

export interface Reply {
  status: number;
  body: unknown;
  text: string;
}

export async function send(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: unknown } = {},
): Promise<Reply> {
  assertAllowedUrl(url);
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  let body: string | undefined;
  if (init.body !== undefined) {
    body = typeof init.body === "string" ? init.body : JSON.stringify(init.body);
    if (!Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
      headers["content-type"] = "application/json";
    }
  }
  const res = await fetch(url, {
    method: init.method ?? "POST",
    headers,
    body,
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* keep raw text */
  }
  return { status: res.status, body: parsed, text };
}

export function pick(value: unknown, path: string): unknown {
  let cur: unknown = value;
  for (const part of path.split(".").filter(Boolean)) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export async function readNumber(stateUrl: string, field: string): Promise<number> {
  const r = await send(stateUrl, { method: "GET" });
  const v = pick(r.body, field);
  if (typeof v !== "number") {
    throw new Error(`State field "${field}" at ${stateUrl} is not a number (got ${JSON.stringify(v)})`);
  }
  return v;
}

export function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}
