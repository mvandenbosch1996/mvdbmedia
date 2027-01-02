// Zoeken en filteren in de lijst met facturen en offertes. Leest alleen.
// Browser: window.FacturenData. Node: require() (zie scripts/test-admin.mjs).
(function (root) {
  "use strict";

  const plat = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const nl = new Intl.NumberFormat("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // "1.208,79", "1208,79" en "1208.79" zijn allemaal hetzelfde bedrag.
  const bedragen = (n) => { const p = (Number(n) || 0).toFixed(2); return [nl.format(Number(p)), p, p.replace(".", ",")]; };

  function datums(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return [iso];
    const [, j, mnd, d] = m;
    const dag = new Date(iso + "T00:00:00");
    const maand = (stijl) => `${Number(d)} ${dag.toLocaleDateString("nl-NL", { month: stijl })} ${j}`;
    return [iso, `${d}-${mnd}-${j}`, `${Number(d)}-${Number(mnd)}-${j}`, maand("long"), maand("short")];
  }

  function zoekTekst(d, totaalVan) {
    const k = d.klant || {};
    return plat([
      d.nummer, d.type, d.referentie, d.omgezet_naar, d.type === "offerte" && !d.omgezet_naar ? "open" : "",
      k.bedrijf, k.contact, k.email, k.adres, k.postcodePlaats, k.kvkBtw,
      ...(d.regels || []).map((r) => r.omschrijving), ...datums(d.datum), ...bedragen(totaalVan(d)),
    ].join("|"));
  }

  // Elk woord moet ergens in het document voorkomen; volgorde, hoofdletters en accenten maken niet uit.
  function zoek(docs, { soort = "alle", tekst = "", totaalVan }) {
    const woorden = plat(tekst).replace(/€/g, " ").split(/\s+/).filter(Boolean);
    return docs.filter((d) => {
      if (soort !== "alle" && d.type !== soort) return false;
      if (!woorden.length) return true;
      const t = zoekTekst(d, totaalVan);
      return woorden.every((w) => t.includes(w));
    });
  }

  const api = { zoek };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FacturenData = api;
})(typeof self !== "undefined" ? self : this);
