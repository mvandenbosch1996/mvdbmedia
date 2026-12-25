// functions/_lib/dagopvang.js
// Dagopvang van Ziggy: contract (vaste weekdagen, tarieven, tijden), vakantie-/feestdagperiodes,
// dagstatussen en betaalposten. Vaste dagen per kwartaal vooruit, flexibele dagen per maand achteraf.
// Pure functies; bedragen in euro's, intern in centen.

import { fout, tekst, geldigeDatum, geldigeTijd, parseBedrag, vandaag, plusDagen } from "./invoer.js";

export const geldigeMaand = (s) => typeof s === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(s);
export const METHODEN = ["Overboeking", "Tikkie", "Contant", "Incasso", "Anders"];
const STANDAARD_TARIEF = { vast: 11, flex: 12.5 };

const standaardInstellingen = (nu) => ({
  opvang: "Sophie", weekdagen: [2, 3, 4, 5], startdatum: `${vandaag(nu).slice(0, 7)}-01`, tarieven: [],
  brengtijd: "08:00", haaltijd: "17:30", ziekBetaald: true,
});

export function leegDagopvang(nu = new Date()) {
  return {
    instellingen: standaardInstellingen(nu),
    periodes: [],      // { id, naam, van, tot }
    uitzonderingen: {}, // "2026-12-24": "vast" | "flex" | "vervallen" | "ziek:vast" | "ziek:flex"
    betalingen: {},     // "V:2027-Q1" | "F:2026-12": { datum, bedrag, dagen, methode, notitie }
  };
}

const weekdag = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay() || 7; // 1 = maandag
const periodeVoor = (data, iso) => data.periodes.find((p) => p.van <= iso && iso <= p.tot) || null;
const contractDag = (data, iso) => iso >= data.instellingen.startdatum && data.instellingen.weekdagen.includes(weekdag(iso));

// Vult ontbrekende velden aan en zet de oude opslagvorm om (één tarief, true/false-uitzonderingen).
// Oude betalingen per maand ("2026-11") blijven staan en tellen als volledig betaalde maand.
export function normaliseer(data, nu = new Date()) {
  data.instellingen = { ...standaardInstellingen(nu), ...data.instellingen };
  data.instellingen.tarieven = data.instellingen.tarieven.map((t) =>
    ("bedrag" in t ? { vanaf: t.vanaf, vast: t.bedrag, flex: STANDAARD_TARIEF.flex } : t));
  for (const [iso, v] of Object.entries(data.uitzonderingen)) {
    if (v === false) data.uitzonderingen[iso] = "vervallen";
    else if (v === true) {
      if (contractDag(data, iso)) delete data.uitzonderingen[iso];
      else data.uitzonderingen[iso] = "flex";
    }
  }
  return data;
}

export function tariefVoor(data, maand) {
  const lijst = [...data.instellingen.tarieven].sort((a, b) => a.vanaf.localeCompare(b.vanaf));
  if (!lijst.length) return { ...STANDAARD_TARIEF };
  const t = lijst.filter((x) => x.vanaf <= maand).pop() || lijst[0];
  return { vast: t.vast, flex: t.flex };
}

// soort: "vast" | "flex" | "vervallen" | "vrij". telt: het tarief waartegen de dag wordt berekend (of null).
export function dagStatus(data, iso) {
  const periode = periodeVoor(data, iso);
  const u = Object.hasOwn(data.uitzonderingen, iso) ? data.uitzonderingen[iso] : null;
  const ziek = !!u && u.startsWith("ziek:");
  let soort = u ? (ziek ? u.slice(5) : u) : contractDag(data, iso) ? "vast" : "vrij";
  // In een vakantie- of feestdagperiode vervallen vaste dagen; alleen flexibel boeken kan.
  if (periode && soort === "vast") soort = "vervallen";
  const geboekt = soort === "vast" || soort === "flex";
  const telt = geboekt && (!ziek || data.instellingen.ziekBetaald) ? soort : null;
  return { soort, ziek: ziek && geboekt, periode: periode ? periode.naam : null, afwijkend: u !== null, telt };
}

