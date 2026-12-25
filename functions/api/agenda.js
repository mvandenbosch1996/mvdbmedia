// GET  /api/agenda                 -> { items, feed }  (items = afspraken, to-do's, opvang, btw)
// GET  /api/agenda?download=<id>   -> .ics met dat ene item ("alles" = alle items)
// POST /api/agenda {actie, ...}    -> { items, feed } (acties: opslaan, verwijder, token.vernieuwen)
// Vereist sessiecookie. KV keys "agenda" en "agenda-token".

import { json, weiger, leesBody, bewaar, BESCHADIGD } from "../_lib/api.js";
import { pasAgendaToe } from "../_lib/lijsten.js";
import { agendaBronnen, bouwIcs, icsResponse } from "../_lib/ics.js";
import { laadBronnen, nieuwToken, TOKEN_KEY } from "../_lib/agenda.js";

async function antwoord(context, bronnen) {
  let token = await context.env.FACTUREN.get(TOKEN_KEY);
  if (!token) { token = nieuwToken(); await context.env.FACTUREN.put(TOKEN_KEY, token); }
  const origin = new URL(context.request.url).origin;
  return json({ items: agendaBronnen(bronnen), feed: `${origin}/api/agenda.ics?token=${token}` });
}

export async function onRequestGet(context) {
  const nee = await weiger(context);
  if (nee) return nee;
  const bronnen = await laadBronnen(context.env);
  if (!bronnen) return BESCHADIGD();
  const id = new URL(context.request.url).searchParams.get("download");
  if (id === null) return antwoord(context, bronnen);
  const items = agendaBronnen(bronnen).filter((e) => id === "alles" || e.id === id);
  if (!items.length) return json({ error: "Niet gevonden." }, 404);
  const naam = id === "alles" ? "mvdbmedia-agenda.ics" : `afspraak-${items[0].datum}.ics`;
  return icsResponse(bouwIcs(items), naam, "attachment");
}

export async function onRequestPost(context) {
  const nee = await weiger(context);
  if (nee) return nee;
  const { body, fout } = await leesBody(context);
  if (fout) return fout;
  const bronnen = await laadBronnen(context.env);
  if (!bronnen) return BESCHADIGD();
  if (body.actie === "token.vernieuwen") {
    await context.env.FACTUREN.put(TOKEN_KEY, nieuwToken());
  } else {
    const res = pasAgendaToe(bronnen.agenda, String(body.actie || ""), body);
    if (!res.ok) return json({ error: res.error }, res.status);
    await bewaar(context.env, "agenda", res.data);
  }
  return antwoord(context, bronnen);
}
