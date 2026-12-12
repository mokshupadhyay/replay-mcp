// Replaying requests at someone else's payment API can cause real double charges,
// so by default this tool only talks to loopback hosts. Other hosts must be named
// explicitly by the person running the server (REPLAY_ALLOW_HOSTS=host1,host2).
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function assertAllowedUrl(raw: string, env: NodeJS.ProcessEnv = process.env): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Not a valid URL: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Only http and https URLs are allowed, got ${url.protocol}`);
  }
  const extra = (env.REPLAY_ALLOW_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const host = url.hostname.toLowerCase();
  if (!LOOPBACK.has(host) && !LOOPBACK.has(`[${host}]`) && !extra.includes(host)) {
    throw new Error(
      `Blocked: ${host} is not a loopback host. Replaying requests can double-charge a real system. ` +
        `The server owner can allow it with REPLAY_ALLOW_HOSTS=${host}`,
    );
  }
  return url;
}
