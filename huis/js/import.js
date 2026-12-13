// Apparaten ophalen bij een hub (Home Assistant of publieke https-API) en per stuk of per groep koppelen.
import { $, h, toast } from "./dom.js";
import { S } from "./store.js";
import { api } from "./api.js";
import { persistConfig } from "./config.js";
import { TYPE_LABELS, INT_LABELS } from "./linked.js";

const MAX_LINKED = 100;
let found = null;           // { groups, devices }
const picked = new Set();   // device.key
let renderLinked = () => {};

const linkedKey = (d) => `${d.integration}|${d.entityId}`;
const existing = () => new Set((S.config.linked || []).filter((l) => l.entityId).map(linkedKey));
const isTaken = (d, taken) => Boolean(d.entityId) && taken.has(linkedKey(d));
const form = () => $("#imp-form");
const showErr = (msg) => { const e = $("#imp-error"); e.textContent = msg || ""; e.hidden = !msg; };

function visible(d, q) { return !q || `${d.name} ${d.entityId}`.toLowerCase().includes(q); }

function render() {
  if (!found) return;
  const q = $("#imp-search").value.trim().toLowerCase();
  const taken = existing();
  const box = $("#imp-groups");
  const sections = found.groups.map((g) => {
    const items = found.devices.filter((d) => d.group === g.id && visible(d, q));
    if (!items.length) return null;
    const free = items.filter((d) => !isTaken(d, taken));
    const on = free.filter((d) => picked.has(d.key)).length;
    const gcb = h("input", { type: "checkbox", "aria-label": `Alle apparaten in ${g.name}`, disabled: !free.length,
      onchange: (e) => { free.forEach((d) => (e.target.checked ? picked.add(d.key) : picked.delete(d.key))); render(); } });
    gcb.checked = free.length > 0 && on === free.length;
    gcb.indeterminate = on > 0 && on < free.length;
    return h("fieldset", { class: "imp-group" },
      h("legend", {}, h("label", { class: "imp-check" }, gcb, h("span", { class: "imp-gname", text: g.name }), h("span", { class: "imp-gcount", text: `${on}/${free.length}` }))),
      h("ul", { class: "imp-list" }, items.map((d) => {
        const dis = isTaken(d, taken);
        const cb = h("input", { type: "checkbox", disabled: dis, onchange: (e) => { e.target.checked ? picked.add(d.key) : picked.delete(d.key); render(); } });
        cb.checked = picked.has(d.key) && !dis;
        return h("li", {}, h("label", { class: "imp-check" }, cb,
          h("span", { class: "imp-dname" }, h("span", { class: "sess-name", text: d.name }),
            h("span", { class: "sess-meta", text: `${TYPE_LABELS[d.type] || d.type}${d.entityId ? ` · ${d.entityId}` : ""}${dis ? " · al gekoppeld" : ""}` }))));
      })));
  }).filter(Boolean);
  box.replaceChildren(...(sections.length ? sections : [h("p", { class: "muted", text: "Geen apparaten gevonden." })]));
  const total = picked.size;
  $("#imp-count").textContent = `${found.devices.length} gevonden · ${total} geselecteerd`;
  $("#imp-add").disabled = total === 0;
}

async function onFetch(e) {
  e.preventDefault();
  const f = form();
  showErr("");
  const source = f.source.value;
  const body = { source };
  if (source === "url") {
    body.url = f.url.value.trim(); body.token = f.token.value.trim();
    if (!body.url) { showErr("Vul een publieke https-URL in."); return; }
  }
  const btn = $("#imp-fetch");
  btn.disabled = true; btn.querySelector(".btn-label").textContent = "Ophalen…";
  try {
    found = await api.discover(body);
    picked.clear();
    $("#imp-search").value = "";
    $("#imp-result").hidden = false;
    render();
    if (!found.devices.length) showErr("De hub gaf geen bruikbare apparaten terug.");
  } catch (ex) { found = null; $("#imp-result").hidden = true; showErr(ex.message || "Ophalen mislukt."); }
  finally { btn.disabled = false; btn.querySelector(".btn-label").textContent = "Apparaten ophalen"; }
}

async function onAdd() {
  if (!found) return;
  const cur = S.config.linked || [];
  const taken = existing();
  const chosen = found.devices.filter((d) => picked.has(d.key) && !isTaken(d, taken));
  if (!chosen.length) return;
  if (cur.length + chosen.length > MAX_LINKED) { showErr(`Maximaal ${MAX_LINKED} gekoppelde apparaten (nu ${cur.length}, selectie ${chosen.length}).`); return; }
  showErr("");
  const add = chosen.map((d) => ({ id: `l-${crypto.randomUUID().slice(0, 12)}`, name: d.name, type: d.type, integration: d.integration, entityId: d.entityId, config: d.config || {} }));
  const btn = $("#imp-add");
  btn.disabled = true;
  try {
    // Bestaande koppelingen en geplaatste apparaten blijven ongewijzigd; alleen append.
    await persistConfig({ ...S.config, linked: [...cur, ...add] });
    toast(`${add.length} apparaat${add.length === 1 ? "" : "en"} gekoppeld`);
    picked.clear();
    renderLinked();
    render();
  } catch (ex) { showErr(ex.message || "Opslaan mislukt."); btn.disabled = picked.size === 0; }
}

export function initImport(rerender) {
  renderLinked = rerender;
  form().source.addEventListener("change", () => { $("#imp-url-fields").hidden = form().source.value !== "url"; });
  form().addEventListener("submit", onFetch);
  $("#imp-search").addEventListener("input", render);
  $("#imp-all").addEventListener("click", () => {
    if (!found) return;
    const taken = existing(), q = $("#imp-search").value.trim().toLowerCase();
    const list = found.devices.filter((d) => visible(d, q) && !isTaken(d, taken));
    const all = list.length > 0 && list.every((d) => picked.has(d.key));
    list.forEach((d) => (all ? picked.delete(d.key) : picked.add(d.key)));
    render();
  });
  $("#imp-add").addEventListener("click", onAdd);
}

export function resetImport() {
  found = null; picked.clear();
  $("#imp-result").hidden = true; showErr("");
  form().token.value = "";
}
