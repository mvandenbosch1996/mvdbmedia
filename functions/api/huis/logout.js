// POST /api/huis/logout — trekt dit apparaat in en wist de cookies.
import { sameOrigin, err, readCookie, sha256Hex, setCookies } from "../../_huis/lib.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return err("Verzoek geweigerd.", 403);
  const token = readCookie(request);
  if (token && /^[a-f0-9]{64}$/.test(token) && env.HUIS_KV) await env.HUIS_KV.delete(`device:${await sha256Hex(token)}`);
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  setCookies(headers, "", 0);
  return new Response('{"ok":true}', { status: 200, headers });
}
