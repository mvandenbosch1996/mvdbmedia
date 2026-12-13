// GET /api/huis/camera?id=<deviceId> — snapshot-proxy (HA camera_proxy of snapshotUrl).
import { guarded, err } from "../../_huis/lib.js";
import { loadConfig } from "../../_huis/config.js";
import { snapshot } from "../../_huis/ha.js";

// Kleine neutrale demo-afbeelding zolang er geen echte bron is gekoppeld.
const demo = (name) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b2230"/><stop offset="1" stop-color="#0b0d12"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><g fill="none" stroke="#ffffff22"><path d="M0 250h640M0 290h640M200 250l-120 110M440 250l120 110"/></g><text x="320" y="170" fill="#ffffff88" font-family="sans-serif" font-size="22" text-anchor="middle">DEMO-BEELD</text><text x="320" y="200" fill="#ffffff55" font-family="sans-serif" font-size="15" text-anchor="middle">${name.replace(/[<>&"']/g, "")} — koppel snapshotUrl of Home Assistant</text></svg>`;

export const onRequest = guarded({
  async GET({ request, env }) {
    const id = new URL(request.url).searchParams.get("id") || "";
    const cfg = await loadConfig(env.HUIS_KV);
    const d = cfg.devices.find((x) => x.id === id && x.type === "camera");
    if (!d) return err("Onbekende camera.", 404);
    const h = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    let snap = null;
    try { snap = await snapshot(env, d); } catch { /* val terug op demo */ }
    if (snap) return new Response(snap.body, { headers: { ...h, "Content-Type": snap.type } });
    return new Response(demo(d.name), { headers: { ...h, "Content-Type": "image/svg+xml", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });
  },
});