export const isOpvangdag = (data, iso) => {
  const s = dagStatus(data, iso);
  return (s.soort === "vast" || s.soort === "flex") && !s.ziek;
};

const maandDagen = (maand) => {
  const [j, m] = maand.split("-").map(Number);
  const aantal = new Date(Date.UTC(j, m, 0)).getUTCDate();
  return Array.from({ length: aantal }, (_, i) => `${maand}-${String(i + 1).padStart(2, "0")}`);
};
const plusMaanden = (maand, n) => {
  const [j, m] = maand.split("-").map(Number);
  return new Date(Date.UTC(j, m - 1 + n, 1)).toISOString().slice(0, 7);
};
const kwartaalVan = (maand) => `${maand.slice(0, 4)}-Q${Math.ceil(Number(maand.slice(5)) / 3)}`;
const kwartaalMaanden = (kw) => [0, 1, 2].map((i) => `${kw.slice(0, 4)}-${String((Number(kw.slice(6)) - 1) * 3 + i + 1).padStart(2, "0")}`);

export function maandOverzicht(data, maand) {
  const dagen = maandDagen(maand).map((datum) => {
    const { telt, ...s } = dagStatus(data, datum);
    return { datum, weekdag: weekdag(datum), ...s };
  });
  return { maand, dagen };
}

// Dagen en bedrag (in centen) van één soort binnen een maand, tegen het tarief van die maand.
function telMaand(data, maand, soort) {
  const dagen = maandDagen(maand).filter((d) => dagStatus(data, d).telt === soort).length;
  return { dagen, cent: dagen * Math.round(tariefVoor(data, maand)[soort] * 100) };
}

// Vaste dagen van een kwartaal: aantal, bedrag, vervallen door vakantie en het dagtarief (null als dat wisselt).
export function kwartaalTelling(data, kw, maanden = kwartaalMaanden(kw)) {
  let dagen = 0, cent = 0, vervallen = 0;
  const tarieven = new Set();
  for (const m of maanden) {
    const t = telMaand(data, m, "vast");
    dagen += t.dagen;
    cent += t.cent;
    if (t.dagen) tarieven.add(tariefVoor(data, m).vast);
    vervallen += maandDagen(m).filter((d) => contractDag(data, d) && periodeVoor(data, d)).length;
  }
  return { periode: kw, dagen, bedrag: cent / 100, vervallen, tarief: tarieven.size === 1 ? [...tarieven][0] : null };
}

// Alle betaalposten: de enige bron voor bedragen op de dagopvangpagina en het dashboard.
// Vast: vooruit, vóór de start van het kwartaal. Flexibel: achteraf, uiterlijk de 7e van de volgende maand.
// later = nog niet aan de beurt: wel zichtbaar, niet meegeteld in "openstaand".
export function betaalposten(data, nu = new Date()) {
  const dag = vandaag(nu);
  const { startdatum } = data.instellingen;
  const uitzonderingen = Object.keys(data.uitzonderingen).sort();
  const startMaand = [startdatum, ...uitzonderingen].sort()[0].slice(0, 7);
  const oudBetaald = (m) => Object.hasOwn(data.betalingen, m);
  const posten = [];

  const voegToe = (id, type, periode, telling, vervaldatum, later) => {
    const betaling = data.betalingen[id] || null;
    if (!telling.dagen && !betaling) return;
    const teLaat = type === "vast" ? dag >= vervaldatum : dag > vervaldatum;
    posten.push({
      id, type, periode, vervaldatum, betaling,
      status: betaling ? "betaald" : teLaat ? "te_laat" : "open",
      later: !betaling && later,
      dagen: betaling ? betaling.dagen : telling.dagen,
      bedrag: betaling ? betaling.bedrag : telling.bedrag,
      planning: telling.bedrag, // wijkt af van bedrag als de kalender na betaling is aangepast
      vervallen: telling.vervallen || 0,
      tarief: telling.tarief ?? null,
    });
  };

  // Vast: t/m drie kwartalen vooruit; te betalen vanaf twee weken voor de start.
  const laatsteKwartaal = kwartaalVan(plusMaanden(dag.slice(0, 7), 9));
  for (let i = 0, m = startMaand; i < 60; i++, m = plusMaanden(m, 3)) {
    const kw = kwartaalVan(m);
    if (kw > laatsteKwartaal) break;
    const maanden = kwartaalMaanden(kw);
    const begin = [`${maanden[0]}-01`, startdatum].sort()[1];
    const telling = kwartaalTelling(data, kw, maanden.filter((x) => !oudBetaald(x)));
    voegToe(`V:${kw}`, "vast", kw, telling, begin, plusDagen(begin, -14) > dag);
  }
  // Flexibel: per maand met boekingen.
  const eindMaand = [dag, ...uitzonderingen].sort().at(-1).slice(0, 7);
  for (let i = 0, m = startMaand; i < 180 && m <= eindMaand; i++, m = plusMaanden(m, 1)) {
    const t = oudBetaald(m) ? { dagen: 0, cent: 0 } : telMaand(data, m, "flex");
    const telling = { dagen: t.dagen, bedrag: t.cent / 100, tarief: tariefVoor(data, m).flex };
    voegToe(`F:${m}`, "flex", m, telling, `${plusMaanden(m, 1)}-07`, m >= dag.slice(0, 7));
  }
  // Betalingen uit de oude maandregistratie.
  for (const [id, b] of Object.entries(data.betalingen)) {
    if (!geldigeMaand(id)) continue;
    posten.push({ id, type: "maand", periode: id, vervaldatum: b.datum, status: "betaald", later: false, betaling: b, dagen: b.dagen, bedrag: b.bedrag, planning: b.bedrag, vervallen: 0, tarief: null });
  }
  return posten.sort((a, b) => a.vervaldatum.localeCompare(b.vervaldatum) || a.id.localeCompare(b.id));
}

