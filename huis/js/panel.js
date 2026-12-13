// Status-paneel: zonnepanelen, wasmachine en losse (zone-loze) apparaten.
import { $, h } from "./dom.js";
import { svg, iconOf } from "./icons.js";
import { S, stateOf } from "./store.js";
import { toggle } from "./map.js";

const fmtPower = (w) => (w == null ? ["–", ""] : w >= 1000 ? [(w / 1000).toFixed(2).replace(".", ","), "kW"] : [String(Math.round(w)), "W"]);
const fmtTime = (m) => (m == null ? "" : m >= 60 ? `${Math.floor(m / 60)} u ${m % 60} min` : `${m} min`);
const WASH = { running: ["Bezig", "badge--run"], done: ["Klaar", "badge--done"], idle: ["Uit", ""], unavailable: ["Niet bereikbaar", ""] };

function card(d, cls, ...body) {
  return h("article", { class: `stat ${cls}`, "aria-label": d.name }, h("div", { class: "stat-head" }, svg(iconOf(d)), h("span", { text: d.name })), ...body);
}

function solar(d, st) {
  const [v, u] = fmtPower(st.powerW);
  return card(d, "stat--solar",
    h("div", { class: "stat-big" }, v, h("small", { text: u })),
    h("p", { class: "stat-sub", text: st.todayKwh != null ? `Vandaag ${String(st.todayKwh).replace(".", ",")} kWh` : "Live opwek" }));
}
function washer(d, st) {
  const [label, cls] = WASH[st.status] || ["–", ""];
  return card(d, "",
    h("div", { class: "stat-big" }, h("span", { class: `badge ${cls}`, text: label })),
    h("p", { class: "stat-sub", text: st.status === "running" && st.remainingMin != null ? `Nog ${fmtTime(st.remainingMin)}` : st.rawStatus && st.status !== "idle" ? st.rawStatus : " " }));
}
function sensor(d, st) {
  return card(d, "", h("div", { class: "stat-big" }, st.value ?? "–", h("small", { text: st.unit || "" })));
}
function sw(d, st) {
  return card(d, "", h("p", { class: "stat-sub", text: st.on ? "Aan" : "Uit" }),
    h("button", { type: "button", class: "btn mini-toggle", "aria-pressed": String(!!st.on), onclick: () => toggle(d) }, h("span", { class: "btn-label", text: st.on ? "Uitzetten" : "Aanzetten" })));
}

export function renderPanel() {
  const root = $("#panel");
  const items = S.config.devices.filter((d) => d.type === "solar" || d.type === "washer" || (!d.zoneId && (d.type === "sensor" || d.type === "switch")));
  const cards = items.map((d) => {
    const st = stateOf(d);
    return ({ solar, washer, sensor, switch: sw })[d.type](d, st);
  });
  if (!cards.length) cards.push(h("div", { class: "stat stat-empty", text: "Geen statusapparaten. Voeg zonnepanelen of een wasmachine toe via de beheerstand." }));
  const demo = S.config.devices.some((d) => d.integration === "mock" || !S.haConfigured);
  if (demo) cards.push(h("p", { class: "demo-note", text: "Demo-waarden voor apparaten zonder koppeling" }));
  root.replaceChildren(...cards);
}
