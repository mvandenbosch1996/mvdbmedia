// Bewerk-modus: apparaat toevoegen/wijzigen/verwijderen + plattegrond uploaden.
import { $, h, toast } from "./dom.js";
import { ICON_NAMES, ICON_LABELS, DEFAULT_ICON } from "./icons.js";
import { S, zone, emit } from "./store.js";
import { api } from "./api.js";
import { saveConfig } from "./config.js";
import { linkedLabel, CFG_KEYS } from "./linked.js";

let editing = null; // device-object of null (= nieuw)
const form = () => $("#dev-form");

export function initEditor() {
  const f = form();
  f.icon.replaceChildren(h("option", { value: "", text: "Standaard" }), ...ICON_NAMES.map((n) => h("option", { value: n, text: ICON_LABELS[n] })));
  f.type.addEventListener("change", () => { if (!editing) f.zoneId.value = ["solar", "washer"].includes(f.type.value) ? "" : zone().id; showExtras(); });
  f.linkedId.addEventListener("change", onPickLinked);
  f.addEventListener("submit", onSubmit);
  $("#dev-delete").addEventListener("click", onDelete);
  $("#add-device").addEventListener("click", () => openEditor(null));
  $("#upload-plan").addEventListener("click", () => $("#plan-file").click());
  $("#plan-file").addEventListener("change", onPlanFile);
  $("#delete-plan").addEventListener("click", onPlanDelete);
}

// Velden die uit een gekoppeld apparaat komen zijn vergrendeld zolang er een gekozen is.
const LOCKED = ["name", "type", "integration", "entityId", ...CFG_KEYS];
function lockFields(on) { for (const k of LOCKED) form()[k].disabled = on; }

function onPickLinked() {
  const f = form();
  const l = (S.config.linked || []).find((x) => x.id === f.linkedId.value);
  lockFields(!!l);
  if (!l) return;
  f.name.value = l.name; f.type.value = l.type; f.integration.value = l.integration; f.entityId.value = l.entityId || "";
  for (const k of CFG_KEYS) f[k].value = l.config?.[k] || "";
  if (!editing) f.zoneId.value = ["solar", "washer"].includes(l.type) ? "" : zone().id;
  showExtras();
}

function showExtras() {
  const t = form().type.value;
  document.querySelectorAll("#dev-form [data-for]").forEach((el) => { el.hidden = el.dataset.for !== t; });
}

export function openEditor(d) {
  editing = d;
  const f = form();
  f.zoneId.replaceChildren(h("option", { value: "", text: "— Statusbalk (geen plattegrond) —" }), ...S.config.zones.map((z) => h("option", { value: z.id, text: z.name })));
  const linked = S.config.linked || [];
  f.linkedId.replaceChildren(h("option", { value: "", text: "Demo of handmatig invullen" }), ...linked.map((l) => h("option", { value: l.id, text: linkedLabel(l) })));
  $("#dev-title").textContent = d ? "Apparaat wijzigen" : "Nieuw apparaat";
  $("#dev-delete").hidden = !d;
  $("#dev-error").hidden = true;
  const v = d || { name: "", type: "light", icon: "", zoneId: zone().id, integration: "mock", entityId: "", config: {} };
  f.name.value = v.name; f.type.value = v.type; f.icon.value = v.icon || ""; f.zoneId.value = v.zoneId;
  f.integration.value = v.integration; f.entityId.value = v.entityId;
  for (const k of ["todayEntityId", "remainingEntityId", "snapshotUrl", "unit"]) f[k].value = v.config?.[k] || "";
  f.linkedId.value = linked.some((l) => l.id === v.linkedId) ? v.linkedId : "";
  lockFields(!!f.linkedId.value);
  showExtras();
  $("#dev-dlg").showModal();
  f.name.focus();
}

async function onSubmit(e) {
  e.preventDefault();
  const f = form(), err = $("#dev-error");
  const name = f.name.value.trim();
  if (!name) { err.textContent = "Geef het apparaat een naam."; err.hidden = false; return; }
  const type = f.type.value;
  const config = {};
  for (const k of ["todayEntityId", "remainingEntityId", "snapshotUrl", "unit"]) if (f[k].value.trim() && f[k].closest("[data-for]")?.dataset.for === type) config[k] = f[k].value.trim();
  const linkedId = f.linkedId.value;
  const vals = { linkedId, name, type, icon: f.icon.value, zoneId: f.zoneId.value, integration: f.integration.value, entityId: f.entityId.value.trim(), config };
  if (editing) {
    const zoneChanged = vals.zoneId !== editing.zoneId;
    Object.assign(editing, vals);
    if (!linkedId) delete editing.linkedId;
    if (zoneChanged) { editing.xPercent = 50; editing.yPercent = 50; }
  } else {
    if (!linkedId) delete vals.linkedId;
    S.config.devices.push({ id: `d-${crypto.randomUUID().slice(0, 12)}`, xPercent: 50, yPercent: 50, ...vals });
  }
  $("#dev-dlg").close();
  emit();
  await saveConfig();
  document.dispatchEvent(new Event("huis:refresh"));
}

async function onDelete() {
  if (!editing || !confirm(`'${editing.name}' verwijderen?`)) return;
  S.config.devices = S.config.devices.filter((d) => d !== editing);
  $("#dev-dlg").close();
  emit();
  await saveConfig();
}

// Afbeelding verkleinen (max 2000px) naar WebP voor snel laden en KV-limiet.
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  let blob = await new Promise((r) => c.toBlob(r, "image/webp", 0.86));
  if (!blob || blob.type !== "image/webp") blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.86));
  return blob;
}

async function onPlanFile(e) {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    toast("Plattegrond uploaden…");
    const z = zone();
    const r = await api.uploadPlan(z.id, await shrink(file));
    z.floorplanImageUrl = r.floorplanImageUrl;
    emit(); toast("Plattegrond opgeslagen");
  } catch (err) { toast(err.message || "Upload mislukt", true); }
}

async function onPlanDelete() {
  if (!confirm("Plattegrond van deze zone verwijderen?")) return;
  try { await api.deletePlan(zone().id); zone().floorplanImageUrl = ""; emit(); toast("Verwijderd"); } catch (err) { toast(err.message, true); }
}