export function openstaand(posten) {
  const open = posten.filter((p) => p.status !== "betaald" && !p.later);
  return { bedrag: open.reduce((s, p) => s + Math.round(p.bedrag * 100), 0) / 100, aantal: open.length, eerstvolgende: open[0] || null };
}

// Contract- en boekingsdagen vanaf vandaag (8 weken), inclusief vervallen dagen.
export function komendeDagen(data, nu = new Date()) {
  const dag = vandaag(nu);
  return Array.from({ length: 56 }, (_, i) => plusDagen(dag, i))
    .map((datum) => ({ datum, ...dagStatus(data, datum) }))
    .filter((d) => d.soort !== "vrij")
    .map(({ telt, ...d }) => d);
}

// Volledig antwoord voor de pagina en het dashboard.
export function overzicht(data, maand, nu = new Date()) {
  const posten = betaalposten(data, nu);
  const m = geldigeMaand(maand) ? maand : vandaag(nu).slice(0, 7);
  const flex = telMaand(data, m, "flex");
  return {
    instellingen: data.instellingen,
    tarief: tariefVoor(data, m),
    maand: { ...maandOverzicht(data, m), flexDagen: flex.dagen, flexBedrag: flex.cent / 100 },
    komend: komendeDagen(data, nu),
    periodes: data.periodes,
    contract: kwartaalTelling(data, kwartaalVan(vandaag(nu).slice(0, 7))),
    posten,
    openstaand: openstaand(posten),
  };
}

// Nederlandse feestdagen als periodes van één dag (Bevrijdingsdag alleen in lustrumjaren).
export function feestdagen(jaar) {
  // Paaszondag volgens de anonieme Gregoriaanse methode.
  const a = jaar % 19, b = Math.floor(jaar / 100), c = jaar % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  const pasen = `${jaar}-${String(Math.floor(n / 31)).padStart(2, "0")}-${String((n % 31) + 1).padStart(2, "0")}`;
  const koningsdag = weekdag(`${jaar}-04-27`) === 7 ? `${jaar}-04-26` : `${jaar}-04-27`;
  return [
    ["Nieuwjaarsdag", `${jaar}-01-01`],
    ["1e paasdag", pasen],
    ["2e paasdag", plusDagen(pasen, 1)],
    ["Koningsdag", koningsdag],
    ...(jaar % 5 === 0 ? [["Bevrijdingsdag", `${jaar}-05-05`]] : []),
    ["Hemelvaartsdag", plusDagen(pasen, 39)],
    ["1e pinksterdag", plusDagen(pasen, 49)],
    ["2e pinksterdag", plusDagen(pasen, 50)],
    ["1e kerstdag", `${jaar}-12-25`],
    ["2e kerstdag", `${jaar}-12-26`],
  ].map(([naam, datum]) => ({ naam, van: datum, tot: datum }));
}

