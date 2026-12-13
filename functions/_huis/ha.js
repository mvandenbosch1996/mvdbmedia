// functions/_huis/ha.js — Home Assistant REST-proxy (HA_URL + HA_TOKEN).
import { publicHttpsUrl } from "./config.js";

const ACTION_DOMAINS = new Set(["light", "switch", "input_boolean", "fan"]);

export const haReady = (env) => Boolean(env.HA_URL && env.HA_TOKEN && /^https?:\/\//.test(env.HA_URL));
const base = (env) => env.HA_URL.replace(/\/+$/, "");

export async function haFetch(env, path, init = {}, ms = 5000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(base(env) + path, {
      ...init,
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${env.HA_TOKEN}`, "Content-Type": "application/json", ...(init.headers || {}) },
    });
  } finally { clearTimeout(t); }
}

export async function haEntity(env, entityId) {
  if (!entityId) return null;
  try {
    const r = await haFetch(env, `/api/states/${encodeURIComponent(entityId)}`);
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const toKw = (e) => { const n = num(e?.state); if (n == null) return null; return e.attributes?.unit_of_measurement === "kW" ? n * 1000 : n; };
const toKwh = (e) => { const n = num(e?.state); if (n == null) return null; return e.attributes?.unit_of_measurement === "Wh" ? n / 1000 : n; };

// Normaliseert een HA-entiteit naar de vorm die de frontend verwacht.
export async function haState(env, d) {
  const e = await haEntity(env, d.entityId);
  if (!e) return { source: "error", error: "Entiteit niet bereikbaar" };
  const s = e.state;
  const off = s === "unavailable" || s === "unknown";
  switch (d.type) {
    case "light": {
      const a = e.attributes || {};
      return { source: "live", on: s === "on", unavailable: off, brightness: a.brightness != null ? Math.round((a.brightness / 255) * 100) : (s === "on" ? 100 : 0), rgb: a.rgb_color || null, dimmable: Array.isArray(a.supported_color_modes) ? a.supported_color_modes.some((m) => m !== "onoff") : true };
    }
    case "switch": return { source: "live", on: s === "on", unavailable: off };
    case "camera": return { source: "live", online: !off };
    case "sensor": return { source: "live", value: s, unit: e.attributes?.unit_of_measurement || d.config?.unit || "", unavailable: off };
    case "solar": {
      const today = await haEntity(env, d.config?.todayEntityId);
      return { source: "live", powerW: toKw(e), todayKwh: today ? toKwh(today) : null, unavailable: off };
    }
    case "washer": {
      const rem = await haEntity(env, d.config?.remainingEntityId);
      let remainingMin = rem ? num(rem.state) : null;
      if (remainingMin != null && rem.attributes?.unit_of_measurement === "s") remainingMin = Math.round(remainingMin / 60);
      const running = /run|wash|rinse|spin|dry|bezig|aan/i.test(s);
      return { source: "live", status: off ? "unavailable" : running ? "running" : /finish|done|klaar/i.test(s) ? "done" : "idle", rawStatus: s, remainingMin };
    }
  }
  return { source: "error", error: "Onbekend type" };
}

export async function haAct(env, d, action, params = {}) {
  const domain = (d.entityId || "").split(".")[0];
  if (!ACTION_DOMAINS.has(domain)) throw new Error("Entiteit ondersteunt geen schakelen.");
  const data = { entity_id: d.entityId };
  let service = action === "turn_on" ? "turn_on" : action === "turn_off" ? "turn_off" : "toggle";
  if (action === "set" && domain === "light") {
    service = "turn_on";
    if (Number.isFinite(params.brightness)) data.brightness_pct = Math.min(100, Math.max(1, Math.round(params.brightness)));
    if (Array.isArray(params.rgb) && params.rgb.length === 3) data.rgb_color = params.rgb.map((n) => Math.min(255, Math.max(0, Math.round(n))));
  }
  const r = await haFetch(env, `/api/services/${domain}/${service}`, { method: "POST", body: JSON.stringify(data) });
  if (!r.ok) throw new Error(`Home Assistant antwoordde ${r.status}.`);
}

// Camera-snapshot: HA camera_proxy of een directe snapshotUrl uit de config.
export async function snapshot(env, d) {
  let res;
  if (d.integration === "home_assistant" && haReady(env) && d.entityId.startsWith("camera.")) {
    res = await haFetch(env, `/api/camera_proxy/${encodeURIComponent(d.entityId)}`, {}, 8000);
  } else if (d.config?.snapshotUrl && publicHttpsUrl(d.config.snapshotUrl)) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try { res = await fetch(d.config.snapshotUrl, { signal: ctrl.signal, redirect: "error" }); } finally { clearTimeout(t); }
  }
  if (!res || !res.ok) return null;
  const type = res.headers.get("Content-Type") || "";
  if (!/^image\/(jpeg|png|webp)/.test(type)) return null;
  return { body: await res.arrayBuffer(), type: type.split(";")[0] };
}
