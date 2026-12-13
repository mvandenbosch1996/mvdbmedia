// functions/_huis/discover.js — apparaten + groepen/kamers ophalen bij een hub (Home Assistant of publieke https-API).
import { publicHttpsUrl, TYPES, INTEGRATIONS } from "./config.js";
import { haReady, haFetch } from "./ha.js";

const MAX_DEVICES = 300;
const MAX_BYTES = 1_000_000;
const HA_TYPES = { light: "light", switch: "switch", input_boolean: "switch", fan: "switch", camera: "camera", sensor: "sensor", binary_sensor: "sensor" };
const ENTITY = /^[a-zA-Z0-9_.:\-]{1,120}$/;
const s = (v, n) => String(v ?? "").trim().slice(0, n);

function finish(devices, groups) {
  const used = new Set(devices.map((d) => d.group).filter(Boolean));
  const list = groups.filter((g) => used.has(g.id));
  if (devices.some((d) => !d.group)) list.push({ id: "", name: "Zonder groep" });
  return { groups: list, devices: devices.slice(0, MAX_DEVICES) };
}

export async function discoverHa(env) {
  if (!haReady(env)) throw new Error("Home Assistant is niet geconfigureerd (HA_URL/HA_TOKEN ontbreken).");
  const r = await haFetch(env, "/api/states", {}, 10000);
  if (!r.ok) throw new Error(`Home Assistant antwoordde ${r.status}.`);
  const states = await r.json();
  if (!Array.isArray(states)) throw new Error("Onverwacht antwoord van Home Assistant.");
  // Kamers (areas) via template-API; mislukt dit, dan tonen we alleen een lijst zonder groepen.
  const byEntity = new Map();
  let groups = [];
  try {
    const tpl = '{% set ns = namespace(r=[]) %}{% for a in areas() %}{% set ns.r = ns.r + [{"id":a,"name":area_name(a),"entities":area_entities(a)}] %}{% endfor %}{{ ns.r | tojson }}';
    const t = await haFetch(env, "/api/template", { method: "POST", body: JSON.stringify({ template: tpl }) }, 8000);
    if (t.ok) {
      const areas = JSON.parse(await t.text());
      for (const a of areas) {
        groups.push({ id: s(a.id, 60), name: s(a.name, 60) || s(a.id, 60) });
        for (const e of a.entities || []) byEntity.set(e, s(a.id, 60));
      }
    }
  } catch { groups = []; }
  const devices = [];
  for (const st of states) {
    const eid = String(st?.entity_id || "");
    const type = HA_TYPES[eid.split(".")[0]];
    if (!type || !ENTITY.test(eid)) continue;
    devices.push({ key: eid, name: s(st.attributes?.friendly_name, 60) || eid, type, integration: "home_assistant", entityId: eid, group: byEntity.get(eid) || "", config: {} });
  }
  devices.sort((a, b) => a.name.localeCompare(b.name, "nl"));
  return finish(devices, groups);
}

export async function discoverUrl(url, token) {
  if (!publicHttpsUrl(url)) throw new Error("De URL moet een publiek https-adres zijn (geen lokaal adres, .local, .lan, .home of IPv6).");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  let text;
  try {
    const res = await fetch(url, { signal: ctrl.signal, redirect: "error", headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
    if (!res.ok) throw new Error(`De hub antwoordde ${res.status}.`);
    if (Number(res.headers.get("Content-Length")) > MAX_BYTES) throw new Error("Antwoord van de hub is te groot.");
    text = await res.text();
    if (text.length > MAX_BYTES) throw new Error("Antwoord van de hub is te groot.");
  } catch (e) {
    if (e.name === "AbortError") throw new Error("De hub reageerde niet op tijd.");
    if (/antwoordde|te groot/.test(e.message)) throw e;
    throw new Error("De hub is niet bereikbaar.");
  } finally { clearTimeout(t); }
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("De hub gaf geen geldige JSON terug."); }
  const rawDevices = Array.isArray(data) ? data : data?.devices || data?.entities || data?.items;
  if (!Array.isArray(rawDevices)) throw new Error("Geen apparatenlijst gevonden (verwacht een array of { devices: [...] }).");
  const rawGroups = Array.isArray(data) ? [] : data?.groups || data?.rooms || data?.areas || [];
  const groups = [], gById = new Map();
  const addGroup = (id, name) => { id = s(id, 60); if (!id) return ""; if (!gById.has(id)) { const g = { id, name: s(name, 60) || id }; gById.set(id, g); groups.push(g); } return id; };
  for (const g of Array.isArray(rawGroups) ? rawGroups : []) addGroup(g?.id ?? g?.name ?? g, g?.name ?? g?.id ?? g);
  const devices = [];
  rawDevices.slice(0, MAX_DEVICES).forEach((d, i) => {
    if (!d || typeof d !== "object") return;
    const entityId = s(d.entityId ?? d.entity_id ?? d.id, 120);
    const name = s(d.name ?? d.friendly_name ?? d.label, 60) || entityId || `Apparaat ${i + 1}`;
    const type = TYPES.includes(d.type) ? d.type : HA_TYPES[entityId.split(".")[0]] || "sensor";
    const gRaw = d.group ?? d.room ?? d.area ?? d.zone;
    const group = gRaw ? addGroup(gRaw?.id ?? gRaw, gRaw?.name ?? gRaw) : "";
    const cfg = {};
    const snap = s(d.snapshotUrl ?? d.snapshot_url, 300);
    if (type === "camera" && snap && publicHttpsUrl(snap)) cfg.snapshotUrl = snap;
    let integration = INTEGRATIONS.includes(d.integration) ? d.integration : "mock";
    if (integration === "mock" && cfg.snapshotUrl) integration = "smartthings";
    devices.push({ key: `${i}:${entityId || name}`, name, type, integration, entityId: ENTITY.test(entityId) ? entityId : "", group, config: cfg });
  });
  return finish(devices, groups);
}
