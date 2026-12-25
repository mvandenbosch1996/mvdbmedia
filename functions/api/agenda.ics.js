// GET /api/agenda.ics?token=<64 hex>  -> agenda-abonnement voor Apple Agenda.
// Zonder sessiecookie (de iPhone stuurt die niet mee); toegang alleen met het geheime token uit KV.

import { json, BESCHADIGD } from "../_lib/api.js";
import { timingSafeEqualHex } from "../_lib/auth.js";
import { agendaBronnen, bouwIcs, icsResponse } from "../_lib/ics.js";
import { laadBronnen, TOKEN_KEY } from "../_lib/agenda.js";

export async function onRequestGet({ request, env }) {
  const gegeven = new URL(request.url).searchParams.get("token") || "";
  const geweigerd = () => json({ error: "Niet geautoriseerd." }, 401);
  if (!env.FACTUREN || !/^[0-9a-f]{64}$/.test(gegeven)) return geweigerd();
  const token = await env.FACTUREN.get(TOKEN_KEY);
  if (!token || !(await timingSafeEqualHex(gegeven, token))) return geweigerd();
  const bronnen = await laadBronnen(env);
  if (!bronnen) return BESCHADIGD();
  return icsResponse(bouwIcs(agendaBronnen(bronnen)), "mvdbmedia.ics");
}

// Apple Agenda vraagt soms eerst alleen de headers op.
export async function onRequestHead(context) {
  const r = await onRequestGet(context);
  return new Response(null, { status: r.status, headers: r.headers });
}
