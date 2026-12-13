// POST /api/huis/login — {wachtwoord, naam?}. Rate limit via HUIS_KV: 5 pogingen / 15 min / IP.
import { json, err, ready, sameOrigin, clientIp, verifyPassword, sha256Hex, randomHex, setCookies, YEAR } from "../../_huis/lib.js";

const MAX = 5, WINDOW = 900;

export async function onRequestPost({ request, env }) {
  if (!ready(env)) return err("Server niet geconfigureerd.", 500);
  if (!sameOrigin(request)) return err("Verzoek geweigerd.", 403);
  if (Number(request.headers.get("Content-Length") || 0) > 4096) return err("Ongeldig verzoek.", 413);

  const ip = clientIp(request);
  const rlKey = `rl:${await sha256Hex(ip)}`;
  const rl = (await env.HUIS_KV.get(rlKey, "json")) || { n: 0, until: 0 };
  if (rl.n >= MAX) {
    const retry = Math.max(1, Math.ceil((rl.until - Date.now()) / 1000));
    return err("Te veel mislukte pogingen. Probeer het later opnieuw.", 429, { "Retry-After": String(retry) });
  }

  let body;
  try { body = await request.json(); } catch { return err("Ongeldig verzoek.", 400); }
  const pw = String(body?.wachtwoord ?? "");
  const naam = String(body?.naam ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 40);

  const ok = pw.length > 0 && pw.length <= 256 && (await verifyPassword(pw, env.HUIS_PASSWORD_HASH));
  if (!ok) {
    // venster start bij de eerste mislukte poging
    const until = rl.n ? rl.until : Date.now() + WINDOW * 1000;
    await env.HUIS_KV.put(rlKey, JSON.stringify({ n: rl.n + 1, until }), { expirationTtl: Math.max(60, Math.ceil((until - Date.now()) / 1000)) });
    return err("Onjuist wachtwoord.", 401);
  }

  await env.HUIS_KV.delete(rlKey);
  const token = randomHex(32);
  const now = Date.now();
  const ua = (request.headers.get("User-Agent") || "").slice(0, 200);
  await env.HUIS_KV.put(
    `device:${await sha256Hex(token)}`,
    JSON.stringify({ name: naam || "Onbekend apparaat", userAgent: ua, createdAt: now, lastActive: now }),
    { expirationTtl: YEAR }
  );
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  setCookies(headers, token, YEAR);
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}
