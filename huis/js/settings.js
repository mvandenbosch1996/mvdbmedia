// Instellingen: ingelogde apparaten bekijken en intrekken.
import { $, h, toast, fmtDate } from "./dom.js";
import { api } from "./api.js";

function uaLabel(ua = "") {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Onbekend";
  const br = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return br ? `${os} · ${br}` : os;
}
export const guessName = () => uaLabel(navigator.userAgent);

export async function openSettings() {
  $("#set-dlg").showModal();
  await refresh();
}

async function refresh() {
  const ul = $("#sessions");
  try {
    const { devices } = await api.devices();
    ul.replaceChildren(...devices.map((d) => h("li", {},
      h("div", {}, h("div", { class: "sess-name", text: d.name + (d.current ? " (dit apparaat)" : "") }),
        h("div", { class: "sess-meta", text: `${uaLabel(d.userAgent)} · ingelogd ${fmtDate(d.createdAt)} · laatst actief ${fmtDate(d.lastActive)}` })),
      h("button", { type: "button", class: "btn btn--danger", "aria-label": `Apparaat ${d.name} intrekken`, onclick: () => revoke(d) }, h("span", { class: "btn-label", text: "Intrekken" })))));
  } catch (e) { toast(e.message, true); }
}

async function revoke(d) {
  if (!confirm(d.current ? "Dit apparaat intrekken? Je wordt uitgelogd." : `'${d.name}' intrekken?`)) return;
  try {
    const r = await api.revoke(d.id);
    if (r.loggedOut) return document.dispatchEvent(new Event("huis:auth"));
    toast("Apparaat ingetrokken"); refresh();
  } catch (e) { toast(e.message, true); }
}

export function initSettings() {
  $("#settings-btn").addEventListener("click", openSettings);
  $("#logout").addEventListener("click", async () => { try { await api.logout(); } catch {} $("#set-dlg").close(); document.dispatchEvent(new Event("huis:auth")); });
}
