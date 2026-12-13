// POST /api/huis/discover — {source: "home_assistant"} of {source: "url", url, token?}.
// Haalt apparaten + groepen op bij de hub; slaat niets op (token blijft alleen in dit verzoek).
import { guarded, json, err, readJson } from "../../_huis/lib.js";
import { discoverHa, discoverUrl } from "../../_huis/discover.js";

export const onRequest = guarded({
  async POST({ request, env }) {
    let body;
    try { body = await readJson(request, 4000); } catch { return err("Ongeldige JSON."); }
    try {
      if (body?.source === "home_assistant") return json(await discoverHa(env));
      if (body?.source === "url") return json(await discoverUrl(String(body.url || "").trim(), String(body.token || "").trim().slice(0, 600)));
    } catch (e) { return err(e.message || "Ophalen mislukt.", 502); }
    return err("Onbekende bron.");
  },
});