const MAX_PERIODES = 300;
const sorteer = (data) => data.periodes.sort((a, b) => a.van.localeCompare(b.van) || a.tot.localeCompare(b.tot));

function instellingenOpslaan(data, i, nu) {
  const weekdagen = [...new Set(Array.isArray(i.weekdagen) ? i.weekdagen : [])].sort();
  if (weekdagen.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return fout("Ongeldige weekdagen.");
  if (!geldigeDatum(i.startdatum) || i.startdatum < "2020-01-01") return fout("Ongeldige startdatum.");
  const opvang = tekst(i.opvang, 60);
  if (!opvang) return fout("Naam van de opvang ontbreekt.");
  if (!geldigeTijd(i.brengtijd) || !geldigeTijd(i.haaltijd) || i.haaltijd <= i.brengtijd) return fout("Haaltijd moet na de brengtijd liggen.");
  const vast = parseBedrag(i.tariefVast), flex = parseBedrag(i.tariefFlex);
  if ([vast, flex].some((t) => t === null || Number.isNaN(t) || t < 0 || t > 1000)) return fout("Ongeldig dagtarief.");
  if (!geldigeMaand(i.vanaf)) return fout("Ongeldige ingangsmaand.");

  let tarieven = data.instellingen.tarieven;
  const huidig = tariefVoor(data, i.vanaf);
  // Alleen een nieuwe tariefregel als er echt iets verandert.
  if (!tarieven.length || huidig.vast !== vast || huidig.flex !== flex) {
    tarieven = tarieven.filter((t) => t.vanaf !== i.vanaf);
    if (tarieven.length >= 100) return fout("Maximum aantal tarieven bereikt.");
    // Eerste wijziging: leg vast wat vóór de ingangsmaand gold, anders verschuift de historie mee.
    const start = data.instellingen.startdatum.slice(0, 7);
    if (!tarieven.length && i.vanaf > start) tarieven.push({ vanaf: start, ...STANDAARD_TARIEF });
    tarieven.push({ vanaf: i.vanaf, vast, flex });
    tarieven.sort((a, b) => a.vanaf.localeCompare(b.vanaf));
  }
  data.instellingen = {
    opvang, weekdagen, startdatum: i.startdatum, tarieven,
    brengtijd: i.brengtijd, haaltijd: i.haaltijd, ziekBetaald: i.ziekBetaald === true,
  };
  return { ok: true, data };
}

export function pasDagopvangToe(data, actie, body, nu = new Date()) {
  switch (actie) {
    case "dagen.zet": {
      const { datums, status } = body;
      if (!Array.isArray(datums) || !datums.length || datums.length > 62 || !datums.every(geldigeDatum)) return fout("Ongeldige selectie.");
      if (!["vast", "flex", "vervallen", "standaard"].includes(status)) return fout("Ongeldige status.");
      let gezet = 0;
      for (const datum of datums) {
        if (status === "standaard") { delete data.uitzonderingen[datum]; gezet++; continue; }
        if (status === "vast" && periodeVoor(data, datum)) continue; // vakantie: alleen flexibel
        const res = pasDagopvangToe(data, "dag.zet", { datum, status }, nu);
        if (!res.ok) return res;
        gezet++;
      }
      if (!gezet) return fout("In deze periode kan alleen flexibel geboekt worden.");
      break;
    }
    case "dag.zet": {
      const { datum, status } = body;
      if (!geldigeDatum(datum) || !["vast", "flex", "vervallen", "vrij"].includes(status)) return fout("Ongeldige dag.");
      if (status === "vast" && periodeVoor(data, datum)) return fout("In deze periode kan alleen flexibel geboekt worden.");
      // Gelijk aan de standaard? Dan is er geen uitzondering nodig.
      delete data.uitzonderingen[datum];
      const standaard = dagStatus(data, datum).soort;
      if (status !== standaard) {
        // "vrij" op een contractdag is hetzelfde als vervallen.
        const waarde = status === "vrij" ? "vervallen" : status;
        if (waarde !== "vervallen" || contractDag(data, datum)) data.uitzonderingen[datum] = waarde;
      }
      if (Object.keys(data.uitzonderingen).length > 1500) return fout("Maximum aantal uitzonderingen bereikt.");
      break;
    }
    case "dag.ziek": {
      if (!geldigeDatum(body.datum) || typeof body.ziek !== "boolean") return fout("Ongeldige dag.");
      const s = dagStatus(data, body.datum);
      if (s.soort !== "vast" && s.soort !== "flex") return fout("Op deze dag is geen opvang geboekt.");
      if (body.ziek) data.uitzonderingen[body.datum] = `ziek:${s.soort}`;
      else {
        delete data.uitzonderingen[body.datum];
        if (dagStatus(data, body.datum).soort !== s.soort) data.uitzonderingen[body.datum] = s.soort;
      }
      if (Object.keys(data.uitzonderingen).length > 1500) return fout("Maximum aantal uitzonderingen bereikt.");
      break;
    }
    case "periode.opslaan": {
      const p = body.periode || {};
      const naam = tekst(p.naam, 60);
      const tot = p.tot || p.van;
      if (!naam) return fout("Naam van de periode ontbreekt.");
      if (!geldigeDatum(p.van) || !geldigeDatum(tot) || tot < p.van) return fout("Ongeldige periode.");
      if (tot > plusDagen(p.van, 100)) return fout("Een periode mag maximaal 100 dagen duren.");
      if (data.periodes.length >= MAX_PERIODES) return fout("Maximum aantal periodes bereikt.");
      data.periodes.push({ id: crypto.randomUUID(), naam, van: p.van, tot });
      sorteer(data);
      break;
    }
    case "periode.verwijder": {
      const i = data.periodes.findIndex((p) => p.id === body.id);
      if (i < 0) return fout("Niet gevonden.", 404);
      data.periodes.splice(i, 1);
      break;
    }
    case "periode.feestdagen": {
      if (!Number.isInteger(body.jaar) || body.jaar < 2026 || body.jaar > 2040) return fout("Ongeldig jaar.");
      const nieuw = feestdagen(body.jaar).filter((f) => !data.periodes.some((p) => p.van === f.van && p.tot === f.tot));
      if (data.periodes.length + nieuw.length > MAX_PERIODES) return fout("Maximum aantal periodes bereikt.");
      data.periodes.push(...nieuw.map((f) => ({ id: crypto.randomUUID(), ...f })));
      sorteer(data);
      break;
    }
    case "instellingen.opslaan":
      return instellingenOpslaan(data, body.instellingen || {}, nu);
    case "betaling.zet": {
      if (typeof body.post !== "string" || typeof body.betaald !== "boolean") return fout("Ongeldige betaling.");
      const post = betaalposten(data, nu).find((p) => p.id === body.post);
      if (!post) return fout("Betaalpost niet gevonden.", 404);
      if (!body.betaald) { delete data.betalingen[post.id]; break; }
      if (post.betaling) return fout("Deze post is al betaald.");
      if (post.type === "flex" && post.later) return fout("Flexibele dagen betaal je na afloop van de maand.");
      const datum = body.datum || vandaag(nu);
      if (!geldigeDatum(datum) || datum > vandaag(nu) || datum < "2020-01-01") return fout("Ongeldige betaaldatum.");
      const methode = tekst(body.methode, 20);
      if (methode && !METHODEN.includes(methode)) return fout("Ongeldige betaalmethode.");
      // Bedrag en dagen vastleggen: latere wijzigingen veranderen de historie niet.
      data.betalingen[post.id] = { datum, bedrag: post.bedrag, dagen: post.dagen, methode, notitie: tekst(body.notitie, 200) };
      break;
    }
    default:
      return fout("Onbekende actie.");
  }
  return { ok: true, data };
}
