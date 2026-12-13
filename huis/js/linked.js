// Gekoppelde apparaten: vooraf koppelen (naam, type, bron, entityId of publieke https-URL), opgeslagen in de config (HUIS_KV).
import { $, h, toast } from "./dom.js";
import { S } from "./store.js";
import { persistConfig } from "./config.js";
import { initImport, resetImport } from "./import.js";

export const TYPE_LABELS = { light: "Lamp", camera: "Camera", solar: "Zonnepanelen", washer: "Wasmachine", switch: "Schakelaar", sensor: "Sensor" };
export const INT_LABELS = { mock: "Demo", home_assistant: "Home Assistant", tuya: "Tuya", smartthings: "SmartThings" };
export const CFG_KEYS = ["todayEntityId", "remainingEntityId", "snapshotUrl", "unit"];
export const linkedLabel = (l) => `${l.name} · ${TYPE_LABELS[l.type] || l.type} · ${INT_LABELS[l.integration] || l.integration}`;

let editingId = null;
const form = () => $("#link-form");

function showExtras() {
  const t = form().type.value;
  document.querySelectorAll("#link-form [data-for]").forEach((el) => { el.hidden = el.dataset.for !== t; });
}

function reset(l = null) {
  const f = form();
  editingId = l?.id || null;
  f.name.value = l?.name || ""; f.type.value = l?.type || "light"; f.integration.value = l?.integration || "mock"; f.entityId.value = l?.entityId || "";
  for (const k of CFG_KEYS) f[k].value = l?.config?.[k] || "";
  $("#link-error").hidden = true;
  $("#link-form-title").textContent = l ? `Wijzig: ${l.name}` : "Nieuw gekoppeld apparaat";
  $("#link-submit .btn-label").textContent = l ? "Wijziging opslaan" : "Koppeling toevoegen";
  $("#link-cancel").hidden = !l;
  showExtras();
}

export function renderList() {
  const list = S.config.linked || [];
  $("#linked-empty").hidden = list.length > 0;
  $("#linked-list").replaceChildren(...list.map((l) => {
    const target = l.config?.snapshotUrl || l.entityId || "geen entity-ID";
    return h("li", {},
      h("div", {}, h("div", { class: "sess-name", text: l.name }), h("div", { class: "sess-meta", text: `${TYPE_LABELS[l.type] || l.type} · ${INT_LABELS[l.integration] || l.integration} · ${target}` })),
      h("div", { class: "li-actions" },
        h("button", { type: "button", class: "btn btn--ghost", "aria-label": `${l.name} wijzigen`, onclick: () => { reset(l); form().name.focus(); } }, h("span", { class: "btn-label", text: "Wijzigen" })),
        h("button", { type: "button", class: "btn btn--danger", "aria-label": `${l.name} verwijderen`, onclick: () => remove(l) }, h("span", { class: "btn-label", text: "Verwijderen" }))));
  }));
}

export function openLinked() {
  reset();
  resetImport();
  renderList();
  $("#link-dlg").showModal();
}

async function save(linked) {
  await persistConfig({ ...S.config, linked });
  renderList();
}

async function onSubmit(e) {
  e.preventDefault();
  const f = form(), err = $("#link-error");
  err.hidden = true;
  const name = f.name.value.trim();
  if (!name) { err.textContent = "Geef het apparaat een naam."; err.hidden = false; return; }
  const type = f.type.value;
  const config = {};
  for (const k of CFG_KEYS) if (f[k].value.trim() && f[k].closest("[data-for]")?.dataset.for === type) config[k] = f[k].value.trim();
  const entityId = f.entityId.value.trim();
  if (f.integration.value !== "mock" && !entityId && !config.snapshotUrl) { err.textContent = "Geef een entity-ID of een publieke https-URL op."; err.hidden = false; return; }
  const item = { id: editingId || `l-${crypto.randomUUID().slice(0, 12)}`, name, type, integration: f.integration.value, entityId, config };
  const cur = S.config.linked || [];
  const next = editingId ? cur.map((l) => (l.id === editingId ? item : l)) : [...cur, item];
  try {
    await save(next);
    toast(editingId ? "Koppeling bijgewerkt" : "Apparaat gekoppeld");
    reset();
  } catch (ex) { err.textContent = ex.message || "Opslaan mislukt"; err.hidden = false; }
}

async function remove(l) {
  if (!confirm(`Koppeling '${l.name}' verwijderen? Al geplaatste apparaten blijven staan.`)) return;
  try { await save((S.config.linked || []).filter((x) => x.id !== l.id)); if (editingId === l.id) reset(); toast("Koppeling verwijderd"); }
  catch (ex) { toast(ex.message || "Verwijderen mislukt", true); }
}

export function initLinked() {
  $("#linked-btn").addEventListener("click", openLinked);
  form().addEventListener("submit", onSubmit);
  form().type.addEventListener("change", showExtras);
  $("#link-cancel").addEventListener("click", () => reset());
  initImport(renderList);
}
