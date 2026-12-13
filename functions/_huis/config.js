// functions/_huis/config.js — defaults + server-side validatie van smarthome:config.

export const ZONES = [
  { id: "begane-grond", name: "Begane grond" },
  { id: "eerste-etage", name: "1ste etage" },
  { id: "zolder", name: "Zolder" },
  { id: "buiten-voor", name: "Buiten voor" },
  { id: "buiten-achter", name: "Buiten achter" },
];
export const TYPES = ["light", "camera", "solar", "washer", "switch", "sensor"];
export const INTEGRATIONS = ["home_assistant", "tuya", "smartthings", "mock"];
export const ICONS = ["bulb", "lamp", "spot", "camera", "sun", "washer", "plug", "thermo", "door", "fan"];
const CONFIG_KEYS = ["todayEntityId", "remainingEntityId", "snapshotUrl", "unit"];

export function defaultConfig() {
  return {
    zones: ZONES.map((z) => ({ ...z, floorplanImageUrl: "" })),
    devices: [
      { id: "demo-woonkamer", name: "Woonkamer", type: "light", zoneId: "begane-grond", xPercent: 30, yPercent: 40, integration: "mock", entityId: "", config: {}, icon: "bulb" },
      { id: "demo-keuken", name: "Keuken", type: "light", zoneId: "begane-grond", xPercent: 72, yPercent: 35, integration: "mock", entityId: "", config: {}, icon: "spot" },
      { id: "demo-slaapkamer", name: "Slaapkamer", type: "light", zoneId: "eerste-etage", xPercent: 40, yPercent: 50, integration: "mock", entityId: "", config: {}, icon: "lamp" },
      { id: "demo-oprit", name: "Oprit camera", type: "camera", zoneId: "buiten-voor", xPercent: 60, yPercent: 30, integration: "mock", entityId: "", config: {}, icon: "camera" },
      { id: "demo-zonnepanelen", name: "Zonnepanelen", type: "solar", zoneId: "", xPercent: 50, yPercent: 50, integration: "mock", entityId: "", config: {}, icon: "sun" },
      { id: "demo-wasmachine", name: "Samsung wasmachine", type: "washer", zoneId: "", xPercent: 50, yPercent: 50, integration: "mock", entityId: "", config: {}, icon: "washer" },
    ],
    updatedAt: 0,
  };
}

const str = (v, max) => String(v ?? "").trim().slice(0, max);
const pct = (v) => Math.min(100, Math.max(0, Math.round((Number(v) || 0) * 100) / 100));
const ENTITY = /^[a-zA-Z0-9_.:\-]{0,120}$/;
const ID = /^[a-z0-9][a-z0-9\-_]{0,40}$/i;

// Gooit Error bij ongeldige invoer; retourneert opgeschoond object.
export function sanitizeConfig(input, prev) {
  if (!input || !Array.isArray(input.zones) || !Array.isArray(input.devices)) throw new Error("Ongeldige configuratie.");
  if (input.zones.length > 12 || input.devices.length > 200) throw new Error("Te veel zones of apparaten.");
  const prevPlans = new Map((prev?.zones || []).map((z) => [z.id, z.floorplanImageUrl]));
  const zones = input.zones.map((z) => {
    const id = str(z.id, 41);
    if (!ID.test(id)) throw new Error("Ongeldige zone-id.");
    // floorplanImageUrl wordt alleen door /api/huis/plan gezet; client mag alleen onze eigen route doorgeven.
    let url = str(z.floorplanImageUrl, 200);
    if (url && !url.startsWith(`/api/huis/plan?zone=${id}`)) url = prevPlans.get(id) || "";
    return { id, name: str(z.name, 40) || id, floorplanImageUrl: url };
  });
  const zoneIds = new Set(zones.map((z) => z.id));
  const seen = new Set();
  const devices = input.devices.map((d) => {
    const id = str(d.id, 41);
    if (!ID.test(id) || seen.has(id)) throw new Error("Ongeldige of dubbele apparaat-id.");
    seen.add(id);
    if (!TYPES.includes(d.type)) throw new Error("Ongeldig type.");
    const integration = INTEGRATIONS.includes(d.integration) ? d.integration : "mock";
    const entityId = str(d.entityId, 120);
    if (!ENTITY.test(entityId)) throw new Error("Ongeldige entityId.");
    const zoneId = zoneIds.has(d.zoneId) ? d.zoneId : "";
    const config = {};
    for (const k of CONFIG_KEYS) {
      const v = str(d.config?.[k], 300);
      if (!v) continue;
      if (k === "snapshotUrl") { if (!/^https?:\/\/[^\s]+$/i.test(v)) throw new Error("snapshotUrl moet http(s) zijn."); }
      else if (k !== "unit" && !ENTITY.test(v)) throw new Error(`Ongeldige ${k}.`);
      config[k] = v;
    }
    return {
      id, name: str(d.name, 60) || "Apparaat", type: d.type, zoneId,
      xPercent: pct(d.xPercent), yPercent: pct(d.yPercent), integration, entityId, config,
      icon: ICONS.includes(d.icon) ? d.icon : "",
    };
  });
  return { zones, devices, updatedAt: Date.now() };
}

export async function loadConfig(kv) {
  return (await kv.get("smarthome:config", "json")) || defaultConfig();
}
