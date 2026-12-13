// Opstart: sessiecheck, login, tabs, polling, bewerk-modus.
import { $, $$, h, toast } from "./dom.js";
import { svg } from "./icons.js";
import { api } from "./api.js";
import { S, subscribe, emit, zone } from "./store.js";
import { renderMap } from "./map.js";
import { renderPanel } from "./panel.js";
import { initDialogs, initLightDialog } from "./dialogs.js";
import { initEditor } from "./editor.js";
import { initSettings, guessName } from "./settings.js";
import { initLinked } from "./linked.js";

const POLL_MS = 10000;
let pollTimer = null, started = false;

$$("[data-icon]").forEach((el) => el.prepend(svg(el.dataset.icon)));
initDialogs(); initLightDialog(); initEditor(); initSettings(); initLinked();

// ---- weergave ----
function renderTabs() {
  const tabs = $("#tabs");
  tabs.replaceChildren(...S.config.zones.map((z) => h("button", {
    type: "button", role: "tab", class: "tab", id: `tab-${z.id}`, "data-zone": z.id,
    "aria-selected": String(z.id === zone().id), tabindex: z.id === zone().id ? "0" : "-1",
    "aria-controls": "plan-shell", text: z.name,
  })));
}
function render() {
  $("#edit-toggle").setAttribute("aria-pressed", String(S.edit));
  $("#edit-toggle .btn-label").textContent = S.edit ? "Klaar met beheren" : "Indeling & apparaten beheren";
  $("#toolbar").hidden = !S.edit; $("#edit-hint").hidden = !S.edit;
  const z = zone();
  $("#upload-plan .btn-label").textContent = z.floorplanImageUrl ? "Plattegrond vervangen" : "Plattegrond uploaden";
  $("#delete-plan").hidden = !z.floorplanImageUrl;
  $$("#tabs .tab").forEach((t) => { const on = t.dataset.zone === z.id; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1; });
  $("#plan-shell").setAttribute("role", "tabpanel"); $("#plan-shell").setAttribute("aria-labelledby", `tab-${z.id}`);
  renderMap(); renderPanel();
}
subscribe(render);

$("#tabs").addEventListener("click", (e) => { const t = e.target.closest(".tab"); if (t) { S.zoneId = t.dataset.zone; emit(); } });
$("#tabs").addEventListener("keydown", (e) => {
  const tabs = $$("#tabs .tab"), i = tabs.findIndex((t) => t === document.activeElement);
  if (i < 0 || !["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
  e.preventDefault();
  const n = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  S.zoneId = tabs[n].dataset.zone; emit(); $(`#tab-${S.zoneId}`).focus();
});
$("#edit-toggle").addEventListener("click", () => { S.edit = !S.edit; emit(); });

// ---- state-polling ----
async function refreshState() {
  try {
    const r = await api.state();
    S.states = r.states; S.haConfigured = r.haConfigured; emit();
  } catch (e) { if (e.status !== 401) toast("Status ophalen mislukt", true); }
}
function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(() => { if (!document.hidden) refreshState(); }, POLL_MS);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && started) refreshState(); });
document.addEventListener("huis:refresh", () => started && refreshState());

// ---- auth ----
function showLogin() {
  started = false; clearInterval(pollTimer);
  $("#app").hidden = true; $("#top-actions").hidden = true; $("#login").hidden = false;
  S.edit = false;
  $("#devname").value ||= guessName();
  $("#pw").value = "";
  $("#pw").focus();
}
async function startApp() {
  S.config = await api.config();
  S.zoneId = S.config.zones[0]?.id;
  $("#login").hidden = true; $("#app").hidden = false; $("#top-actions").hidden = false;
  renderTabs(); emit();
  started = true;
  await refreshState();
  startPolling();
}
document.addEventListener("huis:auth", showLogin);

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#login-error"), btn = $("#login-submit");
  err.hidden = true;
  if (!$("#pw").value) { err.textContent = "Vul je wachtwoord in."; err.hidden = false; return; }
  btn.disabled = true;
  try {
    await api.login($("#pw").value, $("#devname").value);
    $("#pw").value = "";
    await startApp();
  } catch (ex) { err.textContent = ex.message; err.hidden = false; }
  btn.disabled = false;
});

(async () => {
  try { await api.session(); await startApp(); } catch { showLogin(); }
})();
