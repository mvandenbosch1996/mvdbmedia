// GET /api/huis/state — states van alle apparaten ({id: state}). HA live, anders mock.
import { guarded, json } from "../../_huis/lib.js";
import { loadConfig } from "../../_huis/config.js";
import { haReady, haState } from "../../_huis/ha.js";
import { loadMock, mockState } from "../../_huis/mock.js";

export const onRequest = guarded({
  async GET({ env }) {
    const cfg = await loadConfig(env.HUIS_KV);
    const mock = await loadMock(env.HUIS_KV);
    const live = haReady(env);
    const entries = await Promise.all(cfg.devices.map(async (d) => {
      const useHa = live && d.integration === "home_assistant" && d.entityId;
      return [d.id, useHa ? await haState(env, d) : mockState(d, mock)];
    }));
    return json({ states: Object.fromEntries(entries), haConfigured: live, at: Date.now() });
  },
});
