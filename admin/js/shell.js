// Gedeelde helpers voor de nieuwe beheerpagina's: api, opmaak, meldingen en uitloggen.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const fmt = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });
  const euro = (n) => fmt.format(Number(n) || 0);
  const datumNl = (iso, opties) => (iso ? new Date(iso + "T00:00:00").toLocaleDateString("nl-NL", opties || { day: "numeric", month: "short", year: "numeric" }) : "");
  const vandaag = () => { const nu = new Date(); return new Date(nu.getTime() - nu.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

  let timer;
  function toon(tekst, soort) {
    const m = $("melding");
    m.textContent = tekst;
    m.className = "melding " + (soort || "");
    m.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { m.hidden = true; }, soort === "fout" ? 8000 : 3000);
  }

  async function verzoek(url, opties) {
    const res = await fetch(url, opties);
    if (res.status === 401) { location.href = "/admin/login/"; throw new Error("Niet ingelogd."); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Er ging iets mis.");
    return data;
  }

  // Mutaties na elkaar: de opslag is één document per module, dus nooit twee schrijfacties tegelijk.
  let rij = Promise.resolve();
  function stuur(url, body) {
    const volgende = rij.then(() => verzoek(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
    rij = volgende.catch(() => {});
    return volgende;
  }

  // Voert fn uit en toont een fout als melding. Geeft true bij succes.
  async function probeer(fn) {
    try { await fn(); return true; } catch (e) { toon(e.message || "Er ging iets mis.", "fout"); return false; }
  }

  // Vervangt de inhoud en zet de toetsenbordfocus terug op hetzelfde element (data-f).
  function zetHtml(el, html) {
    const actief = el.contains(document.activeElement) ? document.activeElement.dataset.f : null;
    el.innerHTML = html;
    if (actief) el.querySelector(`[data-f="${CSS.escape(actief)}"]`)?.focus();
  }

  const kpi = (label, waarde, sub, klasse, href) =>
    `<${href ? `a href="${href}"` : "div"} class="kpi"><div class="kpi-label">${esc(label)}</div>` +
    `<div class="kpi-waarde ${klasse || ""}">${esc(waarde)}</div><div class="kpi-sub">${esc(sub)}</div></${href ? "a" : "div"}>`;

  $("logout-knop").addEventListener("click", async () => {
    await fetch("/api/logout", { method: "POST" });
    location.href = "/admin/login/";
  });

  window.Beheer = { $, esc, euro, datumNl, vandaag, toon, verzoek, stuur, probeer, zetHtml, kpi };
})();
