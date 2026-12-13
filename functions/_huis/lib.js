// functions/_huis/lib.js
// Gedeelde helpers voor /api/huis/*. Bewust los van functions/_lib (admin).
// Env: HUIS_PASSWORD_HASH ("pbkdf2$100000$<saltHex>$<hashHex>"), binding HUIS_KV,
// optioneel HA_URL + HA_TOKEN.

const enc = new TextEncoder();
export const COOKIE = "huis_dev";
export const YEAR = 31536000;
export const ACTIVITY_REFRESH_MS = 10 * 60 * 1000; // KV-writes beperken

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });

export const err = (msg, status = 400, headers) => json({ error: msg }, status, headers);

export function ready(env) {
  return Boolean(env.HUIS_KV && env.HUIS_PASSWORD_HASH);
}

export const clientIp = (request) =>
  request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "onbekend";

// Schrijvende verzoeken moeten van dezelfde origin komen (naast SameSite=Strict).
export function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (origin) {
    try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
  }
  const site = request.headers.get("Sec-Fetch-Site");
  return !site || site === "same-origin";
}

// ---- hex / hash ----
export const toHex = (buf) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex) => {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
};
export const sha256Hex = async (text) => toHex(await crypto.subtle.digest("SHA-256", enc.encode(text)));

export function randomHex(bytes = 32) {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function timingSafeEqual(a, b) {
  const key = await crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const [x, y] = await Promise.all([
    crypto.subtle.sign("HMAC", key, enc.encode(a)),
    crypto.subtle.sign("HMAC", key, enc.encode(b)),
  ]);
  const ax = new Uint8Array(x), ay = new Uint8Array(y);
  let diff = ax.length ^ ay.length;
  for (let i = 0; i < ax.length; i++) diff |= ax[i] ^ ay[i];
  return diff === 0;
}

// stored: pbkdf2$<iterations>$<saltHex>$<hashHex>
export async function verifyPassword(password, stored) {
  const [scheme, iterStr, saltHex, hashHex] = String(stored).split("$");
  const iterations = Number(iterStr);
  if (scheme !== "pbkdf2" || !iterations || iterations > 100000 || !saltHex || !hashHex) return false;
  const material = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: fromHex(saltHex), iterations, hash: "SHA-256" }, material, 256);
  return timingSafeEqual(toHex(bits), hashHex);
}

// ---- cookies (pad /huis en /api/huis, 1 jaar) ----
export function readCookie(request, name = COOKIE) {
  for (const part of (request.headers.get("Cookie") || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}
export function setCookies(headers, value, maxAge) {
  for (const path of ["/huis", "/api/huis"]) {
    headers.append("Set-Cookie", `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=${path}; Max-Age=${maxAge}`);
  }
}

// ---- device-sessies: KV device:<sha256(token)> ----
// Alleen de hash van het token staat in KV; het token zelf alleen in de cookie.
export async function authenticate(context) {
  const { request, env } = context;
  if (!ready(env)) return { res: err("Server niet geconfigureerd.", 500) };
  const token = readCookie(request);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return { res: err("Niet ingelogd.", 401) };
  const id = await sha256Hex(token);
  const rec = await env.HUIS_KV.get(`device:${id}`, "json");
  if (!rec) return { res: err("Niet ingelogd.", 401) };
  const now = Date.now();
  if (now - (rec.lastActive || 0) > ACTIVITY_REFRESH_MS) {
    rec.lastActive = now;
    context.waitUntil?.(env.HUIS_KV.put(`device:${id}`, JSON.stringify(rec), { expirationTtl: YEAR }));
  }
  return { device: { ...rec, id } };
}

// Wrapper: methode-routing + auth + CSRF voor schrijvende methodes.
export function guarded(handlers) {
  return async (context) => {
    const fn = handlers[context.request.method];
    if (!fn) return err("Methode niet toegestaan.", 405, { Allow: Object.keys(handlers).join(", ") });
    if (context.request.method !== "GET" && !sameOrigin(context.request)) return err("Verzoek geweigerd.", 403);
    const auth = await authenticate(context);
    if (auth.res) return auth.res;
    try {
      return await fn({ ...context, device: auth.device });
    } catch (e) {
      return err("Serverfout.", 500);
    }
  };
}

export async function readJson(request, maxBytes = 200000) {
  const text = await request.text();
  if (text.length > maxBytes) throw new Error("te groot");
  return JSON.parse(text);
}
