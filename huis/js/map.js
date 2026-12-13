// Plattegrond-viewer: afbeelding + gloed-laag + markers, klik/lang-indrukken, drag-and-drop.
import { $, h } from "./dom.js";
import { svg, iconOf } from "./icons.js";
import { S, zone, zoneDevices, stateOf, emit } from "./store.js";
import { api } from "./api.js";
import { saveConfig } from "./config.js";
import { toast } from "./dom.js";
import { openCamera, openLight } from "./dialogs.js";
import { openEditor } from "./editor.js";

const LONG_MS = 550;
let shell, plan, glowLayer, markerLayer, currentZone, currentUrl;
const nodes = new Map(); // deviceId -> {marker, btn, label, glow, gear}
let dragging = false;

export function renderMap() {
  shell = $("#plan-shell");
  const z = zone();
  if (!plan || currentZone !== z.id || currentUrl !== z.floorplanImageUrl) buildPlan(z);
  plan.parentElement.classList.toggle("edit", S.edit);
  if (!dragging) patchMarkers();
}

function buildPlan(z) {
  currentZone = z.id; currentUrl = z.floorplanImageUrl;
  nodes.clear();
  shell.replaceChildren();
  glowLayer = h("div", { class: "glow-layer" });
  markerLayer = h("div", { class: "marker-layer" });
  const body = [glowLayer, markerLayer];
  if (z.floorplanImageUrl) {
    plan = h("div", { class: "plan" }, h("img", { class: "plan-img", src: z.floorplanImageUrl, alt: `Plattegrond ${z.name}`, draggable: "false" }), ...body);
  } else {
    plan = h("div", { class: "plan plan--empty" },
      h("div", {}, h("strong", { text: "Nog geen plattegrond" }),
        h("p", { text: S.edit ? "Gebruik 'Plattegrond uploaden' hierboven om je eigen plattegrond te laden." : `Zet de beheerstand aan om een plattegrond voor ${z.name} te uploaden.` })),
      ...body);
  }
  shell.append(plan);
}

function patchMarkers() {
  const list = zoneDevices();
  const ids = new Set(list.map((d) => d.id));
  for (const [id, n] of nodes) if (!ids.has(id)) { n.marker.remove(); n.glow.remove(); nodes.delete(id); }
  for (const d of list) {
    let n = nodes.get(d.id) || createMarker(d);
    const st = stateOf(d);
    const isLight = d.type === "light";
    const on = (isLight || d.type === "switch") && st.on;
    n.marker.style.left = `${d.xPercent}%`; n.marker.style.top = `${d.yPercent}%`;
    n.marker.classList.toggle("on", !!on);
    n.marker.classList.toggle("unavail", !!st.unavailable || st.source === "error");
    n.label.textContent = d.type === "sensor" && st.value != null ? `${d.name} · ${st.value}${st.unit ? " " + st.unit : ""}` : d.name;
    const verb = S.edit ? "bewerken (sleep om te verplaatsen)" : d.type === "camera" ? "bekijken" : on ? "uitzetten" : "aanzetten";
    n.btn.setAttribute("aria-label", `${d.name}: ${verb}`);
    if (isLight || d.type === "switch") n.btn.setAttribute("aria-pressed", on ? "true" : "false"); else n.btn.removeAttribute("aria-pressed");
    n.gear.hidden = S.edit || !isLight || !on;
    // gloed
    const rgb = st.rgb || [255, 196, 110];
    n.glow.style.left = `${d.xPercent}%`; n.glow.style.top = `${d.yPercent}%`;
    n.glow.style.setProperty("--c", rgb.join(","));
    n.glow.style.setProperty("--o", String(0.35 + 0.65 * ((st.brightness ?? 100) / 100)));
    n.glow.classList.toggle("on", !!(isLight && on));
  }
}

function createMarker(d) {
  const btn = h("button", { type: "button", class: "marker-btn" }, svg(iconOf(d)));
  const label = h("span", { class: "marker-label" });
  const gear = h("button", { type: "button", class: "marker-gear", "aria-label": `${d.name}: dimmer en kleur`, onclick: (e) => { e.stopPropagation(); openLight(d); } }, svg("gear"));
  const marker = h("div", { class: "marker", "data-id": d.id }, h("div", { class: "marker-wrap" }, btn, gear), label);
  const glow = h("div", { class: "glow" });
  glowLayer.append(glow); markerLayer.append(marker);
  wire(d.id, btn, marker);
  const n = { marker, btn, label, glow, gear };
  nodes.set(d.id, n);
  return n;
}

const dev = (id) => S.config.devices.find((x) => x.id === id);

function wire(id, btn, marker) {
  let timer = null, long = false, moved = false, start = null;

  btn.addEventListener("contextmenu", (e) => e.preventDefault());

  btn.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    start = { x: e.clientX, y: e.clientY }; moved = false; long = false;
    if (S.edit) {
      btn.setPointerCapture(e.pointerId);
    } else if (dev(id)?.type === "light") {
      timer = setTimeout(() => { long = true; openLight(dev(id)); }, LONG_MS);
    }
  });

  btn.addEventListener("pointermove", (e) => {
    if (!start) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) { clearTimeout(timer); if (S.edit) moved = true; }
    if (S.edit && moved) {
      dragging = true; btn.classList.add("dragging");
      const r = plan.getBoundingClientRect();
      const d = dev(id);
      d.xPercent = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100));
      d.yPercent = Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100));
      marker.style.left = `${d.xPercent}%`; marker.style.top = `${d.yPercent}%`;
      const n = nodes.get(id); n.glow.style.left = marker.style.left; n.glow.style.top = marker.style.top;
    }
  });

  const end = () => {
    clearTimeout(timer); start = null;
    if (dragging) { dragging = false; btn.classList.remove("dragging"); saveConfig({ quiet: true }).then(() => toast("Positie opgeslagen")); }
  };
  btn.addEventListener("pointerup", end);
  btn.addEventListener("pointercancel", end);

  btn.addEventListener("click", () => {
    if (long) { long = false; return; }
    if (moved) { moved = false; return; }
    const d = dev(id);
    if (!d) return;
    if (S.edit) return openEditor(d);
    if (d.type === "camera") return openCamera(d);
    if (d.type === "light" || d.type === "switch") return toggle(d);
  });
}

export async function toggle(d) {
  const st = (S.states[d.id] = { ...stateOf(d) });
  const prev = st.on;
  st.on = !prev;
  emit();
  try {
    const r = await api.action(d.id, "toggle");
    if (r.state) S.states[d.id] = r.state;
  } catch (e) {
    st.on = prev; toast(e.message || "Schakelen mislukt", true);
  }
  emit();
  setTimeout(() => document.dispatchEvent(new Event("huis:refresh")), 700);
}
