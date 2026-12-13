// functions/_huis/mock.js — realistische demo-states. Schakelstanden bewaard in KV (smarthome:mock).
const KEY = "smarthome:mock";

export const loadMock = async (kv) => (await kv.get(KEY, "json")) || {};
export const saveMock = (kv, m) => kv.put(KEY, JSON.stringify(m));

// Zonnecurve voor Nederland: sinus tussen 07:00 en 19:00 (UTC+1/+2 benaderd met +1).
function sun() {
  const now = new Date();
  const h = now.getUTCHours() + 1 + now.getUTCMinutes() / 60;
  const f = h > 7 && h < 19 ? Math.sin(((h - 7) / 12) * Math.PI) : 0;
  const wobble = 0.92 + 0.08 * Math.sin(now.getTime() / 90000);
  const powerW = Math.round(f * 3800 * wobble);
  const todayKwh = Math.round((Math.max(0, Math.min(h, 19) - 7) / 12) * 14.5 * 10) / 10;
  return { powerW, todayKwh: h < 7 ? 0 : todayKwh };
}

// Wasmachine: elke 3 uur een cyclus van 95 min (demo).
function washer() {
  const mins = Math.floor(Date.now() / 60000) % 180;
  if (mins < 95) return { status: "running", rawStatus: "Wassen", remainingMin: 95 - mins };
  return { status: mins < 105 ? "done" : "idle", rawStatus: mins < 105 ? "Klaar" : "Uit", remainingMin: null };
}

export function mockState(d, store) {
  const base = { source: "mock" };
  const s = store[d.id] || {};
  switch (d.type) {
    case "light": return { ...base, on: !!s.on, brightness: s.brightness ?? 100, rgb: s.rgb ?? null, dimmable: true };
    case "switch": return { ...base, on: !!s.on };
    case "camera": return { ...base, online: true };
    case "sensor": return { ...base, value: (20.5 + Math.sin(Date.now() / 600000)).toFixed(1), unit: d.config?.unit || "°C" };
    case "solar": return { ...base, ...sun() };
    case "washer": return { ...base, ...washer() };
  }
  return base;
}

export function mockAct(store, d, action, params = {}) {
  const cur = store[d.id] || { on: false, brightness: 100, rgb: null };
  if (action === "toggle") cur.on = !cur.on;
  else if (action === "turn_on") cur.on = true;
  else if (action === "turn_off") cur.on = false;
  else if (action === "set") {
    cur.on = true;
    if (Number.isFinite(params.brightness)) cur.brightness = Math.min(100, Math.max(1, Math.round(params.brightness)));
    if (Array.isArray(params.rgb) && params.rgb.length === 3) cur.rgb = params.rgb.map((n) => Math.min(255, Math.max(0, Math.round(n))));
  }
  store[d.id] = cur;
}
