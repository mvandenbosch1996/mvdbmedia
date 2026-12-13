// POST /api/huis/action — {deviceId, action: toggle|turn_on|turn_off|set, params?}
// Entity-id komt uit de opgeslagen config, nooit uit de client.
import { guarded, json, err, readJson } from "../../_huis/lib.js";
import { loadConfig } from "../../_huis/config.js";
import { haReady, haAct } from "../../_huis/ha.js";
import { loadMock, saveMock, mockAct, mockState } from "../../_huis/mock.js";

const ACTIONS = new Set(["toggle", "turn_on", "turn_off", "set"]);

export const onRequest = guarded({
  async POST({ request, env }) {
    let body;
    try { body = await readJson(request, 2000); } catch { return err("Ongeldige JSON."); }
    if (!ACTIONS.has(body.action)) return err("Ongeldige actie.");
    const cfg = await loadConfig(env.HUIS_KV);
    const d = cfg.devices.find((x) => x.id === body.deviceId);
    if (!d) return err("Onbekend apparaat.", 404);
    if (d.type !== "light" && d.type !== "switch") return err("Dit apparaat kan niet geschakeld worden.");
    const params = { brightness: Number(body.params?.brightness), rgb: body.params?.rgb };

    if (d.integration === "home_assistant" && d.entityId && haReady(env)) {
      try { await haAct(env, d, body.action, params); } catch (e) { return err(e.message, 502); }
      return json({ ok: true });
    }
    const store = await loadMock(env.HUIS_KV);
    mockAct(store, d, body.action, params);
    await saveMock(env.HUIS_KV, store);
    return json({ ok: true, state: mockState(d, store) });
  },
});
