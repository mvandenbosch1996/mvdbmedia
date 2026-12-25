// GET  /api/todo                -> { items }
// POST /api/todo {actie, ...}   -> { items } (acties: toevoegen, zet, verwijder, wis-klaar)
// Vereist sessiecookie. KV key "todo".

import { json, weiger, leesBody, laad, bewaar, BESCHADIGD } from "../_lib/api.js";
import { leegLijst, pasTodoToe } from "../_lib/lijsten.js";

const KEY = "todo";

export async function onRequestGet(context) {
  const nee = await weiger(context);
  if (nee) return nee;
  const data = await laad(context.env, KEY, leegLijst);
  return data ? json({ items: data.items }) : BESCHADIGD();
}

export async function onRequestPost(context) {
  const nee = await weiger(context);
  if (nee) return nee;
  const { body, fout } = await leesBody(context);
  if (fout) return fout;
  const data = await laad(context.env, KEY, leegLijst);
  if (!data) return BESCHADIGD();
  const res = pasTodoToe(data, String(body.actie || ""), body);
  if (!res.ok) return json({ error: res.error }, res.status);
  await bewaar(context.env, KEY, res.data);
  return json({ items: res.data.items });
}
