// GET  /api/dagopvang?maand=YYYY-MM          -> { instellingen, tarief, maand, komend, periodes, posten, openstaand }
// POST /api/dagopvang {actie, ..., toon}     -> idem voor maand "toon" (acties: zie _lib/dagopvang.js)
// Vereist sessiecookie. KV-binding FACTUREN, key "dagopvang".

import { json, weiger, leesBody, laad, bewaar, BESCHADIGD } from "../_lib/api.js";
import { leegDagopvang, normaliseer, overzicht, pasDagopvangToe } from "../_lib/dagopvang.js";

const KEY = "dagopvang";

const laadDagopvang = async (env) => {
  const data = await laad(env, KEY, leegDagopvang);
  return data && normaliseer(data);
};

export async function onRequestGet(context) {
  const nee = await weiger(context);
  if (nee) return nee;
  const data = await laadDagopvang(context.env);
  if (!data) return BESCHADIGD();
  return json(overzicht(data, new URL(context.request.url).searchParams.get("maand")));
}

export async function onRequestPost(context) {
  const nee = await weiger(context);
  if (nee) return nee;
  const { body, fout } = await leesBody(context);
  if (fout) return fout;
  const data = await laadDagopvang(context.env);
  if (!data) return BESCHADIGD();
  const res = pasDagopvangToe(data, String(body.actie || ""), body);
  if (!res.ok) return json({ error: res.error }, res.status);
  await bewaar(context.env, KEY, res.data);
  return json(overzicht(res.data, body.toon));
}
