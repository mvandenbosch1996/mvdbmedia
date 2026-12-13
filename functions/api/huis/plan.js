// /api/huis/plan?zone=<id> — GET plattegrond, PUT upload (raw image body), DELETE verwijderen.
import { guarded, json, err } from "../../_huis/lib.js";
import { loadConfig } from "../../_huis/config.js";

const MAX = 6 * 1024 * 1024;
const TYPES = { "image/webp": 1, "image/jpeg": 1, "image/png": 1 };

async function zoneOf(request, env) {
  const id = new URL(request.url).searchParams.get("zone") || "";
  const cfg = await loadConfig(env.HUIS_KV);
  return { id, cfg, zone: cfg.zones.find((z) => z.id === id) };
}
async function saveUrl(env, cfg, id, url) {
  const zones = cfg.zones.map((z) => (z.id === id ? { ...z, floorplanImageUrl: url } : z));
  await env.HUIS_KV.put("smarthome:config", JSON.stringify({ ...cfg, zones, updatedAt: Date.now() }));
}

export const onRequest = guarded({
  async GET({ request, env }) {
    const { id, zone } = await zoneOf(request, env);
    if (!zone) return err("Onbekende zone.", 404);
    const { value, metadata } = await env.HUIS_KV.getWithMetadata(`plan:${id}`, "arrayBuffer");
    if (!value) return err("Geen plattegrond.", 404);
    return new Response(value, { headers: { "Content-Type": metadata?.type || "image/webp", "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
  },
  async PUT({ request, env }) {
    const { id, cfg, zone } = await zoneOf(request, env);
    if (!zone) return err("Onbekende zone.", 404);
    const type = (request.headers.get("Content-Type") || "").split(";")[0];
    if (!TYPES[type]) return err("Alleen WebP, JPEG of PNG.", 415);
    if (Number(request.headers.get("Content-Length") || 0) > MAX) return err("Afbeelding te groot (max 6 MB).", 413);
    const buf = await request.arrayBuffer();
    if (buf.byteLength > MAX || buf.byteLength < 100) return err("Ongeldige afbeelding.", 413);
    await env.HUIS_KV.put(`plan:${id}`, buf, { metadata: { type } });
    const url = `/api/huis/plan?zone=${id}&v=${Date.now()}`;
    await saveUrl(env, cfg, id, url);
    return json({ ok: true, floorplanImageUrl: url });
  },
  async DELETE({ request, env }) {
    const { id, cfg, zone } = await zoneOf(request, env);
    if (!zone) return err("Onbekende zone.", 404);
    await env.HUIS_KV.delete(`plan:${id}`);
    await saveUrl(env, cfg, id, "");
    return json({ ok: true });
  },
});
