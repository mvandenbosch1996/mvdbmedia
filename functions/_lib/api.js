// functions/_lib/api.js
// Gedeelde HTTP-helpers voor de admin-API's (dagopvang, vaste lasten, to-do, agenda):
// sessiecontrole (401), cross-site-controle en begrensde invoer voor POST, en KV als één JSON-document.

import { parseCookie, verifySession } from "./auth.js";
import { isCrossSite } from "./abuse.js";

const MAX_BODY_BYTES = 20_000;

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

async function geautoriseerd(request, env) {
  const token = parseCookie(request.headers.get("Cookie"));
  return env.SESSION_SECRET && (await verifySession(token, env.SESSION_SECRET));
}

// Geeft een foutresponse, of null als het verzoek door mag.
export async function weiger({ request, env }) {
  if (!(await geautoriseerd(request, env))) return json({ error: "Niet ingelogd." }, 401);
  if (!env.FACTUREN) return json({ error: "KV niet geconfigureerd." }, 500);
  return null;
}

export async function leesBody({ request }) {
  if (isCrossSite(request)) return { fout: json({ error: "Verzoek geweigerd." }, 403) };
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY_BYTES) return { fout: json({ error: "Verzoek te groot." }, 413) };
  try {
    const tekst = await request.text();
    if (tekst.length > MAX_BODY_BYTES) return { fout: json({ error: "Verzoek te groot." }, 413) };
    const body = JSON.parse(tekst);
    if (!body || typeof body !== "object") throw new Error("geen object");
    return { body };
  } catch {
    return { fout: json({ error: "Ongeldig verzoek." }, 400) };
  }
}

// Ontbreekt de sleutel, dan de lege beginwaarde. Beschadigde data geeft null (nooit stil overschrijven).
export async function laad(env, sleutel, leeg) {
  const raw = await env.FACTUREN.get(sleutel);
  if (!raw) return leeg();
  try { return { ...leeg(), ...JSON.parse(raw) }; } catch { return null; }
}

export const bewaar = (env, sleutel, data) => env.FACTUREN.put(sleutel, JSON.stringify(data));

export const BESCHADIGD = () => json({ error: "Opgeslagen gegevens zijn beschadigd." }, 500);
