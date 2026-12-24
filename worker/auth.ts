import type { Env } from "./index.ts";

const WINDOW_IP = 15 * 60_000, MAX_IP = 5;
// Bounds guessing from many addresses. Existing sessions keep working while it is reached.
const WINDOW_ALL = 60 * 60_000, MAX_ALL = 50;
const LIFETIME = 180 * 86_400_000;

const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (text: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const all = async (env: Env, sql: string, ...args: unknown[]) => (await env.DB.prepare(sql).bind(...args).all<any>()).results;
const run = (env: Env, sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).run();

export const cookie = (value: string, age: number) => `session=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
const sessionId = (request: Request) => request.headers.get("cookie")?.match(/(?:^|;\s*)session=([0-9a-f]{64})/)?.[1];

// One home connection owns a whole IPv6 /64, so count it as one address.
function network(ip: string) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":");
}

export async function login(env: Env, address: string, token: unknown): Promise<{ status: number; cookie?: string }> {
  const ip = network(address);
  const now = Date.now();
  await run(env, "DELETE FROM login_attempts WHERE at < ?", now - WINDOW_ALL);
  const counts = async () => (await all(env, "SELECT COUNT(*) AS everyone, COALESCE(SUM(ip = ? AND at >= ?), 0) AS here FROM login_attempts", ip, now - WINDOW_IP))[0];
  // Read first: once locked, hammering must not use up the daily database writes.
  const before = await counts();
  // Strangers can fill the shared cap, so it does not apply to a network that has logged in before.
  const known = (await all(env, "SELECT 1 FROM known_networks WHERE network = ?", ip)).length > 0;
  const locked = (here: number, everyone: number) => here > MAX_IP || (!known && everyone > MAX_ALL);
  if (locked(before.here + 1, before.everyone + 1)) return { status: 429 };
  // Count before checking the token, so parallel guesses cannot slip past the limit.
  await run(env, "INSERT INTO login_attempts (ip, at) VALUES (?, ?)", ip, now);
  const count = await counts();
  if (locked(count.here, count.everyone)) return { status: 429 };
  // Comparing digests keeps the time independent of how much of the token matches.
  if (!env.APP_TOKEN || typeof token !== "string" || (await sha256(token)) !== (await sha256(env.APP_TOKEN))) return { status: 401 };

  const id = hex(crypto.getRandomValues(new Uint8Array(32)));
  await run(env, "DELETE FROM login_attempts WHERE ip = ?", ip);
  await run(env, "INSERT OR REPLACE INTO known_networks (network, seen_at) VALUES (?, ?)", ip, now);
  await run(env, "DELETE FROM sessions WHERE expires_at < ?", now);
  await run(env, "INSERT INTO sessions (id_hash, token_hash, expires_at) VALUES (?, ?, ?)", await sha256(id), await sha256(env.APP_TOKEN), now + LIFETIME);
  return { status: 200, cookie: cookie(id, LIFETIME / 1000) };
}

// A session stops working when it expires or APP_TOKEN changes.
export async function loggedIn(env: Env, request: Request) {
  const id = sessionId(request);
  if (!id || !env.APP_TOKEN) return false;
  return (await all(env, "SELECT 1 FROM sessions WHERE id_hash = ? AND token_hash = ? AND expires_at > ?", await sha256(id), await sha256(env.APP_TOKEN), Date.now())).length === 1;
}

export async function logout(env: Env, request: Request) {
  const id = sessionId(request);
  if (id) await run(env, "DELETE FROM sessions WHERE id_hash = ?", await sha256(id));
  return cookie("", 0);
}
