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
// Alleen publieke https-URLs: geen loopback, privé/link-local ranges of hostnamen zonder punt.
export function publicHttpsUrl(v) {
  let u;
  try { u = new URL(v); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  if (host.includes(":") || host.startsWith("[")) return false; // IPv6-literals weigeren
  if (host === "localhost" || /\.(local|internal|localdomain|lan|home|arpa)$/.test(host) || !host.includes(".")) return false;
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224) return false;
  }
  return true;
}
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
    linked: [],
    updatedAt: 0,
  };
}

const str = (v, max) => String(v ?? "").trim().slice(0, max);
const pct = (v) => Math.min(100, Math.max(0, Math.round((Number(v) || 0) * 100) / 100));
const ENTITY = /^[a-zA-Z0-9_.:\-]{0,120}$/;
const ID = /^[a-z0-9][a-z0-9\-_]{0,40}$/i;

// Koppeling (integratie + entityId + config) opschonen; gedeeld door apparaten en gekoppelde apparaten.
function cleanBinding(d) {
  const integration = INTEGRATIONS.includes(d.integration) ? d.integration : "mock";
  const entityId = str(d.entityId, 120);
  if (!ENTITY.test(entityId)) throw new Error("Ongeldige entityId.");
  const config = {};
  for (const k of CONFIG_KEYS) {
    const v = str(d.config?.[k], 300);
    if (!v) continue;
    if (k === "snapshotUrl") { if (!publicHttpsUrl(v)) throw new Error("De URL moet een publiek https-adres zijn (geen lokaal adres, .local, .lan, .home of IPv6)."); }
    else if (k !== "unit" && !ENTITY.test(v)) throw new Error(`Ongeldige ${k}.`);
    config[k] = v;
  }
  return { integration, entityId, config };
}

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
  // Vooraf gekoppelde apparaten (zonder zone/positie). Ontbrekend veld → vorige lijst behouden.
  const rawLinked = input.linked === undefined ? (prev?.linked || []) : input.linked;
  if (!Array.isArray(rawLinked) || rawLinked.length > 100) throw new Error("Te veel gekoppelde apparaten.");
  const linkedSeen = new Set();
  const linked = rawLinked.map((l) => {
    const id = str(l?.id, 41);
    if (!ID.test(id) || linkedSeen.has(id)) throw new Error("Ongeldige of dubbele koppeling-id.");
    linkedSeen.add(id);
    if (!TYPES.includes(l.type)) throw new Error("Ongeldig type.");
    const b = cleanBinding(l);
    if (b.integration !== "mock" && !b.entityId && !b.config.snapshotUrl) throw new Error("Geef een entity-ID of publieke https-URL op.");
    return { id, name: str(l.name, 60) || "Apparaat", type: l.type, ...b };
  });
  const linkedIds = new Set(linked.map((l) => l.id));
  const seen = new Set();
  const devices = input.devices.map((d) => {
    const id = str(d.id, 41);
    if (!ID.test(id) || seen.has(id)) throw new Error("Ongeldige of dubbele apparaat-id.");
    seen.add(id);
    if (!TYPES.includes(d.type)) throw new Error("Ongeldig type.");
    const zoneId = zoneIds.has(d.zoneId) ? d.zoneId : "";
    const linkedId = linkedIds.has(d.linkedId) ? d.linkedId : "";
    return {
      id, name: str(d.name, 60) || "Apparaat", type: d.type, zoneId,
      xPercent: pct(d.xPercent), yPercent: pct(d.yPercent), ...cleanBinding(d),
      icon: ICONS.includes(d.icon) ? d.icon : "",
      ...(linkedId ? { linkedId } : {}),
    };
  });
  return { zones, devices, linked, updatedAt: Date.now() };
}

export async function loadConfig(kv) {
  const cfg = (await kv.get("smarthome:config", "json")) || defaultConfig();
  if (!Array.isArray(cfg.linked)) cfg.linked = [];
  return cfg;
}
