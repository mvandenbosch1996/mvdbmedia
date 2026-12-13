// Camera-modal en lamp-popup (dimmer + kleur).
import { $, $$, h, toast } from "./dom.js";
import { S, stateOf, emit } from "./store.js";
import { api } from "./api.js";

// sluitknoppen + klik op achtergrond (voor alle <dialog>s)
export function initDialogs() {
  for (const dlg of $$("dialog")) {
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    $$("[data-close]", dlg).forEach((b) => b.addEventListener("click", () => dlg.close()));
  }
}

// ---- camera ----
let camTimer;
export function openCamera(d) {
  const dlg = $("#cam-dlg"), img = $("#cam-img");
  $("#cam-title").textContent = d.name;
  const st = stateOf(d);
  $("#cam-note").textContent = st.source === "mock" || d.integration === "mock" ? "Demo — koppel een snapshotUrl of Home Assistant-camera" : "";
  const load = () => { img.src = `/api/huis/camera?id=${encodeURIComponent(d.id)}&t=${Date.now()}`; };
  load();
  clearInterval(camTimer);
  camTimer = setInterval(load, 3000);
  dlg.addEventListener("close", () => { clearInterval(camTimer); img.removeAttribute("src"); }, { once: true });
  dlg.showModal();
}

// ---- lamp ----
const SWATCHES = [["Warm wit", [255, 196, 110]], ["Neutraal", [255, 236, 215]], ["Koel wit", [200, 225, 255]], ["Roze", [255, 120, 180]], ["Groen", [110, 230, 150]], ["Blauw", [90, 140, 255]]];
let lightDev = null, sendTimer;

export function openLight(d) {
  lightDev = d;
  const dlg = $("#light-dlg");
  $("#light-title").textContent = d.name;
  syncLight();
  const box = $("#light-swatches");
  box.replaceChildren(...SWATCHES.map(([name, rgb]) => h("button", {
    type: "button", class: "swatch", "aria-label": name, title: name, "aria-pressed": "false", "data-rgb": rgb.join(","),
    style: `--sw:rgb(${rgb.join(",")})`, onclick: () => setLight({ rgb }),
  })));
  markSwatch();
  dlg.showModal();
}

function syncLight() {
  const st = stateOf(lightDev);
  $("#light-bri").value = st.brightness ?? 100;
  $("#light-bri-out").textContent = `${st.brightness ?? 100}%`;
  $("#light-power .btn-label").textContent = st.on ? "Uitzetten" : "Aanzetten";
}
function markSwatch() {
  const cur = (stateOf(lightDev).rgb || []).join(",");
  $$(".swatch").forEach((s) => s.setAttribute("aria-pressed", String(s.dataset.rgb === cur)));
}

async function setLight(params) {
  const d = lightDev; if (!d) return;
  const st = (S.states[d.id] = { ...stateOf(d), on: true });
  if (params.brightness != null) st.brightness = params.brightness;
  if (params.rgb) st.rgb = params.rgb;
  emit(); syncLight(); markSwatch();
  clearTimeout(sendTimer);
  sendTimer = setTimeout(async () => {
    try { await api.action(d.id, "set", params); } catch (e) { toast(e.message || "Mislukt", true); }
    setTimeout(() => document.dispatchEvent(new Event("huis:refresh")), 700);
  }, 150);
}

export function initLightDialog() {
  $("#light-bri").addEventListener("input", (e) => { $("#light-bri-out").textContent = `${e.target.value}%`; });
  $("#light-bri").addEventListener("change", (e) => setLight({ brightness: Number(e.target.value) }));
  $("#light-power").addEventListener("click", async () => {
    const d = lightDev, on = !stateOf(d).on;
    S.states[d.id] = { ...stateOf(d), on }; emit(); syncLight();
    try { await api.action(d.id, on ? "turn_on" : "turn_off"); } catch (e) { toast(e.message || "Mislukt", true); }
  });
}
