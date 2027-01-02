// Boekhouding-dashboard: btw per kwartaal, omzet, kosten en inkomstenbelasting-indicatie.
// Rekenregels staan in /admin/js/belasting.js, opslag en validatie in /api/boekhouding.
(function () {
  "use strict";

  const { $, esc, euro, datumNl, vandaag: vandaagIso, toon, verzoek, kpi, icoon } = window.Beheer;
  const B = window.Belasting;
  const T = window.BoekTools;
  const D = window.DashboardData;
  const huidigJaar = Number(vandaagIso().slice(0, 4));

  const state = {
    jaar: Math.max(2026, huidigJaar),
    boek: null,
    tab: "btw",
    filter: { omzet: 0, kosten: 0 },
    // Zoeken & filteren per tabel; kwartaal en bedrijf staan in filter / bedrijf.
    zoek: { omzet: { zoek: "", type: "", zonderBijlage: false }, kosten: { zoek: "", type: "", zonderBijlage: false } },
    periode: "kwartaal",
    splits: true,
    heelJaar: { omzet: false, kosten: false }, // "Toon heel jaar" naast een gekozen kwartaalfilter
    exportPeriode: 0,
    bedrijf: "alles",
    omzetDatumHandmatig: false,
    voorStartHandmatig: false,
  };

  let vorigBoek = null; // vorig boekjaar, alleen voor de melding over openstaande btw

  const fmtEuroHeel = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", maximumFractionDigits: 0, minimumFractionDigits: 0 });
  const euroHeel = (n) => fmtEuroHeel.format(Number(n) || 0);
  const pct = (n) => (n * 100).toLocaleString("nl-NL", { maximumFractionDigits: 2 }) + "%";
  const MAANDEN = ["jan – mrt", "apr – jun", "jul – sep", "okt – dec"];

  // ---------- melding & api ----------
  async function opslaan(actie, extra) {
    const data = await verzoek("/api/boekhouding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jaar: state.jaar, actie, ...extra }),
    });
    zetBoek(data.boek);
    return data;
  }

  async function probeer(fn) {
    try { return await fn(); } catch (e) { toon(e.message || "Er ging iets mis.", "fout"); return null; }
  }

  function zetBoek(boek) {
    if (boek.jaar === huidigJaar - 1) vorigBoek = boek;
    if (boek.jaar !== state.jaar) { renderVorigJaar(); return; } // antwoord van een jaar dat niet meer in beeld is
    state.boek = boek;
    render();
  }
  async function laad() {
    const jaar = state.jaar;
    const data = await probeer(() => verzoek("/api/boekhouding?jaar=" + jaar));
    if (!data) return false;
    zetBoek(data.boek);
    return jaar === state.jaar;
  }
  async function laadVorigJaar() {
    if (vorigBoek || huidigJaar - 1 < 2026 || state.jaar !== huidigJaar) return;
    const data = await probeer(() => verzoek("/api/boekhouding?jaar=" + (huidigJaar - 1)));
    if (data && !vorigBoek) { vorigBoek = data.boek; renderVorigJaar(); }
  }
  function kiesJaar(jaar) {
    state.jaar = jaar;
    state.boek = null;
    $("jaar-select").value = String(jaar);
    history.replaceState(null, "", "?jaar=" + jaar); // verversen houdt het gekozen jaar vast
    for (const f of ["form-omzet", "form-kosten", "form-aangifte"]) $(f).hidden = true;
    renderVorigJaar();
    laadVorigJaar();
    return laad();
  }

  // ---------- afgeleide waarden ----------
  const startKwartaal = () => {
    const s = state.boek.instellingen.startdatum;
    return Number(s.slice(0, 4)) === state.jaar ? B.kwartaalVan(s) : 1;
  };
  function huidigKwartaal() {
    if (state.jaar === huidigJaar) return B.kwartaalVan(vandaagIso());
    return state.jaar < huidigJaar ? 4 : 1;
  }
  // Bedrijfsfilter: "alles" | "MVDBmedia" | "Kampr". Aangifte-status en ondernemersaftrek gelden voor het totaal.
  const isDeel = () => state.bedrijf !== "alles";
  const inFilter = (r) => !isDeel() || B.bedrijfVan(r) === state.bedrijf;
  function berekeningen() {
    const jaar = B.berekenJaar(B.filterBoek(state.boek, state.bedrijf));
    // Inkomstenbelasting alleen over het totaal van beide handelsnamen.
    const ib = isDeel() ? null : B.berekenInkomstenbelasting(jaar.winst, state.boek.instellingen, state.jaar);
    return { jaar, ib };
  }
  function bedrijfBadge(r) {
    const naam = B.bedrijfVan(r);
    return `<span class="badge b-bedrijf${naam === "Kampr" ? " kampr" : ""}">${esc(naam)}</span>`;
  }
  function syncBedrijfKnoppen() {
    for (const knop of document.querySelectorAll("#bedrijf-filter .seg")) {
      const actief = knop.dataset.bedrijf === state.bedrijf;
      knop.setAttribute("aria-checked", String(actief));
      knop.tabIndex = actief ? 0 : -1;
    }
  }
  function kiesBedrijf(waarde, focus) {
    if (waarde !== "alles" && !B.BEDRIJVEN.includes(waarde)) return;
    state.bedrijf = waarde;
    try { localStorage.setItem("boek-bedrijf", waarde); } catch {}
    syncBedrijfKnoppen();
    if (focus) document.querySelector(`#bedrijf-filter [data-bedrijf="${waarde}"]`).focus();
    render();
  }

  // ---------- render ----------
  function render() {
    if (!state.boek) return;
    const c = berekeningen();
    renderVorigJaar();
    renderKpi(c);
    renderReservering(c);
    renderWinstOverzicht();
    renderKwartalen(c.jaar);
    renderExport();
    renderFilters();
    renderLijsten();
    renderIb(c);
  }

  function renderLijsten() {
    renderOmzet();
    renderKosten();
    renderVergelijking("omzet");
    renderVergelijking("kosten");
  }

  // ---------- melding: btw over het vorige boekjaar ----------
  function renderVorigJaar() {
    const nu = vandaagIso();
    const open = state.jaar === huidigJaar && vorigBoek
      ? D.btwPot({ [huidigJaar - 1]: vorigBoek }, nu).kwartalen.filter((k) => D.btwActie(k)) : [];
    const el = $("vorig-jaar");
    el.hidden = !open.length;
    if (!open.length) { el.innerHTML = ""; return; }
    const regels = open.map((k) => {
      const dag = datumNl(k.deadline, { day: "numeric", month: "long" });
      return `Q${k.kwartaal} ${D.btwActie(k)}, ` + (k.deadline < nu ? `<span class="laat">te laat, was ${dag}</span>` : `uiterlijk ${dag}`);
    });
    el.innerHTML = `<span class="teken">${icoon("klok")}</span><div class="wat"><b>Er staat nog btw open in ${huidigJaar - 1}</b><span>${regels.join(" · ")}</span></div>` +
      `<button class="btn" type="button" data-openjaar="${huidigJaar - 1}">Open boekjaar ${huidigJaar - 1}</button>`;
  }

  // ---------- btw-reservering (dashboard) ----------
  const STATUS_TEKST = { voldaan: "Voldaan", ingediend: "Ingediend", open: "Aangifte open" };
  function renderReservering({ jaar }) {
    const r = T.btwReservering(jaar, state.boek.aangiften, state.jaar);
    const deel = isDeel();
    const naam = deel ? esc(state.bedrijf) : "";
    let sub;
    if (r.volgendeDeadline) sub = `Volgende aangifte: Q${r.volgendeKwartaal}, uiterlijk ${datumNl(r.volgendeDeadline)}`;
    else if (r.teBetalen > 0) sub = "Nog te betalen";
    else sub = "Niets te reserveren";
    const terug = r.terugTeKrijgen > 0 ? `<div class="kpi-sub">Daarnaast ${euro(r.terugTeKrijgen)} terug te krijgen</div>` : "";
    const lijst = r.kwartalen.map((k) => {
      let tekst, klasse = "";
      if (!k.heeftData) { tekst = "Geen cijfers"; klasse = "dim"; }
      else if (k.status === "voldaan") { tekst = k.saldo < 0 ? "Ontvangen" : "Voldaan"; klasse = "ontvangen"; }
      else { tekst = STATUS_TEKST[k.status] + (k.saldo < 0 ? " · te ontvangen" : k.saldo > 0 ? " · te betalen" : ""); }
      const bedrag = !k.heeftData ? "—" : euro(Math.abs(k.saldo));
      const bedragKlasse = !k.heeftData || k.status === "voldaan" ? "" : k.saldo > 0 ? "betalen" : k.saldo < 0 ? "ontvangen" : "";
      return `<li class="res-kw${k.openstaand ? " openstaand" : ""}"><span class="res-q">Q${k.kwartaal}</span>` +
        `<span class="res-status ${klasse}">${tekst}</span><span class="res-bedrag ${bedragKlasse}">${bedrag}</span></li>`;
    }).join("");
    $("reservering").innerHTML =
      `<div class="res-kop"><h2>BTW-reservering ${state.jaar}${naam ? ` · ${naam}` : ""}</h2>` +
        (deel ? `<span class="badge b-bedrijf kampr">Indicatie</span>` : "") + `</div>` +
      `<div class="res-grid"><div class="res-totaal"><div class="kpi-label">Reserveer voor btw</div>` +
        `<div class="kpi-waarde ${r.teBetalen > 0 ? "betalen" : ""}">${euro(r.teBetalen)}</div>` +
        `<div class="kpi-sub">${esc(sub)}</div>${terug}</div>` +
        `<ul class="res-lijst" aria-label="Btw per kwartaal">${lijst}</ul></div>` +
      (deel ? `<p class="hint">Indicatie voor ${naam}. De btw-aangifte loopt over beide bedrijven samen; kies 'Alles' voor het bedrag dat je werkelijk reserveert.</p>` : "");
  }

  // ---------- zoeken & filteren ----------
  const perDatum = (a, b) => String(b.datum).localeCompare(String(a.datum));
  const zoekActief = (tabel) => { const z = state.zoek[tabel]; return !!(z.zoek.trim() || z.type || z.zonderBijlage); };
  const basisRijen = (tabel) => T.filterRijen(tabel, state.boek[tabel], { kwartaal: state.filter[tabel], bedrijf: state.bedrijf });
  const selectie = (tabel) =>
    T.filterRijen(tabel, state.boek[tabel], { kwartaal: state.filter[tabel], bedrijf: state.bedrijf, ...state.zoek[tabel] }).sort(perDatum);

  function renderZoekbalk(tabel, aantalSel) {
    const basis = basisRijen(tabel);
    const zonder = basis.filter((r) => !T.heeftBijlage(tabel, r)).length;
    const z = state.zoek[tabel];
    const knop = $("zb-" + tabel);
    knop.setAttribute("aria-pressed", String(z.zonderBijlage));
    $("zbn-" + tabel).textContent = zonder;
    knop.setAttribute("aria-label", `Zonder bijlage: ${zonder} ${zonder === 1 ? "regel" : "regels"}`);
    $("teller-" + tabel).textContent = zoekActief(tabel) ? `${aantalSel} van ${basis.length} regels` : `${basis.length} ${basis.length === 1 ? "regel" : "regels"}`;
    $("reset-" + tabel).hidden = !(zoekActief(tabel) || state.filter[tabel]);
    $("leeg-" + tabel).textContent = zoekActief(tabel) ? "Geen regels die aan deze zoekopdracht of filters voldoen." : `Geen ${tabel === "omzet" ? "omzet" : "kosten"} in deze selectie.`;
  }

  function resetZoek(tabel) {
    state.zoek[tabel] = { zoek: "", type: "", zonderBijlage: false };
    state.filter[tabel] = 0;
    state.heelJaar[tabel] = false;
    $("zoek-" + tabel).value = "";
    $("type-" + tabel).value = "";
    renderFilters();
    renderLijsten();
  }

  // ---------- kwartaal- & maandvergelijking ----------
  // Bedrag excl. btw met de bedragen incl. btw / btw-saldo als subregel eronder.
  const sub = (t) => `<span class="sub">${t}</span>`;
  const bedragCel = (r, soort) => euro(r[soort]) + sub('<span class="mob-weg">incl. </span>' + euro(r[soort + "Incl"]));
  const verschilCel = (r) => euro(r.verschil) + sub('<span class="mob-weg">btw </span>' + (r.btwSaldo < 0 ? "terug " + euro(-r.btwSaldo) : "af " + euro(r.btwSaldo)));

  function periodeKnoppen() {
    const knop = (attr, waarde, aan, tekst) => `<button class="seg" type="button" data-${attr}="${waarde}" aria-pressed="${aan}">${tekst}</button>`;
    const splits = state.periode === "kwartaal" && !isDeel()
      ? `<div class="bedrijfkeuze" role="group" aria-label="Weergave">${knop("splits", "uit", !state.splits, "Totaal")}${knop("splits", "aan", state.splits, "Per onderneming")}</div>` : "";
    return `<div class="vergelijk-acties">${splits}<div class="bedrijfkeuze" role="group" aria-label="Periode">${knop("periode", "kwartaal", state.periode === "kwartaal", "Kwartaal")}${knop("periode", "maand", state.periode === "maand", "Maand")}</div></div>`;
  }
  const pctMarge = (m) => (m === null ? "—" : (m * 100).toLocaleString("nl-NL", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%");
  // ---------- omzet & winst per onderneming (boven de tabs, onafhankelijk van het bedrijfsfilter) ----------
  function renderWinstOverzicht() {
    const w = T.omzetWinstPerBedrijf(state.boek);
    const rijen = w.rijen.map((r) =>
      `<tr${r.sleutel === "alles" ? ' class="rij-totaal"' : ""}><th scope="row">${r.sleutel === "alles" ? "Totaal" : bedrijfBadge({ bedrijf: r.sleutel })}</th>` +
      `<td class="r fk" data-label="Omzet">${euro(r.omzet)}</td><td class="r" data-label="Kosten">${euro(r.kosten)}</td>` +
      `<td class="r${r.winst < 0 ? " negatief" : ""}" data-label="Winst">${euro(r.winst)}</td><td class="r" data-label="Marge">${pctMarge(r.marge)}</td></tr>`).join("");
    $("winst-overzicht").innerHTML =
      `<div class="vergelijk-kop"><h2>Omzet &amp; winst per onderneming ${state.jaar}</h2></div>` +
      `<div class="scroll"><table class="compact"><caption class="vh">Omzet, kosten en winst per onderneming, excl. btw</caption>` +
      `<thead><tr><th>Onder&shy;neming</th><th class="r">Omzet</th><th class="r">Kosten</th><th class="r">Winst</th><th class="r">Marge</th></tr></thead>` +
      `<tbody>${rijen}</tbody></table></div><p class="hint">Bedragen excl. btw.</p>` +
      (w.sluitend ? "" : `<p class="hint">Let op: MVDBmedia en Kampr samen wijken af van het totaal, omdat een kwartaal uit een ingediende aangifte komt (geldt voor beide bedrijven samen).</p>`);
  }

  function renderVergelijking(tabel) {
    const data = B.filterBoek(state.boek, state.bedrijf);
    if (state.periode === "kwartaal" && state.splits && !isDeel()) { renderVergelijkingSplits(tabel); return; }
    const v = T.periodeVergelijking(data, state.jaar, state.periode, state.filter[tabel]);
    const verschilKl = (n) => (n < 0 ? " negatief" : "");
    const rijen = v.rijen.map((r) =>
      `<tr${r.actief ? ' class="actief"' : ""}><td data-label="Periode">${r.label}</td><td class="r${tabel === "omzet" ? " fk" : ""}" data-label="Omzet">${bedragCel(r, "omzet")}</td>` +
      `<td class="r${tabel === "kosten" ? " fk" : ""}" data-label="Kosten">${bedragCel(r, "kosten")}</td>` +
      `<td class="r${verschilKl(r.verschil)}" data-label="Verschil">${verschilCel(r)}</td><td class="r" data-label="Marge">${pctMarge(r.marge)}</td></tr>`).join("");
    const t = v.totaal;
    const deel = isDeel() ? ` · ${esc(state.bedrijf)}` : "";
    const noot = [];
    if (isDeel()) noot.push("Deelcijfer; de btw-aangifte loopt over beide bedrijven samen.");
    if (state.periode === "maand" && v.aangifteKwartalen.length) noot.push(`Q${v.aangifteKwartalen.join(", Q")} komt uit de ingediende aangifte en heeft geen maandcijfers.`);
    if (state.filter[tabel]) noot.push(`Beperkt tot Q${state.filter[tabel]} (kwartaalfilter).`);
    const el = $("vergelijk-" + tabel);
    el.innerHTML =
      `<div class="vergelijk-kop"><h3>${state.periode === "maand" ? "Maand" : "Kwartaal"}vergelijking ${state.jaar}${deel}</h3>` +
        periodeKnoppen() + `</div>` +
      `<div class="scroll"><table class="compact"><caption class="vh">Omzet, kosten en verschil per ${state.periode}</caption>` +
      `<thead><tr><th>Periode</th><th class="r">Omzet</th><th class="r">Kosten</th><th class="r">Verschil</th><th class="r">Marge</th></tr></thead>` +
      `<tbody>${rijen}</tbody>` +
      `<tfoot><tr><td data-label="Totaal">Totaal</td><td class="r" data-label="Omzet">${bedragCel(t, "omzet")}</td><td class="r" data-label="Kosten">${bedragCel(t, "kosten")}</td>` +
      `<td class="r${verschilKl(t.verschil)}" data-label="Verschil">${verschilCel(t)}</td><td class="r" data-label="Marge">${pctMarge(t.marge)}</td></tr></tfoot></table></div>` +
      (noot.length ? `<p class="hint">${esc(noot.join(" "))}</p>` : "");
  }

  // Kwartaalvergelijking met uitsplitsing: per kwartaal MVDBmedia, Kampr en Totaal onder elkaar.
  function renderVergelijkingSplits(tabel) {
    const kw = state.heelJaar[tabel] ? 0 : state.filter[tabel];
    const v = T.kwartaalPerBedrijf(state.boek, state.jaar, kw);
    const neg = (n) => (n < 0 ? " negatief" : "");
    const cellen = (r) =>
      `<td class="r${tabel === "omzet" ? " fk" : ""}" data-label="Omzet">${bedragCel(r, "omzet")}</td><td class="r${tabel === "kosten" ? " fk" : ""}" data-label="Kosten">${bedragCel(r, "kosten")}</td>` +
      `<td class="r${neg(r.verschil)}" data-label="Verschil">${verschilCel(r)}</td><td class="r" data-label="Marge">${pctMarge(r.marge)}</td>`;
    const naamCel = (r) => (r.onderneming === "alles" ? "Totaal" : bedrijfBadge({ bedrijf: r.onderneming }));
    const kop = (tekst, actief) => `<tr class="kw-kop${actief ? " actief" : ""}"><th scope="colgroup" colspan="5">${tekst}</th></tr>`;
    const regel = (r, actief) => `<tr class="${actief ? "actief" : ""}${r.onderneming === "alles" ? " rij-totaal" : ""}"><th scope="row">${naamCel(r)}</th>${cellen(r)}</tr>`;
    const rijen = v.groepen.map((g) => kop(g.label, g.actief) + g.rijen.map((r) => regel(r, g.actief)).join("")).join("");
    const voet = v.gefilterd ? "" : kop("Jaar " + state.jaar) + v.totalen.map((r) => regel(r, false)).join("");
    const heelJaarKnop = state.filter[tabel]
      ? `<button class="seg" type="button" data-heeljaar="${tabel}" aria-pressed="${state.heelJaar[tabel]}">${state.heelJaar[tabel] ? "Alleen Q" + state.filter[tabel] : "Toon heel jaar"}</button>` : "";
    const noot = (v.gefilterd ? `<p class="hint">Alleen Q${kw} (kwartaalfilter van het tabblad).</p>` : "") +
      `<p class="hint">Bedragen excl. btw; eronder incl. btw. Btw af = af te dragen omzetbtw min voorbelasting; na afdracht blijft het verschil (excl. btw) over.</p>`;
    $("vergelijk-" + tabel).innerHTML =
      `<div class="vergelijk-kop"><h3>Kwartaalvergelijking ${state.jaar} per onderneming</h3>${periodeKnoppen()}${heelJaarKnop}</div>` +
      `<div class="scroll"><table class="compact"><caption class="vh">Omzet, kosten en verschil per kwartaal, uitgesplitst per onderneming</caption>` +
      `<thead><tr><th>Onderneming</th><th class="r">Omzet</th><th class="r">Kosten</th><th class="r">Verschil</th><th class="r">Marge</th></tr></thead>` +
      `<tbody>${rijen}</tbody>${voet ? `<tfoot class="rij-totaal">${voet}</tfoot>` : ""}</table></div>${noot}`;
  }

  function saldoTekst(saldo) {
    if (saldo > 0) return { klasse: "betalen", label: "te betalen" };
    if (saldo < 0) return { klasse: "ontvangen", label: "te ontvangen" };
    return { klasse: "", label: "geen btw" };
  }

  function statusBadge(k) {
    const tekst = { open: "Open", ingediend: "Ingediend", voldaan: k.saldo < 0 ? "Ontvangen" : "Voldaan" }[k.status];
    return `<span class="badge b-${k.status}">${tekst}</span>`;
  }

  function renderKpi({ jaar, ib }) {
    const sfx = isDeel() ? " · " + state.bedrijf : "";
    const kq = huidigKwartaal();
    const k = jaar.kwartalen[kq - 1];
    const s = saldoTekst(k.saldo);
    let sub;
    if (isDeel()) sub = "Deelcijfer " + state.bedrijf + " · aangifte geldt voor beide samen";
    else if (k.voldaan) sub = k.saldo < 0 ? "Ontvangen" : "Voldaan";
    else if (k.ingediend) sub = "Ingediend, nog " + (k.saldo < 0 ? "te ontvangen" : "te betalen");
    else sub = "Aangifte uiterlijk " + datumNl(B.deadline(state.jaar, kq));
    const winstKlasse = jaar.winst < 0 ? "negatief" : "";
    const extra = Number(state.boek.instellingen.extraWinst) || 0;

    $("kpi").innerHTML =
      kpi(`Btw Q${kq} ${state.jaar} · ${s.label}${sfx}`, euro(Math.abs(k.saldo)), sub, s.klasse, "", "geel") +
      kpi(`Totale omzet ${state.jaar}${sfx}`, euro(jaar.omzetNetto), "excl. btw", "", "", "oranje") +
      kpi("Geschatte winst" + sfx, euro(jaar.winst), `omzet − kosten (${euro(jaar.kostenNetto)})`, winstKlasse, "", "mint") +
      (ib
        ? kpi("Indicatie inkomstenbelasting", euro(ib.inkomstenbelasting), `+ Zvw ${euro(ib.zvw)} · totaal ${euro(ib.totaal)}${extra ? " (incl. prognose)" : ""}`, "", "", "blauw")
        : kpi("Indicatie inkomstenbelasting" + sfx, "—", "Berekend over het totaal van beide handelsnamen. Kies 'Alles'.", "", "", "blauw"));
  }

  function kwartaalKaart(k, huidig, start) {
    const q = k.kwartaal;
    const s = saldoTekst(k.saldo);
    const tariefRegels = [21, 9, 0]
      .filter((t) => k.perTarief[t] && (k.perTarief[t].netto !== 0 || k.perTarief[t].btw !== 0))
      .map((t) => `<dt>Omzet ${t}%</dt><dd>${euro(k.perTarief[t].netto)}${t ? ` · btw ${euro(k.perTarief[t].btw)}` : ""}</dd>`)
      .join("");
    const verlegd = k.berekend.verlegd.aantal ? k.berekend.verlegd : null;
    const rubriekRegels = (code, titel, r) => r.aantal
      ? `<dt><span class="rubriek">${code}</span>${titel}, omzet</dt><dd>${euro(r.netto)}</dd>` +
        `<dt class="sub">in aangifte, hele euro's</dt><dd class="sub">${euroHeel(r.nettoHeleEuros)}</dd>` +
        `<dt><span class="rubriek">${code}</span>Verlegde btw 21%</dt><dd>${euro(r.btw)}</dd>`
      : "";
    const verlegdRegels = verlegd
      ? rubriekRegels("4a", "Diensten uit landen buiten de EU", verlegd.nonEu) + rubriekRegels("4b", "Diensten uit landen binnen de EU", verlegd.eu)
      : "";
    const voorStartTekst = k.berekend.voorbelastingVoorStart
      ? ` Waarvan vóór de startdatum: ${euro(k.berekend.voorbelastingVoorStart)}.` : "";
    // Visuele splitsing van 5b: echt terug te vragen btw naast de administratieve verlegging (die per saldo 0 is).
    const split = k.berekend.voorbelastingBon || verlegd
      ? `<div class="btw-split" role="group" aria-label="Verdeling btw: terug te vragen en verlegd">
          <div class="split-regel split-echt">
            <div><div class="split-kop">Terug te vragen btw (reguliere voorbelasting)</div>
              <div class="split-sub">Echt betaalde btw op bonnen en facturen, exclusief verlegd.${voorStartTekst}</div></div>
            <div class="split-bedrag ontvangen">${euro(k.berekend.voorbelastingBon)}</div>
          </div>
          ${verlegd ? `<div class="split-regel split-verlegd">
            <div><div class="split-kop">Btw verlegd (Rubriek 4a + 4b — per saldo ${euro(verlegd.perSaldo)})</div>
              <div class="split-sub">Wordt opgegeven in 5a en direct weer afgetrokken in 5b (geen invloed op eindsaldo).</div></div>
            <div class="split-bedrag">${euro(verlegd.btw)}</div>
          </div>` : ""}
        </div>` : "";
    const aangegeven = k.aangegeven
      ? `<dt>Aangegeven bij Belastingdienst</dt><dd>${euro(k.aangegeven.btwOmzet)} − ${euro(k.aangegeven.voorbelasting)}</dd>` : "";
    const afwijking = k.afwijking
      ? `<div class="afwijking" role="note">Administratie wijkt ${euro(Math.abs(k.afwijking))} af van de aangifte (${k.afwijking > 0 ? "meer te betalen" : "minder te betalen"}).</div>` : "";
    const bron = k.bron === "aangifte" ? `<div class="deadline">Cijfers komen uit de aangifte; geen regels ingevoerd voor dit kwartaal.</div>` : "";
    const startNoot = q === start && state.boek.instellingen.startdatum.startsWith(String(state.jaar))
      ? `<span class="badge b-start">startkwartaal</span>` : "";

    return `<article class="kaart kw${huidig ? " huidig" : ""}" aria-label="Kwartaal ${q}">
      <div class="kw-kop"><div><span class="kw-titel">Q${q}</span><span class="kw-periode">${MAANDEN[q - 1]}${startNoot}</span></div>${isDeel() ? `<span class="badge b-bedrijf kampr">${esc(state.bedrijf)}</span>` : statusBadge(k)}</div>
      <div class="deadline">${isDeel() ? "Deelcijfer " + esc(state.bedrijf) + ". Aangifte en status gelden voor beide handelsnamen samen (kies 'Alles')." : k.ingediend ? "Aangifte ingediend" + (state.boek.aangiften[q]?.datum ? " op " + datumNl(state.boek.aangiften[q].datum) : "") : "Aangifte uiterlijk " + datumNl(B.deadline(state.jaar, q))}</div>
      <dl class="regels">
        ${tariefRegels}
        ${verlegdRegels}
        <dt><span class="rubriek">5a</span>Verschuldigde btw</dt><dd>${euro(k.berekend.btwOmzet)}</dd>
        ${verlegd ? `<dt class="sub">waarvan verlegd</dt><dd class="sub">${euro(verlegd.btw)}</dd>` : ""}
        <dt><span class="rubriek">5b</span>Af: voorbelasting</dt><dd>${euro(k.berekend.voorbelasting)}</dd>
        ${verlegd ? `<dt class="sub">waarvan verlegd</dt><dd class="sub">${euro(verlegd.btw)}</dd>` : ""}
        ${aangegeven}
      </dl>
      ${split}
      ${afwijking}${bron}
      <div class="saldo"><span class="saldo-label">Saldo ${s.label}</span><span class="saldo-bedrag ${s.klasse}">${euro(Math.abs(k.saldo))}</span></div>
      ${isDeel() ? "" : `<div class="kw-onder">
        <label class="vink"><input type="checkbox" data-status="ingediend" data-kw="${q}"${k.ingediend ? " checked" : ""}> Reeds aangegeven bij Belastingdienst</label>
        <label class="vink"><input type="checkbox" data-status="voldaan" data-kw="${q}"${k.voldaan ? " checked" : ""}> ${k.saldo < 0 ? "Teruggekregen" : "Voldaan"}</label>
        <div class="acties"><button class="btn btn-ghost btn-klein" type="button" data-actie="aangifte" data-kw="${q}">Aangifte vastleggen</button></div>
      </div>`}
      ${checklistHtml(q)}
    </article>`;
  }

  // ---------- checklist voorbelasting & aangifte ----------
  const CHECKLIST = [
    ["bonnen", "Bonnen en facturen verwerkt"],
    ["bijlagen", "Bijlagen gecheckt"],
    ["verlegging", "Btw-verlegging gecheckt"],
    ["geexporteerd", "Kwartaal geëxporteerd"],
  ];
  function checklistHtml(q) {
    const c = (state.boek.checklist || {})[q] || {};
    const klaar = CHECKLIST.filter(([s]) => c[s]).length;
    const badge = `<span class="badge ${klaar === CHECKLIST.length ? "b-voldaan" : "b-open"}">${klaar}/${CHECKLIST.length}</span>`;
    if (isDeel()) {
      return `<div class="checklist"><div class="check-kop"><span class="check-titel">Checklist voorbelasting</span>${badge}</div>` +
        `<p class="deadline">Checklist geldt voor beide handelsnamen samen (kies 'Alles' om af te vinken).</p></div>`;
    }
    const kosten = state.boek.kosten.filter((r) => r.kwartaal === q);
    const zonder = kosten.filter((r) => !T.heeftBijlage("kosten", r)).length;
    const verlegd = kosten.filter((r) => B.verlegdRegio(r)).length;
    const hint = {
      bijlagen: zonder ? ` <button class="btn btn-ghost btn-klein" type="button" data-actie="toon-zonder-bijlage" data-kw="${q}">${zonder} zonder bijlage</button>` : (kosten.length ? ' <span class="check-hint">alle kosten hebben een bijlage</span>' : ""),
      verlegging: verlegd ? ` <span class="check-hint">${verlegd} verlegd</span>` : "",
    };
    const items = CHECKLIST.map(([s, tekst]) =>
      `<div class="check-rij"><label class="vink"><input type="checkbox" data-check="${s}" data-kw="${q}"${c[s] ? " checked" : ""}> ${tekst}</label>${hint[s] || ""}</div>`).join("");
    return `<fieldset class="checklist"><legend class="check-kop"><span class="check-titel">Checklist voorbelasting</span>${badge}</legend>${items}</fieldset>`;
  }

  function renderKwartalen(jaar) {
    const huidig = huidigKwartaal();
    const start = startKwartaal();
    let html = jaar.kwartalen.map((k) => kwartaalKaart(k, k.kwartaal === huidig && state.jaar === huidigJaar, start)).join("");
    $("kwartalen").innerHTML = html;
  }

  function renderFilters() {
    for (const tabel of ["omzet", "kosten"]) {
      const el = document.querySelector(`[data-filters="${tabel}"]`);
      el.innerHTML = [0, 1, 2, 3, 4].map((q) =>
        `<button class="chip-knop" type="button" data-filter="${q}" data-tabel="${tabel}" aria-pressed="${state.filter[tabel] === q}">${q ? "Q" + q : "Alle"}</button>`).join("");
    }
  }

  function renderOmzet() {
    const f = state.filter.omzet;
    const rijen = selectie("omzet");
    renderZoekbalk("omzet", rijen.length);
    let netto = 0, btw = 0;
    $("tbody-omzet").innerHTML = rijen.map((r) => {
      const b = Math.round(Math.round(r.netto * 100) * r.tarief / 100) / 100;
      netto += Math.round(r.netto * 100); btw += Math.round(b * 100);
      const label = esc(r.omschrijving);
      return `<tr><td data-label="Datum">${datumNl(r.datum)}</td>` +
        `<td data-label="Omschrijving">${label}${bedrijfBadge(r)}${r.bron ? '<span class="badge b-bron">factuur</span>' : ""}${factuurLink(r, label)}${r.klant ? `<span class="klein">${esc(r.klant)}</span>` : ""}</td>` +
        `<td data-label="Kwartaal">Q${r.kwartaal}</td><td class="r" data-label="Excl. btw">${euro(r.netto)}</td>` +
        `<td class="r" data-label="Tarief">${r.tarief}%</td><td class="r" data-label="Btw">${euro(b)}</td>` +
        `<td class="acties-cel">${bijlageKnop("omzet", r, label)}<button class="btn btn-ghost btn-klein" type="button" data-actie="bewerk-omzet" data-id="${esc(r.id)}" aria-label="Bewerk ${label}">Bewerk</button> ` +
        `<button class="btn btn-ghost btn-klein btn-gevaar" type="button" data-actie="verwijder-omzet" data-id="${esc(r.id)}" aria-label="Verwijder ${label}">Verwijder</button></td></tr>`;
    }).join("");
    $("tfoot-omzet").innerHTML = rijen.length
      ? `<tr><td colspan="3" data-label="Totaal">Totaal${f ? " Q" + f : ""}${zoekActief("omzet") ? " (gefilterd)" : ""}</td><td class="r" data-label="Excl. btw">${euro(netto / 100)}</td><td></td><td class="r" data-label="Btw">${euro(btw / 100)}</td><td></td></tr>` : "";
    $("leeg-omzet").hidden = rijen.length > 0;
  }

  function verlegdBadge(r) {
    const regio = B.verlegdRegio(r);
    if (!regio) return "";
    return regio === "non_eu"
      ? '<span class="badge b-verlegd">verlegd buiten EU · 4a</span>'
      : '<span class="badge b-verlegd">verlegd EU · 4b</span>';
  }

  // Alleen eigen bijlage-urls worden een link; alles anders wordt genegeerd.
  const BON_URL = /^\/api\/bon\?id=[0-9a-f-]{36}$/;
  function factuurLink(r, label) {
    if (!r.factuur_url || !BON_URL.test(r.factuur_url)) return "";
    return `<a class="badge b-bron b-link" href="${esc(r.factuur_url)}" target="_blank" rel="noopener noreferrer" aria-label="Factuur of bon bij ${label} openen (nieuw tabblad)">factuur</a>`;
  }

  // Snelle actie: bijlage direct bij een regel zonder bijlage uploaden (zie #snel-bon).
  function bijlageKnop(tabel, r, label) {
    if (T.heeftBijlage(tabel, r)) return "";
    return `<button class="btn btn-ghost btn-klein btn-bijlage" type="button" data-actie="bijlage" data-tabel="${tabel}" data-id="${esc(r.id)}" aria-label="Bijlage toevoegen aan ${label}">+ Bijlage</button> `;
  }

  function renderKosten() {
    const f = state.filter.kosten;
    const rijen = selectie("kosten");
    renderZoekbalk("kosten", rijen.length);
    let netto = 0, btw = 0;
    $("tbody-kosten").innerHTML = rijen.map((r) => {
      netto += Math.round(r.netto * 100); btw += Math.round(r.btw * 100);
      const label = esc(r.omschrijving);
      return `<tr><td data-label="Datum">${datumNl(r.datum)}</td>` +
        `<td data-label="Omschrijving">${label}${bedrijfBadge(r)}${r.voorStart ? '<span class="badge b-start">vóór start</span>' : ""}${verlegdBadge(r)}${factuurLink(r, label)}</td>` +
        `<td data-label="Kwartaal">Q${r.kwartaal}</td><td class="r" data-label="Excl. btw">${euro(r.netto)}</td>` +
        `<td class="r" data-label="Voorbelasting">${euro(r.btw)}${r.verlegd ? `<span class="klein">(${euro(Math.round(Math.round(r.netto * 100) * B.VERLEGD_TARIEF / 100) / 100)} verlegd)</span>` : ""}</td>` +
        `<td class="acties-cel">${bijlageKnop("kosten", r, label)}<button class="btn btn-ghost btn-klein" type="button" data-actie="bewerk-kosten" data-id="${esc(r.id)}" aria-label="Bewerk ${label}">Bewerk</button> ` +
        `<button class="btn btn-ghost btn-klein btn-gevaar" type="button" data-actie="verwijder-kosten" data-id="${esc(r.id)}" aria-label="Verwijder ${label}">Verwijder</button></td></tr>`;
    }).join("");
    $("tfoot-kosten").innerHTML = rijen.length
      ? `<tr><td colspan="3" data-label="Totaal">Totaal${f ? " Q" + f : ""}${zoekActief("kosten") ? " (gefilterd)" : ""}</td><td class="r" data-label="Excl. btw">${euro(netto / 100)}</td><td class="r" data-label="Voorbelasting">${euro(btw / 100)}</td><td></td></tr>` : "";
    $("leeg-kosten").hidden = rijen.length > 0;
  }

  function renderIb({ jaar, ib }) {
    const w = $("ib-waarschuwing");
    $("ib-filter-melding").hidden = !isDeel();
    const { params: tarieven, tariefjaar } = B.parameters(state.jaar);
    w.hidden = !ib || ib.exact;
    if (ib && !ib.exact) w.textContent = `Voor ${state.jaar} zijn nog geen tarieven en aftrekposten ingebouwd; de berekening gebruikt die van ${tariefjaar}.`;

    const i = state.boek.instellingen;
    const form = $("form-instellingen");
    if (!form.contains(document.activeElement)) {
      $("in-start").value = i.startdatum;
      $("in-uren").checked = !!i.urencriterium;
      $("in-starter").checked = !!i.starter;
      $("in-extra").value = i.extraWinst || "";
    }

    const rij = (label, waarde, klasse) => `<tr${klasse ? ` class="${klasse}"` : ""}><td>${label}</td><td class="r">${waarde}</td></tr>`;
    const sectie = (t) => `<tr class="sectie"><td colspan="2">${t}</td></tr>`;
    const min = (n) => `<span class="min">− ${euro(n)}</span>`;
    if (!ib) {
      // Deelweergave: wel omzet, kosten en winst van deze handelsnaam; geen aftrekposten of belasting.
      $("ib-tabel").innerHTML = sectie("Winst " + esc(state.bedrijf)) +
        rij("Omzet excl. btw", euro(jaar.omzetNetto)) +
        rij("Kosten excl. btw", min(jaar.kostenNetto)) +
        rij("<strong>Fiscale winst</strong>", `<strong class="${jaar.winst < 0 ? "negatief" : ""}">${euro(jaar.winst)}</strong>`);
      $("ib-noten").innerHTML = "<li>Zelfstandigenaftrek, startersaftrek, MKB-winstvrijstelling en belastingschijven worden berekend over de winst van beide handelsnamen samen.</li>";
      return;
    }
    let html = sectie("Winst") +
      rij("Omzet excl. btw", euro(jaar.omzetNetto)) +
      rij("Kosten excl. btw", min(jaar.kostenNetto)) +
      (ib.winst !== jaar.winst ? rij("Verwachte extra winst", euro(ib.winst - jaar.winst)) : "") +
      rij("<strong>Fiscale winst</strong>", `<strong>${euro(ib.winst)}</strong>`) +
      sectie("Ondernemersaftrek") +
      rij("Zelfstandigenaftrek", min(ib.zelfstandigenaftrek)) +
      rij("Startersaftrek", min(ib.startersaftrek)) +
      rij(`MKB-winstvrijstelling ${pct(tarieven.mkbVrijstelling)}`, min(ib.mkbVrijstelling)) +
      rij("<strong>Belastbare winst</strong>", `<strong>${euro(ib.belastbaar)}</strong>`) +
      sectie("Inkomstenbelasting box 1");
    for (const s of ib.schijven) {
      const tot = s.tot === Infinity ? "daarboven" : "tot " + euro(s.tot);
      html += rij(`${pct(s.tarief)} over ${euro(s.inkomen)} <span class="klein">schijf ${tot}</span>`, euro(s.belasting));
    }
    html += rij("Heffing vóór kortingen", euro(ib.bruto)) +
      rij("Algemene heffingskorting", min(ib.algemeneHeffingskorting)) +
      rij("Arbeidskorting", min(ib.arbeidskorting)) +
      rij("<strong>Inkomstenbelasting</strong>", `<strong>${euro(ib.inkomstenbelasting)}</strong>`) +
      rij(`Bijdrage Zvw ${pct(tarieven.zvw.perc)}`, euro(ib.zvw)) +
      rij("Totaal te betalen (indicatie)", euro(ib.totaal), "totaal") +
      rij(`<span class="klein">Gemiddeld ${pct(ib.effectief)} van de winst</span>`, "");
    $("ib-tabel").innerHTML = html;

    $("ib-noten").innerHTML =
      "<li>Indicatie op basis van de winst tot nu toe, voor een ondernemer onder de AOW-leeftijd zonder partner, overige inkomsten of andere aftrekposten (KIA, FOR, hypotheek).</li>" +
      `<li>Tarieven en bedragen ${tariefjaar}: Belastingdienst. De heffing is inclusief premies volksverzekeringen (${pct(tarieven.schijven[0].tarief)} in de eerste schijf). De Zvw-bijdrage wordt apart opgelegd.</li>` +
      (tarieven.opmerking ? `<li>${esc(tarieven.opmerking)}</li>` : "") +
      "<li>Investeringen boven € 450 per stuk schrijf je af in plaats van ze in één keer als kosten te nemen; houd daar rekening mee bij het invoeren van kosten.</li>" +
      "<li>Geen belastingadvies. Laat de definitieve aangifte controleren door een boekhouder of de Belastingdienst.</li>";
  }

  // ---------- tabs ----------
  const TABS = ["btw", "omzet", "kosten", "ib"];
  function kiesTab(naam, focus) {
    state.tab = naam;
    for (const t of TABS) {
      const actief = t === naam;
      const knop = $("tab-" + t);
      knop.setAttribute("aria-selected", String(actief));
      knop.tabIndex = actief ? 0 : -1;
      $("paneel-" + t).hidden = !actief;
      if (actief && focus) knop.focus();
    }
  }

  // ---------- formulieren ----------
  function toonForm(id) {
    const f = $(id);
    f.hidden = false;
    f.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  function omzetHint() {
    const netto = Number($("oz-netto").value) || 0;
    const t = Number($("oz-tarief").value) || 0;
    const btw = Math.round(netto * t) / 100;
    $("oz-hint").textContent = netto ? `Btw ${euro(btw)} · totaal incl. btw ${euro(netto + btw)}` : "";
  }

  function openOmzetForm(r) {
    $("oz-titel").textContent = r ? "Omzet bewerken" : "Omzet toevoegen";
    $("oz-id").value = r ? r.id : "";
    $("oz-datum").value = r ? r.datum : (state.jaar === huidigJaar ? vandaagIso() : `${state.jaar}-01-01`);
    $("oz-datum").min = `${state.jaar}-01-01`; $("oz-datum").max = `${state.jaar}-12-31`;
    $("oz-omschrijving").value = r ? r.omschrijving : "";
    $("oz-klant").value = r ? r.klant || "" : "";
    $("oz-netto").value = r ? r.netto : "";
    $("oz-tarief").value = r ? String(r.tarief) : "21";
    $("oz-bedrijf").value = r ? B.bedrijfVan(r) : (isDeel() ? state.bedrijf : B.STANDAARD_BEDRIJF);
    omzetHint();
    toonForm("form-omzet");
    $("oz-omschrijving").focus();
  }

  function kostenHint() {
    const d = $("ko-datum").value;
    const start = state.boek.instellingen.startdatum;
    const delen = [];
    const regio = verlegdRegioVanSelect();
    if (regio) {
      const netto = Number($("ko-netto").value) || 0;
      const btw = Math.round(Math.round(netto * 100) * B.VERLEGD_TARIEF / 100) / 100;
      delen.push(`Btw verlegd: je betaalt € 0,00 btw aan de leverancier. Het dashboard rekent ${euro(btw)} (21%) mee in rubriek ${regio === "non_eu" ? "4a" : "4b"} en 5a, en trekt dezelfde btw af in 5b.`);
    }
    if ($("ko-voorstart").checked) delen.push(`Telt mee in de btw-aangifte van Q${$("ko-kwartaal").value}.`);
    else if (d && d < start) delen.push(`Deze datum ligt vóór de startdatum (${datumNl(start)}); vink "voorbelasting van vóór de startdatum" aan om de btw mee te nemen.`);
    $("ko-hint").textContent = delen.join(" ");
  }

  // Selectwaarden: "21" | "9" | "0" | "" (handmatig) | "verlegd-eu" | "verlegd-non_eu".
  function verlegdRegioVanSelect() {
    const t = $("ko-tarief").value;
    return t === "verlegd-eu" ? "eu" : t === "verlegd-non_eu" ? "non_eu" : null;
  }

  function kostenBtwAuto() {
    const t = $("ko-tarief").value;
    const verlegd = !!verlegdRegioVanSelect();
    $("ko-btw").readOnly = verlegd;
    if (verlegd) { $("ko-btw").value = "0.00"; kostenHint(); return; }
    if (t === "") return;
    const netto = Number($("ko-netto").value) || 0;
    $("ko-btw").value = netto ? (Math.round(netto * Number(t)) / 100).toFixed(2) : "";
  }

  // ---------- bijlage (factuur / bon) ----------
  const BON_MAX_BYTES = 4 * 1024 * 1024;
  const BON_DOEL_BYTES = 500 * 1024;
  const BON_MAX_ZIJDE = 1600;
  const bon = { huidig: "", verwijder: false, klaar: null, bezig: null };

  const kb = (n) => (n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
  const BON_STANDAARDHINT = "Optioneel. Foto's worden automatisch verkleind (max. 1600 px, ongeveer 200 – 500 KB). PDF: max. 4 MB.";

  function bonHint(tekst, soort) {
    const h = $("ko-bon-hint");
    h.textContent = tekst;
    h.className = "hint" + (soort ? " " + soort : "");
  }

  function renderBonHuidig() {
    const toonHuidig = !!bon.huidig && !bon.verwijder && !bon.klaar;
    $("ko-bon-huidig").hidden = !toonHuidig;
    if (toonHuidig) $("ko-bon-link").href = bon.huidig;
  }

  function resetBon(huidigeUrl) {
    bon.huidig = huidigeUrl; bon.verwijder = false; bon.klaar = null; bon.bezig = null;
    $("ko-bon").value = "";
    bonHint(BON_STANDAARDHINT);
    renderBonHuidig();
  }

  async function laadBitmap(file) {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (e) {
      // Fallback via data-url (blob:-urls zijn door de CSP niet toegestaan voor <img>).
      const url = await new Promise((ok, mis) => {
        const fr = new FileReader();
        fr.onload = () => ok(fr.result); fr.onerror = () => mis(fr.error);
        fr.readAsDataURL(file);
      });
      return await new Promise((ok, mis) => {
        const img = new Image();
        img.onload = () => ok(img); img.onerror = () => mis(new Error("decode"));
        img.src = url;
      });
    }
  }

  async function comprimeerAfbeelding(file) {
    let bmp;
    try { bmp = await laadBitmap(file); }
    catch (e) { throw new Error("Deze foto kan in deze browser niet worden gelezen (HEIC?). Kies een JPG of PNG, of een PDF."); }
    const breed = bmp.width, hoog = bmp.height;
    let zijde = BON_MAX_ZIJDE, kwaliteit = 0.8, blob = null, geschaald = false;
    for (let poging = 0; poging < 5; poging++) {
      const schaal = Math.min(1, zijde / Math.max(breed, hoog));
      geschaald = schaal < 1;
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(breed * schaal)); c.height = Math.max(1, Math.round(hoog * schaal));
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", kwaliteit));
      if (!blob) throw new Error("Foto verkleinen is mislukt.");
      if (blob.size <= BON_DOEL_BYTES) break;
      kwaliteit = Math.max(0.5, kwaliteit - 0.1);
      if (poging >= 1) zijde = Math.round(zijde * 0.85);
    }
    if (bmp.close) bmp.close();
    // Kleine bestanden die al klein genoeg zijn niet opnieuw coderen.
    if (!geschaald && (file.type === "image/jpeg" || file.type === "image/png") && file.size <= blob.size && file.size <= BON_MAX_BYTES) return file;
    return blob;
  }

  async function verwerkBon(file) {
    const naam = (file.name || "").toLowerCase();
    const isPdf = file.type === "application/pdf" || naam.endsWith(".pdf");
    const isAfbeelding = file.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp)$/.test(naam);
    if (!isPdf && !isAfbeelding) throw new Error("Alleen PDF of foto (JPG, PNG, WebP, HEIC) is toegestaan.");
    if (isPdf) {
      if (file.size > BON_MAX_BYTES) throw new Error(`Deze PDF is ${kb(file.size)}; het maximum is 4 MB. Maak er een foto of schermafbeelding van (die wordt automatisch verkleind) of verklein de PDF eerst.`);
      return { blob: file, tekst: `PDF klaar om te uploaden (${kb(file.size)}).` };
    }
    const blob = await comprimeerAfbeelding(file);
    if (blob.size > BON_MAX_BYTES) throw new Error("Deze foto blijft te groot, ook na verkleinen. Kies een andere foto.");
    const tekst = blob === file ? `Foto klaar om te uploaden (${kb(blob.size)}).` : `Foto verkleind van ${kb(file.size)} naar ${kb(blob.size)}.`;
    return { blob, tekst };
  }

  async function uploadBon(blob) {
    const res = await verzoek("/api/bon", { method: "POST", headers: { "Content-Type": blob.type || "application/octet-stream" }, body: blob });
    return res.url;
  }

  function openKostenForm(r) {
    $("ko-titel").textContent = r ? "Kosten bewerken" : "Kosten toevoegen";
    $("ko-id").value = r ? r.id : "";
    $("ko-datum").value = r ? r.datum : (state.jaar === huidigJaar ? vandaagIso() : `${state.jaar}-01-01`);
    $("ko-datum").min = `${state.jaar - 1}-01-01`; $("ko-datum").max = `${state.jaar}-12-31`;
    $("ko-omschrijving").value = r ? r.omschrijving : "";
    $("ko-netto").value = r ? r.netto : "";
    const regio = r ? B.verlegdRegio(r) : null;
    $("ko-tarief").value = r ? (regio ? "verlegd-" + regio : "") : "21";
    $("ko-btw").value = r ? r.btw : "";
    $("ko-bedrijf").value = r ? B.bedrijfVan(r) : (isDeel() ? state.bedrijf : B.STANDAARD_BEDRIJF);
    $("ko-btw").readOnly = !!regio;
    $("ko-voorstart").checked = r ? !!r.voorStart : false;
    $("ko-kwartaal").value = String(r ? r.kwartaal : startKwartaal());
    $("ko-kw-veld").hidden = !$("ko-voorstart").checked;
    state.voorStartHandmatig = !!r;
    resetBon(r && BON_URL.test(r.factuur_url || "") ? r.factuur_url : "");
    kostenHint();
    toonForm("form-kosten");
    $("ko-omschrijving").focus();
  }

  function openAangifteForm(q) {
    const k = berekeningen().jaar.kwartalen[q - 1];
    const a = state.boek.aangiften[q] || {};
    const bron = k.aangegeven || k.berekend;
    $("af-titel").textContent = `Aangifte Q${q} ${state.jaar} vastleggen`;
    $("af-kw").value = q;
    $("af-datum").value = a.datum || "";
    $("af-omzet").value = a.omzetNetto ?? bron.omzetNetto;
    $("af-btwomzet").value = a.btwOmzet ?? bron.btwOmzet;
    $("af-voorbel").value = a.voorbelasting ?? bron.voorbelasting;
    $("af-kosten").value = a.kostenNetto ?? (k.aangegeven ? k.aangegeven.kostenNetto : k.berekend.kostenNetto);
    $("af-notitie").value = a.notitie || "";
    $("af-ingediend").checked = a.ingediend !== undefined ? !!a.ingediend : true;
    $("af-voldaan").checked = !!a.voldaan;
    toonForm("form-aangifte");
    $("af-datum").focus();
  }

  const num = (id) => $(id).value;

  // ---------- snelle bijlage vanuit de tabel ----------
  let snel = null;
  function itemVoorOpslaan(tabel, r, factuurUrl) {
    if (tabel === "omzet") {
      return { id: r.id, datum: r.datum, omschrijving: r.omschrijving, klant: r.klant || "", netto: r.netto, tarief: r.tarief, bedrijf: B.bedrijfVan(r), factuur_url: factuurUrl };
    }
    const regio = B.verlegdRegio(r);
    return {
      id: r.id, datum: r.datum, omschrijving: r.omschrijving, bedrijf: B.bedrijfVan(r), netto: r.netto, btw: r.btw,
      voorStart: !!r.voorStart, kwartaal: r.kwartaal, verlegd: !!regio, verlegdRegio: regio || undefined, factuur_url: factuurUrl,
    };
  }
  $("snel-bon").addEventListener("change", async () => {
    const file = $("snel-bon").files[0];
    const doel = snel;
    snel = null;
    $("snel-bon").value = "";
    if (!file || !doel) return;
    const r = state.boek[doel.tabel].find((x) => x.id === doel.id);
    if (!r) return;
    let nieuweUrl = "";
    try {
      toon("Bijlage verwerken…");
      const { blob } = await verwerkBon(file);
      nieuweUrl = await uploadBon(blob);
      await opslaan(doel.tabel + ".opslaan", { item: itemVoorOpslaan(doel.tabel, r, nieuweUrl) });
      nieuweUrl = "";
      toon("Bijlage toegevoegd.");
    } catch (err) {
      if (nieuweUrl) fetch(nieuweUrl, { method: "DELETE" }).catch(() => {});
      toon(err.message || "Bijlage toevoegen mislukt.", "fout");
    }
  });

  // ---------- export (CSV en PDF via afdrukoverzicht) ----------
  const exportSel = () => ({ bedrijf: state.bedrijf, kwartaal: state.exportPeriode });
  const periodeNaam = (q) => (q ? `Q${q} ${state.jaar}` : `heel ${state.jaar}`);

  function renderExport() {
    const sel = exportSel();
    const { omzet, kosten } = T.exportRijen(state.boek, sel);
    $("export-periode").value = String(state.exportPeriode);
    const wie = isDeel() ? state.bedrijf : "MVDBmedia en Kampr samen";
    $("export-scope").textContent = `${periodeNaam(sel.kwartaal)} · ${wie} · ${omzet.length} omzet- en ${kosten.length} kostenregels`;
    $("export-hint").textContent = isDeel()
      ? `Deze export bevat alleen ${state.bedrijf}. De btw-aangifte loopt over beide bedrijven samen; kies 'Alles' voor de volledige aangifte.`
      : (sel.kwartaal ? "Een export van het hele kwartaal vinkt 'Kwartaal geëxporteerd' in de checklist automatisch af." : "");
  }

  function downloadCsv() {
    const sel = exportSel();
    const csv = T.bouwCsv(state.boek, sel);
    const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = T.exportBestandsnaam(state.jaar, sel, "csv");
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toon(`CSV gedownload (${periodeNaam(sel.kwartaal)}).`);
    markeerGeexporteerd(sel);
  }

  // Alleen een volledige export (beide bedrijven) van één kwartaal telt voor de checklist.
  function markeerGeexporteerd(sel) {
    if (!sel.kwartaal || sel.bedrijf !== "alles") return;
    if (((state.boek.checklist || {})[sel.kwartaal] || {}).geexporteerd) return;
    probeer(() => opslaan("checklist.zet", { kwartaal: sel.kwartaal, sleutel: "geexporteerd", waarde: true }));
  }

  const dmj = (iso) => T.datumDmj(iso);
  function bouwPrintHtml(sel) {
    const { omzet, kosten } = T.exportRijen(state.boek, sel);
    const jaarCalc = B.berekenJaar(B.filterBoek(state.boek, state.bedrijf));
    const kw = jaarCalc.kwartalen.filter((k) => !sel.kwartaal || k.kwartaal === sel.kwartaal);
    const deel = isDeel();
    const wie = deel ? state.bedrijf : "MVDBmedia en Kampr";
    const c = (n) => Math.round(Number(n) * 100);
    let sO = 0, s5a = 0, s5b = 0, sSaldo = 0;
    const btwRijen = kw.map((k) => {
      const m = k.berekend;
      sO += c(m.omzetNetto); s5a += c(m.btwOmzet); s5b += c(m.voorbelasting); sSaldo += c(m.btwOmzet) - c(m.voorbelasting);
      const status = deel ? "—" : { open: "Open", ingediend: "Ingediend", voldaan: "Voldaan" }[k.status];
      const saldo = Math.round(c(m.btwOmzet) - c(m.voorbelasting)) / 100;
      return `<tr><td>Q${k.kwartaal}</td><td class="r">${euro(m.omzetNetto)}</td><td class="r">${euro(m.btwOmzet)}</td><td class="r">${euro(m.voorbelasting)}</td>` +
        `<td class="r">${euro(m.verlegd.btw)}</td><td class="r">${euro(saldo)}</td><td>${status}</td></tr>`;
    }).join("");
    const nO = omzet.reduce((s, r) => s + c(r.netto), 0), nOb = omzet.reduce((s, r) => s + c(T.omzetBtw(r)), 0);
    const nK = kosten.reduce((s, r) => s + c(r.netto), 0), nKb = kosten.reduce((s, r) => s + c(r.btw), 0);
    const oRijen = omzet.map((r) => `<tr><td>${dmj(r.datum)}</td><td>${esc(r.omschrijving)}${r.klant ? ` · ${esc(r.klant)}` : ""}${deel ? "" : ` <span class="p-bedrijf">${esc(B.bedrijfVan(r))}</span>`}</td>` +
      `<td>Q${r.kwartaal}</td><td class="r">${euro(r.netto)}</td><td class="r">${r.tarief}%</td><td class="r">${euro(T.omzetBtw(r))}</td></tr>`).join("");
    const kRijen = kosten.map((r) => {
      const regio = B.verlegdRegio(r);
      const merk = [regio === "non_eu" ? "verlegd 4a" : regio === "eu" ? "verlegd 4b" : "", r.voorStart ? "vóór start" : "", T.heeftBijlage("kosten", r) ? "" : "zonder bijlage"].filter(Boolean).join(", ");
      return `<tr><td>${dmj(r.datum)}</td><td>${esc(r.omschrijving)}${deel ? "" : ` <span class="p-bedrijf">${esc(B.bedrijfVan(r))}</span>`}</td><td>Q${r.kwartaal}</td>` +
        `<td class="r">${euro(r.netto)}</td><td class="r">${euro(r.btw)}</td><td>${esc(merk)}</td></tr>`;
    }).join("");
    const vandaag = dmj(vandaagIso());
    return `<header class="p-kop"><h1>Boekhouding ${esc(wie)}</h1><p>${esc(periodeNaam(sel.kwartaal))} · gegenereerd op ${vandaag}</p></header>` +
      (deel ? `<p class="p-noot">Deze export bevat alleen ${esc(state.bedrijf)}. De btw-aangifte loopt over beide bedrijven samen; de bedragen hieronder zijn een deelcijfer en geen aangifte.</p>` : "") +
      `<h2>Btw-samenvatting</h2><table><thead><tr><th>Kwartaal</th><th class="r">Omzet excl. btw</th><th class="r">Verschuldigd (5a)</th><th class="r">Voorbelasting (5b)</th><th class="r">Waarvan verlegd</th><th class="r">Saldo</th><th>Status</th></tr></thead>` +
      `<tbody>${btwRijen}</tbody><tfoot><tr><td>Totaal</td><td class="r">${euro(sO / 100)}</td><td class="r">${euro(s5a / 100)}</td><td class="r">${euro(s5b / 100)}</td><td></td><td class="r">${euro(sSaldo / 100)}</td><td></td></tr></tfoot></table>` +
      `<p class="p-noot">Saldo = verschuldigde btw min voorbelasting, berekend uit de administratie. Positief = betalen, negatief = terugkrijgen.</p>` +
      `<h2>Omzet</h2><table><thead><tr><th>Datum</th><th>Omschrijving</th><th>Kw.</th><th class="r">Excl. btw</th><th class="r">Tarief</th><th class="r">Btw</th></tr></thead><tbody>${oRijen || '<tr><td colspan="6">Geen omzet in deze periode.</td></tr>'}</tbody>` +
      `<tfoot><tr><td colspan="3">Totaal</td><td class="r">${euro(nO / 100)}</td><td></td><td class="r">${euro(nOb / 100)}</td></tr></tfoot></table>` +
      `<h2>Kosten</h2><table><thead><tr><th>Datum</th><th>Omschrijving</th><th>Kw.</th><th class="r">Excl. btw</th><th class="r">Voorbelasting</th><th>Opmerking</th></tr></thead><tbody>${kRijen || '<tr><td colspan="6">Geen kosten in deze periode.</td></tr>'}</tbody>` +
      `<tfoot><tr><td colspan="3">Totaal</td><td class="r">${euro(nK / 100)}</td><td class="r">${euro(nKb / 100)}</td><td></td></tr></tfoot></table>`;
  }

  function printOverzicht() {
    const sel = exportSel();
    const oudeTitel = document.title;
    $("print-root").innerHTML = bouwPrintHtml(sel);
    document.body.classList.add("printen");
    document.title = T.exportBestandsnaam(state.jaar, sel, "pdf").replace(/\.pdf$/, "");
    const klaar = () => {
      document.body.classList.remove("printen");
      document.title = oudeTitel;
      $("print-root").innerHTML = "";
      window.removeEventListener("afterprint", klaar);
    };
    window.addEventListener("afterprint", klaar);
    window.print();
    markeerGeexporteerd(sel);
  }

  // ---------- facturen importeren ----------
  function nettoVanDocument(doc) {
    const sub = (doc.regels || []).reduce((s, r) => s + (Number(r.aantal) || 0) * (Number(r.stukprijs) || 0), 0);
    const k = doc.korting || {};
    let korting = 0;
    if (k.type === "bedrag") korting = Number(k.waarde) || 0;
    else if (k.type === "percentage") korting = (sub * (Number(k.waarde) || 0)) / 100;
    return Math.round(Math.max(0, sub - Math.min(korting, sub)) * 100) / 100;
  }

  async function importeerFacturen() {
    const knop = $("import-facturen");
    knop.disabled = true;
    try {
      const { documenten } = await verzoek("/api/documenten");
      const items = [];
      for (const d of documenten || []) {
        if (d.type !== "factuur" || String(d.datum || "").slice(0, 4) !== String(state.jaar)) continue;
        const netto = nettoVanDocument(d);
        const tarief = d.btwVerlegd ? 0 : Number(d.btwTarief ?? 21);
        if (!netto || ![0, 9, 21].includes(tarief)) continue;
        const kl = d.klant || {};
        items.push({
          bron: "factuur:" + d.nummer,
          datum: d.datum,
          omschrijving: `Factuur ${d.nummer}${d.btwVerlegd ? " (btw verlegd)" : ""}`,
          klant: kl.bedrijf || kl.contact || "",
          netto, tarief,
        });
      }
      if (!items.length) { toon(`Geen facturen van ${state.jaar} gevonden in de factuurgenerator.`); return; }
      const { info } = await opslaan("omzet.importeer", { items });
      toon(`${info.toegevoegd} factuur/facturen toegevoegd, ${info.overgeslagen} al aanwezig${info.ongeldig ? `, ${info.ongeldig} overgeslagen` : ""}.`);
    } catch (e) {
      toon(e.message || "Importeren mislukt.", "fout");
    } finally {
      knop.disabled = false;
    }
  }

  // ---------- events ----------
  document.addEventListener("click", (e) => {
    const el = e.target.closest("button");
    if (!el) return;

    if (el.dataset.tab) return kiesTab(el.dataset.tab);
    if (el.dataset.openjaar) { kiesJaar(Number(el.dataset.openjaar)); $("jaar-select").focus(); return; }
    if (el.dataset.filter !== undefined && el.dataset.tabel) {
      state.filter[el.dataset.tabel] = Number(el.dataset.filter);
      state.heelJaar[el.dataset.tabel] = false;
      renderFilters(); renderLijsten();
      return;
    }
    if (el.dataset.sluit) { $(el.dataset.sluit).hidden = true; return; }
    if (el.dataset.zb) {
      const z = state.zoek[el.dataset.zb];
      z.zonderBijlage = !z.zonderBijlage;
      renderLijsten();
      return;
    }
    if (el.dataset.reset) { resetZoek(el.dataset.reset); return; }
    if (el.dataset.heeljaar) {
      const t = el.dataset.heeljaar;
      state.heelJaar[t] = !state.heelJaar[t];
      renderLijsten();
      const nieuw = document.querySelector(`#vergelijk-${t} [data-heeljaar]`);
      if (nieuw) nieuw.focus();
      return;
    }
    if (el.dataset.splits) {
      state.splits = el.dataset.splits === "aan";
      const kaartId = el.closest(".vergelijk").id;
      renderLijsten();
      const nieuw = document.querySelector(`#${kaartId} [data-splits="${el.dataset.splits}"]`);
      if (nieuw) nieuw.focus();
      return;
    }
    if (el.dataset.periode) {
      state.periode = el.dataset.periode;
      const kaartId = el.closest(".vergelijk").id;
      renderLijsten();
      const nieuw = document.querySelector(`#${kaartId} [data-periode="${el.dataset.periode}"]`);
      if (nieuw) nieuw.focus();
      return;
    }

    switch (el.dataset.actie) {
      case "export-csv": downloadCsv(); break;
      case "export-pdf": printOverzicht(); break;
      case "bijlage":
        snel = { tabel: el.dataset.tabel, id: el.dataset.id };
        $("snel-bon").click();
        break;
      case "toon-zonder-bijlage": {
        state.zoek.kosten = { zoek: "", type: "", zonderBijlage: true };
        state.filter.kosten = Number(el.dataset.kw);
        $("zoek-kosten").value = ""; $("type-kosten").value = "";
        kiesTab("kosten");
        renderFilters(); renderLijsten();
        break;
      }
      case "aangifte": openAangifteForm(Number(el.dataset.kw)); break;
      case "bewerk-omzet": openOmzetForm(state.boek.omzet.find((r) => r.id === el.dataset.id)); break;
      case "bewerk-kosten": openKostenForm(state.boek.kosten.find((r) => r.id === el.dataset.id)); break;
      case "verwijder-omzet":
        if (confirm("Deze omzetregel verwijderen?")) probeer(() => opslaan("omzet.verwijder", { id: el.dataset.id }).then(() => toon("Verwijderd.")));
        break;
      case "verwijder-kosten":
        if (confirm("Deze kostenregel verwijderen?")) probeer(() => opslaan("kosten.verwijder", { id: el.dataset.id }).then(() => toon("Verwijderd.")));
        break;
    }
  });

  document.addEventListener("input", (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.zoek) {
      state.zoek[el.dataset.zoek].zoek = el.value.slice(0, 80);
      renderLijsten();
    }
  });

  document.addEventListener("change", (e) => {
    const cb = e.target;
    if (cb.dataset && cb.dataset.type) {
      state.zoek[cb.dataset.type].type = cb.value;
      renderLijsten();
      return;
    }
    if (cb.id === "export-periode") {
      state.exportPeriode = Number(cb.value) || 0;
      renderExport();
      return;
    }
    if (cb.dataset && cb.dataset.check) {
      const q = Number(cb.dataset.kw);
      probeer(() => opslaan("checklist.zet", { kwartaal: q, sleutel: cb.dataset.check, waarde: cb.checked })).then((r) => { if (!r) render(); });
      return;
    }
    if (!cb.dataset || !cb.dataset.status) return;
    const q = Number(cb.dataset.kw);
    const kaart = cb.closest(".kw");
    let ingediend = kaart.querySelector('[data-status="ingediend"]').checked;
    let voldaan = kaart.querySelector('[data-status="voldaan"]').checked;
    if (cb.dataset.status === "voldaan" && voldaan) ingediend = true;
    if (cb.dataset.status === "ingediend" && !ingediend) voldaan = false;
    probeer(() => opslaan("aangifte.status", { kwartaal: q, ingediend, voldaan })).then((r) => { if (!r) render(); });
  });

  $("tab-btw").parentElement.addEventListener("keydown", (e) => {
    const i = TABS.indexOf(state.tab);
    if (e.key === "ArrowRight") { e.preventDefault(); kiesTab(TABS[(i + 1) % TABS.length], true); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); kiesTab(TABS[(i + TABS.length - 1) % TABS.length], true); }
    else if (e.key === "Home") { e.preventDefault(); kiesTab(TABS[0], true); }
    else if (e.key === "End") { e.preventDefault(); kiesTab(TABS[TABS.length - 1], true); }
  });

  $("nieuw-omzet").addEventListener("click", () => openOmzetForm(null));
  $("nieuw-kosten").addEventListener("click", () => openKostenForm(null));
  $("import-facturen").addEventListener("click", importeerFacturen);
  $("af-annuleer").addEventListener("click", () => { $("form-aangifte").hidden = true; });
  $("af-vul").addEventListener("click", () => {
    const k = berekeningen().jaar.kwartalen[Number($("af-kw").value) - 1].berekend;
    $("af-omzet").value = k.omzetNetto; $("af-btwomzet").value = k.btwOmzet;
    $("af-voorbel").value = k.voorbelasting; $("af-kosten").value = k.kostenNetto;
  });

  $("oz-netto").addEventListener("input", omzetHint);
  $("oz-tarief").addEventListener("change", omzetHint);

  $("ko-netto").addEventListener("input", kostenBtwAuto);
  $("ko-tarief").addEventListener("change", kostenBtwAuto);
  $("ko-kwartaal").addEventListener("change", kostenHint);
  $("ko-voorstart").addEventListener("change", () => {
    state.voorStartHandmatig = true;
    $("ko-kw-veld").hidden = !$("ko-voorstart").checked;
    kostenHint();
  });
  $("ko-datum").addEventListener("change", () => {
    if (!state.voorStartHandmatig && state.boek) {
      const voor = $("ko-datum").value && $("ko-datum").value < state.boek.instellingen.startdatum;
      $("ko-voorstart").checked = !!voor;
      $("ko-kw-veld").hidden = !voor;
      if (voor) $("ko-kwartaal").value = String(startKwartaal());
    }
    kostenHint();
  });

  $("form-omzet").addEventListener("submit", (e) => {
    e.preventDefault();
    const item = {
      id: num("oz-id") || undefined, datum: num("oz-datum"), omschrijving: num("oz-omschrijving"),
      klant: num("oz-klant"), netto: num("oz-netto"), tarief: Number(num("oz-tarief")), bedrijf: $("oz-bedrijf").value,
    };
    probeer(() => opslaan("omzet.opslaan", { item })).then((r) => { if (r) { $("form-omzet").hidden = true; toon("Omzet opgeslagen."); } });
  });

  $("ko-bon").addEventListener("change", () => {
    const file = $("ko-bon").files[0];
    bon.klaar = null;
    if (!file) { bonHint(BON_STANDAARDHINT); renderBonHuidig(); return; }
    bonHint("Bestand verwerken…");
    const werk = verwerkBon(file).then(
      ({ blob, tekst }) => { if (bon.bezig === werk) { bon.klaar = blob; bonHint(tekst, "ok"); } },
      (err) => { if (bon.bezig === werk) { $("ko-bon").value = ""; bonHint(err.message || "Bestand verwerken mislukt.", "fout"); } },
    ).finally(() => { if (bon.bezig === werk) { bon.bezig = null; renderBonHuidig(); } });
    bon.bezig = werk;
    renderBonHuidig();
  });

  $("ko-bon-weg").addEventListener("click", () => {
    bon.verwijder = true;
    bonHint("De bijlage wordt verwijderd zodra je opslaat.");
    renderBonHuidig();
    $("ko-bon").focus();
  });

  $("form-kosten").addEventListener("submit", async (e) => {
    e.preventDefault();
    const knop = $("ko-opslaan");
    knop.disabled = true;
    let nieuweUrl = "";
    try {
      if (bon.bezig) await bon.bezig;
      const item = {
        id: num("ko-id") || undefined, datum: num("ko-datum"), omschrijving: num("ko-omschrijving"),
        bedrijf: $("ko-bedrijf").value, netto: num("ko-netto"), btw: num("ko-btw"), voorStart: $("ko-voorstart").checked, kwartaal: Number(num("ko-kwartaal")),
        verlegd: !!verlegdRegioVanSelect(), verlegdRegio: verlegdRegioVanSelect() || undefined,
      };
      // Zonder factuur_url blijft een bestaande bijlage op de server behouden; "" verwijdert hem.
      if (bon.klaar) {
        bonHint("Bijlage uploaden…");
        nieuweUrl = await uploadBon(bon.klaar);
        item.factuur_url = nieuweUrl;
      } else if (bon.verwijder) {
        item.factuur_url = "";
      }
      const r = await opslaan("kosten.opslaan", { item });
      if (r) { nieuweUrl = ""; $("form-kosten").hidden = true; toon("Kosten opgeslagen."); }
    } catch (err) {
      if (nieuweUrl) fetch(nieuweUrl, { method: "DELETE" }).catch(() => {});
      bonHint(BON_STANDAARDHINT);
      toon(err.message || "Er ging iets mis.", "fout");
    } finally {
      knop.disabled = false;
    }
  });

  $("form-aangifte").addEventListener("submit", (e) => {
    e.preventDefault();
    const aangifte = {
      datum: num("af-datum"), omzetNetto: num("af-omzet"), btwOmzet: num("af-btwomzet"), voorbelasting: num("af-voorbel"),
      kostenNetto: num("af-kosten"), notitie: num("af-notitie"), ingediend: $("af-ingediend").checked, voldaan: $("af-voldaan").checked,
    };
    probeer(() => opslaan("aangifte.opslaan", { kwartaal: Number(num("af-kw")), aangifte })).then((r) => { if (r) { $("form-aangifte").hidden = true; toon("Aangifte vastgelegd."); } });
  });

  $("form-instellingen").addEventListener("submit", (e) => {
    e.preventDefault();
    const instellingen = {
      startdatum: num("in-start"), urencriterium: $("in-uren").checked, starter: $("in-starter").checked, extraWinst: num("in-extra") || 0,
    };
    probeer(() => opslaan("instellingen.opslaan", { instellingen })).then((r) => { if (r) toon("Uitgangspunten opgeslagen."); });
  });

  $("jaar-select").addEventListener("change", () => kiesJaar(Number($("jaar-select").value)));

  const bedrijfFilter = $("bedrijf-filter");
  bedrijfFilter.addEventListener("click", (e) => {
    const knop = e.target.closest("[data-bedrijf]");
    if (knop) kiesBedrijf(knop.dataset.bedrijf);
  });
  bedrijfFilter.addEventListener("keydown", (e) => {
    const opties = ["alles", ...B.BEDRIJVEN];
    const i = opties.indexOf(state.bedrijf);
    let n = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") n = (i + 1) % opties.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") n = (i + opties.length - 1) % opties.length;
    if (n < 0) return;
    e.preventDefault();
    kiesBedrijf(opties[n], true);
  });

  // ---------- start ----------
  const jaren = [];
  for (let j = 2026; j <= Math.max(2026, huidigJaar); j++) jaren.push(j);
  $("jaar-select").innerHTML = jaren.map((j) => `<option value="${j}">${j}</option>`).join("");
  // Vanaf het dashboard: ?jaar=2026 opent dat boekjaar, ?nieuw=kosten meteen het bonformulier.
  const vraag = new URLSearchParams(location.search);
  const gevraagdJaar = Number(vraag.get("jaar"));
  try {
    const opgeslagen = localStorage.getItem("boek-bedrijf");
    if (opgeslagen && B.BEDRIJVEN.includes(opgeslagen)) state.bedrijf = opgeslagen;
  } catch {}
  for (const [tabel, types] of [["omzet", T.OMZET_TYPES], ["kosten", T.KOSTEN_TYPES]]) {
    $("type-" + tabel).innerHTML = types.map((t) => `<option value="${t.sleutel}">${t.label}</option>`).join("");
  }
  syncBedrijfKnoppen();
  kiesJaar(jaren.includes(gevraagdJaar) ? gevraagdJaar : state.jaar).then((ok) => {
    if (ok && vraag.get("nieuw") === "kosten") { kiesTab("kosten"); openKostenForm(null); }
  });
})();
