// GET  /api/dagopvang?maand=YYYY-MM          -> { instellingen, maand, kwartaal, openstaand }
// POST /api/dagopvang {actie, ..., toon}     -> idem voor maand "toon" (acties: zie _lib/dagopvang.js)
// Vereist sessiecookie. KV-binding FACTUREN, key "dagopvang".

import { json, weiger, leesBody, laad, bewaar, BESCHADIGD } from "../_lib/api.js";
import { leegDagopvang, geldigeMaand, maandOverzicht, kwartaalOverzicht, openstaand, pasDagopvangToe } from "../_lib/dagopvang.js";
import { vandaag } from "../_lib/invoer.js";

const KEY = "dagopvang";

const antwoord = (data, maand) => {
  const m = geldigeMaand(maand) ? maand : vandaag().slice(0, 7);
  return json({ instellingen: data.instellingen, maand: maandOverzicht(data, m), kwartaal: kwartaalOverzicht(data, m), openstaand: openstaand(data) });
};

export async function onRequestGet(context) {
  const nee = await weiger(context);
  if (nee) return nee;
  const data = await laad(context.env, KEY, leegDagopvang);
  if (!data) return BESCHADIGD();
  return antwoord(data, new URL(context.request.url).searchParams.get("maand"));
}

export async function onRequestPost(context) {
  const nee = await weiger(context);
  if (nee) return nee;
  const { body, fout } = await leesBody(context);
  if (fout) return fout;
  const data = await laad(context.env, KEY, leegDagopvang);
  if (!data) return BESCHADIGD();
  const res = pasDagopvangToe(data, String(body.actie || ""), body);
  if (!res.ok) return json({ error: res.error }, res.status);
  await bewaar(context.env, KEY, res.data);
  return antwoord(res.data, body.toon);
}
