// Laadt alle bronnen van de agenda uit KV.

import { laad } from "./api.js";
import { leegLijst } from "./lijsten.js";
import { leegDagopvang, normaliseer } from "./dagopvang.js";

export const TOKEN_KEY = "agenda-token";

export async function laadBronnen(env) {
  const [agenda, todo, dagopvang] = await Promise.all([
    laad(env, "agenda", leegLijst), laad(env, "todo", leegLijst), laad(env, "dagopvang", leegDagopvang),
  ]);
  return agenda && todo && dagopvang ? { agenda, todo, dagopvang: normaliseer(dagopvang) } : null;
}

export function nieuwToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
}
