// GET/POST /api/huis/config — zones + apparaten in HUIS_KV (smarthome:config).
import { guarded, json, err, readJson } from "../../_huis/lib.js";
import { loadConfig, sanitizeConfig } from "../../_huis/config.js";

export const onRequest = guarded({
  GET: async ({ env }) => json(await loadConfig(env.HUIS_KV)),
  async POST({ request, env }) {
    let input;
    try { input = await readJson(request); } catch { return err("Ongeldige JSON."); }
    let clean;
    try { clean = sanitizeConfig(input, await loadConfig(env.HUIS_KV)); } catch (e) { return err(e.message); }
    await env.HUIS_KV.put("smarthome:config", JSON.stringify(clean));
    return json(clean);
  },
});
