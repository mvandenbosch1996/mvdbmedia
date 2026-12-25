// GET  /api/vastelasten                -> { items, totaal }
// POST /api/vastelasten {actie, ...}   -> idem (acties: opslaan, verwijder)
// Privé vaste lasten en inkomsten, los van de zakelijke boekhouding. Vereist sessiecookie. KV key "prive-vastelasten".

import { json, weiger, leesBody, laad, bewaar, BESCHADIGD } from "../_lib/api.js";
import { leegLijst, pasVasteLastenToe, vasteLastenTotaal, volgendeIncasso, typeVan } from "../_lib/lijsten.js";

const KEY = "prive-vastelasten";
const antwoord = (data) => json({ items: data.items.map((x) => ({ ...x, type: typeVan(x), volgende: volgendeIncasso(x) })), totaal: vasteLastenTotaal(data) });

export async function onRequestGet(context) {
  const nee = await weiger(context);
  if (nee) return nee;
  const data = await laad(context.env, KEY, leegLijst);
  return data ? antwoord(data) : BESCHADIGD();
}

export async function onRequestPost(context) {
  const nee = await weiger(context);
  if (nee) return nee;
  const { body, fout } = await leesBody(context);
  if (fout) return fout;
  const data = await laad(context.env, KEY, leegLijst);
  if (!data) return BESCHADIGD();
  const res = pasVasteLastenToe(data, String(body.actie || ""), body);
  if (!res.ok) return json({ error: res.error }, res.status);
  await bewaar(context.env, KEY, res.data);
  return antwoord(res.data);
}
