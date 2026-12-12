import { pick, readNumber, send, sign, type Reply } from "./http.js";

export type Verdict = "SAFE" | "UNSAFE" | "INCONCLUSIVE";

export interface Finding {
  code: string;
  detail: string;
}

export interface ProbeResult {
  verdict: Verdict;
  findings: Finding[];
  evidence: Record<string, unknown>;
}

const sameReply = (a: Reply, b: Reply) => a.status === b.status && JSON.stringify(a.body) === JSON.stringify(b.body);

export interface IdempotencyInput {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  keyHeader?: string;
  repeats?: number;
  stateUrl: string;
  stateField: string;
}

/**
 * Sends the same request with the same idempotency key several times, one after
 * another and then at the same moment, and measures what changed in the system's
 * own state. One real effect is expected; more means a customer would be charged twice.
 */
export async function probeIdempotency(input: IdempotencyInput): Promise<ProbeResult> {
  const keyHeader = input.keyHeader ?? "Idempotency-Key";
  const repeats = Math.max(2, Math.min(input.repeats ?? 5, 25));
  const findings: Finding[] = [];
  const mk = (key: string) => ({ ...(input.headers ?? {}), [keyHeader]: key });
  const call = (key: string) => send(input.url, { method: input.method ?? "POST", headers: mk(key), body: input.body });

  // 1. one request alone: this is the effect a single payment is supposed to have.
  const keyA = `probe-seq-${Date.now()}`;
  const before = await readNumber(input.stateUrl, input.stateField);
  const first = await call(keyA);
  const afterFirst = await readNumber(input.stateUrl, input.stateField);
  const singleEffect = afterFirst - before;

  if (first.status >= 400) {
    return {
      verdict: "INCONCLUSIVE",
      findings: [{ code: "FIRST_REQUEST_FAILED", detail: `First request returned ${first.status}: ${first.text.slice(0, 200)}` }],
      evidence: { first },
    };
  }
  if (singleEffect === 0) {
    return {
      verdict: "INCONCLUSIVE",
      findings: [{ code: "NO_VISIBLE_EFFECT", detail: `"${input.stateField}" did not change after one request, so replays cannot be measured. Pick a field the request changes.` }],
      evidence: { before, afterFirst },
    };
  }

  // 2. same key again, one after another.
  const replies: Reply[] = [first];
  for (let i = 1; i < repeats; i++) replies.push(await call(keyA));
  const afterSeq = await readNumber(input.stateUrl, input.stateField);
  const extraSeq = afterSeq - afterFirst;
  if (extraSeq !== 0) {
    findings.push({
      code: "REPLAY_DOUBLE_EFFECT",
      detail: `Same key sent ${repeats} times in a row: state moved by ${afterSeq - before}, expected ${singleEffect}. Extra effect: ${extraSeq}.`,
    });
  }
  if (!replies.slice(1).every((r) => sameReply(first, r))) {
    findings.push({
      code: "REPLAY_RESPONSE_DIFFERS",
      detail: "Replays with the same key did not return the same answer as the first request. A client that retries cannot tell whether its payment went through.",
    });
  }

  // 3. a new key, all requests at the same moment.
  const keyB = `probe-race-${Date.now()}`;
  const beforeRace = await readNumber(input.stateUrl, input.stateField);
  await Promise.all(Array.from({ length: repeats }, () => call(keyB)));
  const afterRace = await readNumber(input.stateUrl, input.stateField);
  const raceEffect = afterRace - beforeRace;
  if (raceEffect !== singleEffect) {
    findings.push({
      code: "RACE_DOUBLE_EFFECT",
      detail: `${repeats} identical requests at the same moment: state moved by ${raceEffect}, expected ${singleEffect}. The key is checked and saved in two separate steps.`,
    });
  }

  return {
    verdict: findings.length ? "UNSAFE" : "SAFE",
    findings,
    evidence: { before, singleEffect, afterSequential: afterSeq, raceEffect, repeats, firstReply: first.body },
  };
}

export interface WebhookInput {
  url: string;
  event: Record<string, unknown>;
  headers?: Record<string, string>;
  times?: number;
  stateUrl: string;
  stateField: string;
  signingSecret?: string;
  signatureHeader?: string;
}

