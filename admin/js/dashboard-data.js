// Pure hulpfuncties voor het dashboard: welk jaar tonen, btw-potje, aandachtspunten en weekplanning.
// Leest alleen; rekenregels blijven in belasting.js en boek-tools.js.
// Browser: window.DashboardData. Node: require() (zie scripts/test-admin.mjs).
(function (root) {
  "use strict";

  const node = typeof module === "object" && module.exports;
  const B = node ? require("./belasting.js") : root.Belasting;
  const T = node ? require("./boek-tools.js") : root.BoekTools;

  const DAG = 86400000;
  const plusDagen = (iso, n) => new Date(Date.parse(iso) + n * DAG).toISOString().slice(0, 10);
  const dagenTot = (van, tot) => Math.round((Date.parse(tot) - Date.parse(van)) / DAG);
  const heeftData = (boek) => B.berekenJaar(boek).kwartalen.some((k) => k.aantalOmzet + k.aantalKosten > 0 || k.aangegeven);

  // Laatste dag van een kwartaal.
  const kwartaalEinde = (jaar, q) => new Date(Date.UTC(jaar, q * 3, 0)).toISOString().slice(0, 10);

  // Het lopende jaar, of het vorige zolang er in het lopende jaar nog niets geboekt is.
  function standaardJaar(boeken, nu) {
    const jaar = Number(nu.slice(0, 4));
    if (boeken[jaar] && heeftData(boeken[jaar])) return jaar;
    return boeken[jaar - 1] && heeftData(boeken[jaar - 1]) ? jaar - 1 : Math.max(2026, jaar);
  }

  // Kwartalen over alle geladen jaren, oud naar nieuw. moet = aangifte over een afgelopen kwartaal is nog niet ingediend
  // (ook zonder omzet moet die de deur uit).
  function btwPot(boeken, nu) {
    const kwartalen = [];
    let teBetalen = 0, terug = 0;
    for (const jaar of Object.keys(boeken).map(Number).sort()) {
      const boek = boeken[jaar];
      const r = T.btwReservering(B.berekenJaar(boek), boek.aangiften, jaar);
      teBetalen += Math.round(r.teBetalen * 100);
      terug += Math.round(r.terugTeKrijgen * 100);
      const start = String(boek.instellingen?.startdatum || "");
      for (const k of r.kwartalen) {
        const einde = kwartaalEinde(jaar, k.kwartaal);
        const afgelopen = einde < nu;
        const moet = k.status === "open" && afgelopen && einde >= start;
        if (k.heeftData || moet) kwartalen.push({ ...k, jaar, afgelopen, moet });
      }
    }
    return { teBetalen: teBetalen / 100, terug: terug / 100, kwartalen };
  }

  // Wat er met een kwartaal moet gebeuren: "aangeven", "betalen" of "" (niets, loopt nog of geld terug).
  const btwActie = (k) => (k.moet ? "aangeven" : k.status === "ingediend" && k.openstaand && k.saldo > 0 ? "betalen" : "");

  // Wat nu aandacht vraagt, dringendste eerst. Een bron die nog niet geladen is, wordt overgeslagen.
  // Uitkomst: { soort, laat, datum, bedrag, ... }; de teksten maakt dashboard.js.
  function aandacht({ pot, opvang, docs, todos, totaalVan }, nu) {
    const uit = [];
    const eerste = opvang?.eerstvolgende;
    if (eerste) uit.push({ soort: "opvang", laat: eerste.status === "te_laat", datum: eerste.vervaldatum, bedrag: opvang.bedrag, aantal: opvang.aantal, post: eerste });
    for (const k of pot?.kwartalen || []) {
      const actie = btwActie(k);
      if (actie) uit.push({ soort: actie === "aangeven" ? "aangifte" : "btw-betalen", laat: k.deadline < nu, datum: k.deadline, bedrag: k.saldo, jaar: k.jaar, kwartaal: k.kwartaal });
    }
    const laat = (todos || []).filter((t) => !t.klaar && t.deadline && t.deadline < nu).sort((a, b) => a.deadline.localeCompare(b.deadline));
    if (laat.length) uit.push({ soort: "taken", laat: true, datum: laat[0].deadline, aantal: laat.length, tekst: laat[0].tekst });
    uit.sort((a, b) => Number(b.laat) - Number(a.laat) || a.datum.localeCompare(b.datum));
    // Open offertes hebben geen harde datum en staan daarom onderaan.
    const open = (docs || []).filter((d) => d.type === "offerte" && !d.omgezet_naar);
    if (open.length) uit.push({ soort: "offertes", laat: false, datum: open.map((d) => String(d.datum || "")).filter(Boolean).sort()[0] || "", aantal: open.length, bedrag: open.reduce((s, d) => s + totaalVan(d), 0) });
    return uit;
  }

  // Zeven dagen vanaf vandaag plus alles daarna. Dagelijkse opvang staat alleen in de week, anders verdringt die de afspraken.
  function planning(agenda, lasten, nu) {
    const einde = plusDagen(nu, 6);
    const items = agenda.filter((e) => e.datum >= nu);
    for (const x of lasten) {
      if (x.volgende && x.volgende >= nu && x.volgende <= einde) items.push({ id: `last-${x.id}`, soort: x.type === "inkomst" ? "inkomst" : "last", titel: x.naam, datum: x.volgende, bedrag: x.bedrag });
    }
    const groepeer = (lijst) => {
      const per = new Map();
      for (const e of lijst) per.set(e.datum, [...(per.get(e.datum) || []), e]);
      return [...per].sort(([a], [b]) => a.localeCompare(b)).map(([datum, rijen]) => ({ datum, items: rijen }));
    };
    return {
      dagen: Array.from({ length: 7 }, (_, i) => plusDagen(nu, i)),
      week: groepeer(items.filter((e) => e.datum <= einde)),
      later: groepeer(items.filter((e) => e.datum > einde && e.soort !== "opvang")),
    };
  }

  const api = { plusDagen, dagenTot, standaardJaar, btwPot, btwActie, aandacht, planning };
  if (node) module.exports = api;
  else root.DashboardData = api;
})(typeof self !== "undefined" ? self : this);
