// Gedeelde helpers voor de beheerpagina's: menu, api, opmaak, meldingen en uitloggen.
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

  const kpi = (label, waarde, sub, klasse, href, kleur) =>
    `<${href ? `a href="${href}"` : "div"} class="kpi${kleur ? " k-" + kleur : ""}"><div class="kpi-label">${esc(label)}</div>` +
    `<div class="kpi-waarde ${klasse || ""}">${esc(waarde)}</div><div class="kpi-sub">${esc(sub)}</div></${href ? "a" : "div"}>`;

  // Totaal incl. btw van een factuur of offerte. Synced met bereken() in admin/js/factuur.js: bij wijziging beide bijwerken.
  function docTotaal(doc) {
    const subtotaal = (doc.regels || []).reduce((s, r) => s + ((Number(r.aantal) || 0) * (Number(r.stukprijs) || 0)), 0);
    const korting = doc.korting || { type: "geen", waarde: 0 };
    let kortingBedrag = 0;
    if (korting.type === "bedrag") kortingBedrag = Number(korting.waarde) || 0;
    else if (korting.type === "percentage") kortingBedrag = subtotaal * (Number(korting.waarde) || 0) / 100;
    const na = Math.max(0, subtotaal - Math.min(kortingBedrag, subtotaal));
    return na + (doc.btwVerlegd ? 0 : na * ((doc.btwTarief ?? 21) / 100));
  }
  const docLink = (nummer) => "/admin/factuur?doc=" + encodeURIComponent(nummer);
  const docKlant = (d) => d.klant?.bedrijf || d.klant?.contact || d.klant?.email || "—";

  // ---------- pictogrammen en menu ----------
  const ICONEN = {
    dashboard: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    document: '<path d="M6 2h9l4 4v16H6zM9 11h7M9 15h7"/>',
    boekhouding: '<path d="M5 20V10M11 20V4M17 20v-7M22 20H2"/>',
    poot: '<circle cx="5.5" cy="11" r="1.7"/><circle cx="9.7" cy="6.2" r="1.7"/><circle cx="14.3" cy="6.2" r="1.7"/><circle cx="18.5" cy="11" r="1.7"/><path d="M12 12c-2.800 0-5.300 3-4.400 5.700.7 1.900 2.600 1.300 4.400 1.300s3.700.6 4.400-1.300C17.300 15 14.800 12 12 12z"/>',
    portemonnee: '<path d="M17 7V4H5a2 2 0 0 0 0 4h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6M16 14h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    klok: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    vink: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    potlood: '<path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/>',
    kruis: '<path d="M6 6l12 12M18 6L6 18"/>',
  };
  const icoon = (naam) => `<svg class="icoon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONEN[naam]}</svg>`;

  // Het menu staat alleen hier; elke pagina heeft een lege <header id="zijbalk" data-pagina="...">.
  const MENU = [
    ["dashboard", "/admin/", "Dashboard", "dashboard", "oranje"],
    ["facturen", "/admin/facturen/", "Facturen", "document", "geel"],
    ["boekhouding", "/admin/boekhouding/", "Boekhouding", "boekhouding", "mint"],
    ["dagopvang", "/admin/dagopvang/", "Dagopvang", "poot", "blauw"],
    ["vaste-lasten", "/admin/vaste-lasten/", "Vaste lasten", "portemonnee", "koraal"],
  ];
  const balk = $("zijbalk");
  balk.innerHTML =
    '<div class="logo">MVDB<span>media</span></div><nav class="hoofdnav" aria-label="Beheer">' +
    MENU.map(([id, href, naam, ico, kleur]) =>
      `<a class="k-${kleur}" href="${href}"${id === balk.dataset.pagina ? ' aria-current="page"' : ""}><span class="navicoon">${icoon(ico)}</span>${naam}</a>`).join("") +
    '</nav><div class="balkacties"><a class="btn btn-oranje" href="/admin/factuur/?nieuw=1">Nieuw document</a>' +
    '<button class="btn btn-ghost" id="logout-knop" type="button">Uitloggen</button></div>';

  $("logout-knop").addEventListener("click", async () => {
    await fetch("/api/logout", { method: "POST" });
    location.href = "/admin/login/";
  });

  window.Beheer = { $, esc, euro, datumNl, vandaag, toon, verzoek, stuur, probeer, zetHtml, kpi, icoon, docTotaal, docLink, docKlant };
})();
