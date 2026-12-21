// Pure hulpfuncties voor het boekhouding-dashboard: zoeken/filteren, btw-reservering,
// periodevergelijking en CSV-export. Browser: window.BoekTools. Node: require() (zie scripts/test-belasting.mjs).
// Rekenregels zelf (btw per kwartaal, jaartotalen) blijven in belasting.js.
(function (root) {
  "use strict";

  const B = typeof module === "object" && module.exports ? require("./belasting.js") : root.Belasting;

  const MAAND_NAMEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
  const MAAND_KORT = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

  const cent = (euro) => Math.round((Number(euro) || 0) * 100);
  const euro = (c) => Math.round(c) / 100;
  const heeftTekst = (v) => typeof v === "string" && v !== "";

  // ---------- bijlage / filters ----------
  // Kosten: bijlage = geüploade bon of factuur. Omzet: bijlage = geüploade factuur óf een factuur uit de factuurgenerator (bron).
  function heeftBijlage(tabel, r) {
    return heeftTekst(r && r.factuur_url) || (tabel === "omzet" && heeftTekst(r && r.bron));
  }

  const OMZET_TYPES = [
    { sleutel: "", label: "Alle soorten" },
    { sleutel: "btw", label: "Met btw (9% / 21%)" },
    { sleutel: "nul", label: "0% / vrijgesteld" },
    { sleutel: "verlegd", label: "Btw verlegd" },
    { sleutel: "factuur", label: "Uit factuurgenerator" },
    { sleutel: "handmatig", label: "Handmatig ingevoerd" },
  ];
  const KOSTEN_TYPES = [
    { sleutel: "", label: "Alle soorten" },
    { sleutel: "btw", label: "Met btw (voorbelasting)" },
    { sleutel: "verlegd", label: "Btw verlegd" },
    { sleutel: "nul", label: "0% / vrijgesteld" },
    { sleutel: "bon", label: "Met bon of factuur" },
  ];

  function matchType(tabel, r, sleutel) {
    if (!sleutel) return true;
    if (tabel === "omzet") {
      const t = Number(r.tarief) || 0;
      const verlegd = t === 0 && /verlegd/i.test(r.omschrijving || "");
      if (sleutel === "btw") return t > 0;
      if (sleutel === "nul") return t === 0;
      if (sleutel === "verlegd") return verlegd;
      if (sleutel === "factuur") return heeftTekst(r.bron);
      if (sleutel === "handmatig") return !heeftTekst(r.bron);
      return true;
    }
    const verlegd = !!B.verlegdRegio(r);
    if (sleutel === "btw") return !verlegd && cent(r.btw) !== 0;
    if (sleutel === "verlegd") return verlegd;
    if (sleutel === "nul") return !verlegd && cent(r.btw) === 0;
    if (sleutel === "bon") return heeftTekst(r.factuur_url);
    return true;
  }

  // Alle schrijfwijzen van een bedrag, zodat "1250,5", "1.250,50" en "1250.50" allemaal raak zijn.
  function bedragVarianten(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return [];
    const punt = v.toFixed(2);
    const komma = punt.replace(".", ",");
    const duizend = new Intl.NumberFormat("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
    const kort = (s, sep) => s.replace(new RegExp("\\" + sep + "?0+$"), "");
    return [punt, komma, duizend, kort(punt, "."), kort(komma, ",")];
  }

  function omzetBtw(r) {
    return euro(Math.round(cent(r.netto) * (Number(r.tarief) || 0) / 100));
  }

  function zoekTekst(tabel, r) {
    const [j, m, d] = String(r.datum || "").split("-");
    const mi = Number(m) - 1;
    const btw = tabel === "omzet" ? omzetBtw(r) : r.btw;
    return [
      r.omschrijving, r.klant, B.bedrijfVan(r), r.datum, `${d}-${m}-${j}`, `${d}/${m}/${j}`, `${Number(d)}-${Number(m)}-${j}`,
      MAAND_NAMEN[mi], MAAND_KORT[mi], `q${r.kwartaal}`,
      ...bedragVarianten(r.netto), ...bedragVarianten(btw),
    ].filter((x) => x !== undefined && x !== null && x !== "").join("|").toLowerCase();
  }

  function zoekTermen(q) {
    return String(q || "").toLowerCase().replace(/€/g, " ").split(/\s+/).filter(Boolean);
  }

  // f: { kwartaal (0 = alle), bedrijf ("alles" | naam), zoek, type, zonderBijlage }
  function filterRijen(tabel, rijen, f) {
    const termen = zoekTermen(f.zoek);
    return rijen.filter((r) => {
      if (f.kwartaal && r.kwartaal !== f.kwartaal) return false;
      if (f.bedrijf && f.bedrijf !== "alles" && B.bedrijfVan(r) !== f.bedrijf) return false;
      if (f.zonderBijlage && heeftBijlage(tabel, r)) return false;
      if (!matchType(tabel, r, f.type)) return false;
      if (termen.length) {
        const h = zoekTekst(tabel, r);
        for (const t of termen) if (!h.includes(t)) return false;
      }
      return true;
    });
  }

  // ---------- btw-reservering ----------
  // jaarCalc: uitkomst van Belasting.berekenJaar (eventueel voor één handelsnaam); aangiften: status van beide samen.
  function btwReservering(jaarCalc, aangiften, jaar) {
    let teBetalen_c = 0, terug = 0;
    const kwartalen = jaarCalc.kwartalen.map((k) => {
      const a = (aangiften || {})[k.kwartaal] || {};
      const voldaan = !!a.voldaan;
      const ingediend = !!a.ingediend || voldaan;
      const heeftData = k.aantalOmzet + k.aantalKosten > 0 || !!k.aangegeven;
      const saldoCent = cent(k.saldo);
      const openstaand = heeftData && !voldaan && saldoCent !== 0;
      if (openstaand) { if (saldoCent > 0) teBetalen_c += saldoCent; else terug += -saldoCent; }
      return {
        kwartaal: k.kwartaal, saldo: k.saldo, heeftData, openstaand,
        status: voldaan ? "voldaan" : ingediend ? "ingediend" : "open",
        deadline: B.deadline(jaar, k.kwartaal),
      };
    });
    const volgende = kwartalen.find((k) => k.openstaand && k.saldo > 0);
    return {
      kwartalen,
      teBetalen: euro(teBetalen_c),
      terugTeKrijgen: euro(terug),
      netto: euro(teBetalen_c - terug),
      volgendeDeadline: volgende ? volgende.deadline : null,
      volgendeKwartaal: volgende ? volgende.kwartaal : null,
    };
  }

  // ---------- kwartaal- & maandvergelijking ----------
  // data: boek (al gefilterd op bedrijf). modus: "kwartaal" | "maand". kwartaalFilter: 0 = alle.
  function periodeVergelijking(data, jaar, modus, kwartaalFilter) {
    const rijen = [];
    const aangifteKwartalen = [];
    if (modus === "maand") {
      const om = Array(12).fill(0), ko = Array(12).fill(0), omB = Array(12).fill(0), koB = Array(12).fill(0);
      const maandVan = (r) => {
        const j = Number(String(r.datum).slice(0, 4));
        const m = Number(String(r.datum).slice(5, 7));
        return r.voorStart || j !== jaar ? (r.kwartaal - 1) * 3 : m - 1;
      };
      const slot = (r) => Math.min(11, Math.max(0, maandVan(r)));
      // Btw per regel (eigen omzetbtw en voorbelasting van de bon); verlegde btw heft zichzelf op in het saldo.
      for (const r of data.omzet || []) { om[slot(r)] += cent(r.netto); omB[slot(r)] += cent(omzetBtw(r)); }
      for (const r of data.kosten || []) { ko[slot(r)] += cent(r.netto); koB[slot(r)] += cent(r.btw); }
      for (let i = 0; i < 12; i++) {
        if (kwartaalFilter && Math.floor(i / 3) + 1 !== kwartaalFilter) continue;
        rijen.push({ sleutel: i + 1, label: MAAND_NAMEN[i][0].toUpperCase() + MAAND_NAMEN[i].slice(1), omzetC: om[i], kostenC: ko[i], omzetBtwC: omB[i], kostenBtwC: koB[i] });
      }
      // Kwartalen die alleen uit een ingediende aangifte komen hebben geen maanddata.
      for (const k of B.berekenJaar(data).kwartalen) if (k.bron === "aangifte") aangifteKwartalen.push(k.kwartaal);
    } else {
      for (const k of B.berekenJaar(data).kwartalen) {
        rijen.push({ sleutel: k.kwartaal, label: "Q" + k.kwartaal, omzetC: cent(k.jaarOmzet), kostenC: cent(k.jaarKosten), actief: kwartaalFilter === k.kwartaal,
          // Uit een ingediende aangifte zonder administratie komt de btw uit de aangifte, anders uit de regels.
          omzetBtwC: k.bron === "aangifte" ? cent(k.btwOmzet) : cent(k.berekend.btwOmzetEigen),
          kostenBtwC: k.bron === "aangifte" ? cent(k.voorbelasting) : cent(k.berekend.voorbelastingBon) });
      }
    }
    let toO = 0, toK = 0, toOB = 0, toKB = 0;
    // Alles in centen; incl. btw = excl. + btw. btwSaldo > 0: af te dragen, < 0: terug te vragen.
    const bedragen = (o, k, oB, kB) => ({
      omzet: euro(o), kosten: euro(k), verschil: euro(o - k), marge: o > 0 ? (o - k) / o : null,
      omzetBtw: euro(oB), kostenBtw: euro(kB), omzetIncl: euro(o + oB), kostenIncl: euro(k + kB), btwSaldo: euro(oB - kB),
    });
    const uit = rijen.map((r) => {
      toO += r.omzetC; toK += r.kostenC; toOB += r.omzetBtwC; toKB += r.kostenBtwC;
      return Object.assign({ sleutel: r.sleutel, label: r.label, actief: !!r.actief }, bedragen(r.omzetC, r.kostenC, r.omzetBtwC, r.kostenBtwC));
    });
    return {
      modus, rijen: uit, aangifteKwartalen,
      totaal: bedragen(toO, toK, toOB, toKB),
    };
  }

  // ---------- omzet & winst per onderneming ----------
  const ONDERNEMINGEN = () => [["alles", "Totaal"]].concat(B.BEDRIJVEN.map((b) => [b, b]));
  const margeVan = (omzetC, verschilC) => (omzetC > 0 ? verschilC / omzetC : null);

  // Jaaroverzicht: Totaal, MVDBmedia, Kampr, alles in centen. sluitend = som van de bedrijven is gelijk aan het totaal
  // (kan afwijken als een kwartaal uit een ingediende aangifte komt; die geldt voor beide bedrijven samen).
  function omzetWinstPerBedrijf(data) {
    const rijen = ONDERNEMINGEN().map(([sleutel, label]) => {
      const j = B.berekenJaar(sleutel === "alles" ? data : B.filterBoek(data, sleutel));
      const o = cent(j.omzetNetto), k = cent(j.kostenNetto), v = o - k;
      return { sleutel, label, omzet: euro(o), kosten: euro(k), winst: euro(v), marge: margeVan(o, v), omzetC: o };
    });
    const som = rijen.slice(1).reduce((a, r) => a + r.omzetC, 0);
    return { rijen, sluitend: som === rijen[0].omzetC };
  }

  // Kwartaalcijfers naast elkaar: per kwartaal MVDBmedia, Kampr en Totaal, plus jaartotalen per onderneming.
  function kwartaalPerBedrijf(data, jaar, kwartaalFilter) {
    const per = {};
    for (const [sleutel] of ONDERNEMINGEN()) {
      per[sleutel] = periodeVergelijking(sleutel === "alles" ? data : B.filterBoek(data, sleutel), jaar, "kwartaal", kwartaalFilter);
    }
    const volgorde = B.BEDRIJVEN.concat(["alles"]);
    const naam = (k) => (k === "alles" ? "Totaal" : k);
    // Bij een gekozen kwartaal (1-4) alleen dat kwartaal; geen jaartotaal.
    const gefilterd = kwartaalFilter >= 1 && kwartaalFilter <= 4;
    const groepen = per.alles.rijen.map((r, i) => ({
      sleutel: r.sleutel, label: r.label, actief: r.actief,
      rijen: volgorde.map((k) => Object.assign({ onderneming: k, naam: naam(k) }, per[k].rijen[i])),
    })).filter((g) => !gefilterd || g.sleutel === kwartaalFilter);
    const totalen = gefilterd ? [] : volgorde.map((k) => Object.assign({ onderneming: k, naam: naam(k) }, per[k].totaal));
    return { groepen, totalen, gefilterd };
  }

  // ---------- export ----------
  const nl2 = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace(".", ",");
  const datumDmj = (iso) => { const [j, m, d] = String(iso || "").split("-"); return d ? `${d}-${m}-${j}` : ""; };

  // Een tekstcel die met = + - @ begint zou in Excel als formule draaien; voorloopapostrof neutraliseert dat.
  function csvTekst(v) {
    let s = String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return s;
  }
  function csvCel(s) {
    const t = String(s ?? "");
    return /[;"\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }

  const CSV_KOLOMMEN = ["Soort", "Datum", "Kwartaal", "Bedrijf", "Omschrijving", "Klant", "Bedrag excl. btw", "Btw-tarief", "Btw-bedrag",
    "Btw verlegd", "Verlegde btw 21%", "Voor startdatum", "Bijlage", "Bron"];

  // sel: { bedrijf: "alles" | naam, kwartaal: 0 (heel jaar) | 1..4 }
  function exportRijen(data, sel) {
    const f = { bedrijf: sel.bedrijf, kwartaal: sel.kwartaal || 0 };
    const op = (a, b) => String(a.datum).localeCompare(String(b.datum));
    return {
      omzet: filterRijen("omzet", data.omzet || [], f).sort(op),
      kosten: filterRijen("kosten", data.kosten || [], f).sort(op),
    };
  }

  function bouwCsv(data, sel) {
    const { omzet, kosten } = exportRijen(data, sel);
    const regels = [CSV_KOLOMMEN.map(csvCel).join(";")];
    const voeg = (cellen) => regels.push(cellen.map(csvCel).join(";"));
    for (const r of omzet) {
      voeg(["Omzet", datumDmj(r.datum), "Q" + r.kwartaal, B.bedrijfVan(r), csvTekst(r.omschrijving), csvTekst(r.klant), nl2(r.netto),
        (Number(r.tarief) || 0) + "%", nl2(omzetBtw(r)), "", "", "", heeftBijlage("omzet", r) ? "Ja" : "Nee",
        heeftTekst(r.bron) ? "Factuurgenerator" : "Handmatig"]);
    }
    for (const r of kosten) {
      const regio = B.verlegdRegio(r);
      const verlegdBtw = regio ? euro(Math.round(cent(r.netto) * B.VERLEGD_TARIEF / 100)) : 0;
      voeg(["Kosten", datumDmj(r.datum), "Q" + r.kwartaal, B.bedrijfVan(r), csvTekst(r.omschrijving), "", nl2(r.netto), "", nl2(r.btw),
        regio === "non_eu" ? "Ja, buiten EU (4a)" : regio === "eu" ? "Ja, EU (4b)" : "Nee", regio ? nl2(verlegdBtw) : "",
        r.voorStart ? "Ja" : "Nee", heeftBijlage("kosten", r) ? "Ja" : "Nee", "Handmatig"]);
    }
    return regels.join("\r\n") + "\r\n";
  }

  function exportBestandsnaam(jaar, sel, ext) {
    return `boekhouding-${jaar}-${sel.kwartaal ? "Q" + sel.kwartaal : "jaar"}-${sel.bedrijf === "alles" ? "alles" : sel.bedrijf}.${ext}`;
  }

  const api = {
    OMZET_TYPES, KOSTEN_TYPES, heeftBijlage, matchType, zoekTekst, filterRijen, omzetBtw,
    btwReservering, periodeVergelijking, omzetWinstPerBedrijf, kwartaalPerBedrijf, exportRijen, bouwCsv, exportBestandsnaam, csvCel, csvTekst, nl2, datumDmj,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BoekTools = api;
})(typeof self !== "undefined" ? self : this);