function signedHeaders(input: WebhookInput, raw: string, secret?: string): Record<string, string> {
  const headers = { ...(input.headers ?? {}) };
  if (secret !== undefined) headers[input.signatureHeader ?? "X-Signature"] = sign(secret, raw);
  return headers;
}

/** Delivers the same webhook event again and again, as real providers do on retries. */
export async function probeWebhookReplay(input: WebhookInput): Promise<ProbeResult> {
  const times = Math.max(2, Math.min(input.times ?? 4, 25));
  const raw = JSON.stringify(input.event);
  const findings: Finding[] = [];
  const deliver = (headers: Record<string, string>) => send(input.url, { method: "POST", headers, body: raw });

  const before = await readNumber(input.stateUrl, input.stateField);
  const first = await deliver(signedHeaders(input, raw, input.signingSecret));
  const afterFirst = await readNumber(input.stateUrl, input.stateField);
  const singleEffect = afterFirst - before;
  if (first.status >= 400 || singleEffect === 0) {
    return {
      verdict: "INCONCLUSIVE",
      findings: [{ code: first.status >= 400 ? "FIRST_DELIVERY_FAILED" : "NO_VISIBLE_EFFECT", detail: `status ${first.status}; "${input.stateField}" moved by ${singleEffect} after one delivery.` }],
      evidence: { first },
    };
  }
  for (let i = 1; i < times; i++) await deliver(signedHeaders(input, raw, input.signingSecret));
  const afterAll = await readNumber(input.stateUrl, input.stateField);
  if (afterAll !== afterFirst) {
    findings.push({
      code: "DUPLICATE_EVENT_APPLIED",
      detail: `The same event delivered ${times} times moved state by ${afterAll - before}, expected ${singleEffect}. Event ids are not remembered.`,
    });
  }

  if (input.signingSecret !== undefined) {
    const forged = JSON.stringify({ ...input.event, id: `forged-${Date.now()}` });
    const b4 = await readNumber(input.stateUrl, input.stateField);
    const res = await send(input.url, { method: "POST", headers: signedHeaders(input, forged, "wrong-secret"), body: forged });
    const af = await readNumber(input.stateUrl, input.stateField);
    if (res.status < 300 || af !== b4) {
      findings.push({ code: "BAD_SIGNATURE_ACCEPTED", detail: `An event signed with the wrong secret returned ${res.status} and moved state by ${af - b4}.` });
    }
  }

  return {
    verdict: findings.length ? "UNSAFE" : "SAFE",
    findings,
    evidence: { before, singleEffect, afterAll, times },
  };
}

export interface SequenceInput {
  url: string;
  events: Record<string, unknown>[];
  headers?: Record<string, string>;
  resetUrl: string;
  stateUrl: string;
  signingSecret?: string;
  signatureHeader?: string;
}

/** Same events in the order sent and in reverse. A sound handler ends in the same state both ways. */
export async function probeOrdering(input: SequenceInput): Promise<ProbeResult> {
  if (input.events.length < 2) {
    return { verdict: "INCONCLUSIVE", findings: [{ code: "NEED_TWO_EVENTS", detail: "Give at least two events." }], evidence: {} };
  }
  const run = async (events: Record<string, unknown>[]) => {
    await send(input.resetUrl, { method: "POST" });
    for (const e of events) {
      const raw = JSON.stringify(e);
      await send(input.url, { method: "POST", headers: signedHeaders({ ...input, event: e, stateUrl: "", stateField: "" } as WebhookInput, raw, input.signingSecret), body: raw });
    }
    return (await send(input.stateUrl, { method: "GET" })).body;
  };
  const forward = await run(input.events);
  const reversed = await run([...input.events].reverse());
  const same = JSON.stringify(forward) === JSON.stringify(reversed);
  return {
    verdict: same ? "SAFE" : "UNSAFE",
    findings: same ? [] : [{ code: "ORDER_DEPENDENT", detail: "The final state differs when the same events arrive in reverse order. Providers do not promise delivery order." }],
    evidence: { forward, reversed },
  };
}

export { pick };
