// functions/_lib/dagopvang.js
// Dagopvang van Ziggy: vaste weekdagen + uitzonderingen per datum, dagtarief per ingangsmaand,
// en betaalstatus per maand. Pure functies; bedragen in euro's, intern in centen.

import { fout, tekst, geldigeDatum, parseBedrag, vandaag } from "./invoer.js";

export const geldigeMaand = (s) => typeof s === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(s);

export function leegDagopvang(nu = new Date()) {
  return {
    instellingen: { opvang: "Sophie", weekdagen: [1, 2, 3, 4], startdatum: `${vandaag(nu).slice(0, 7)}-01`, tarieven: [] },
    uitzonderingen: {}, // "2026-12-24": false (niet) of true (extra dag)
    betalingen: {},     // "2026-12": { datum, bedrag, dagen }
  };
}

const weekdag = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay() || 7; // 1 = maandag

export function tariefVoor(data, maand) {
  const lijst = [...data.instellingen.tarieven].sort((a, b) => a.vanaf.localeCompare(b.vanaf));
  if (!lijst.length) return 0;
  return (lijst.filter((t) => t.vanaf <= maand).pop() || lijst[0]).bedrag;
}

export function isOpvangdag(data, iso) {
  if (Object.hasOwn(data.uitzonderingen, iso)) return data.uitzonderingen[iso];
  return iso >= data.instellingen.startdatum && data.instellingen.weekdagen.includes(weekdag(iso));
}

export function maandOverzicht(data, maand, nu = new Date()) {
  const [j, m] = maand.split("-").map(Number);
  const aantalDagen = new Date(Date.UTC(j, m, 0)).getUTCDate();
  const dagen = [];
  for (let d = 1; d <= aantalDagen; d++) {
    const datum = `${maand}-${String(d).padStart(2, "0")}`;
    dagen.push({ datum, weekdag: weekdag(datum), opvang: isOpvangdag(data, datum), afwijkend: Object.hasOwn(data.uitzonderingen, datum) });
  }
  const aantal = dagen.filter((d) => d.opvang).length;
  const tarief = tariefVoor(data, maand);
  const kosten = Math.round(tarief * 100) * aantal / 100;
  const betaling = data.betalingen[maand] || null;
  const huidige = vandaag(nu).slice(0, 7);
  const status = betaling ? "betaald" : !aantal ? "geen" : maand > huidige ? "gepland" : "open";
  return { maand, dagen, aantal, tarief, kosten, betaling, status };
}

export function kwartaalOverzicht(data, maand, nu = new Date()) {
  const jaar = maand.slice(0, 4);
  const q = Math.ceil(Number(maand.slice(5)) / 3);
  const maanden = [0, 1, 2].map((i) => {
    const { dagen, ...rest } = maandOverzicht(data, `${jaar}-${String((q - 1) * 3 + i + 1).padStart(2, "0")}`, nu);
    return rest;
  });
  const som = (f) => maanden.reduce((s, x) => s + Math.round(f(x) * 100), 0) / 100;
  return { jaar: Number(jaar), kwartaal: q, maanden, aantal: maanden.reduce((s, x) => s + x.aantal, 0), kosten: som((x) => x.kosten), betaald: som((x) => (x.betaling ? x.betaling.bedrag : 0)) };
}

// Alle onbetaalde maanden vanaf de startmaand t/m de huidige maand.
export function openstaand(data, nu = new Date()) {
  const eind = vandaag(nu).slice(0, 7);
  let [j, m] = data.instellingen.startdatum.slice(0, 7).split("-").map(Number);
  const maanden = [];
  let cent = 0;
  for (let i = 0; i < 120; i++) {
    const maand = `${j}-${String(m).padStart(2, "0")}`;
    if (maand > eind) break;
    const o = maandOverzicht(data, maand, nu);
    if (o.status === "open") { maanden.push(maand); cent += Math.round(o.kosten * 100); }
    if (++m > 12) { m = 1; j++; }
  }
  return { bedrag: cent / 100, maanden };
}

export function pasDagopvangToe(data, actie, body, nu = new Date()) {
  switch (actie) {
    case "dag.zet": {
      if (!geldigeDatum(body.datum) || typeof body.opvang !== "boolean") return fout("Ongeldige dag.");
      // Gelijk aan het vaste patroon? Dan is er geen uitzondering nodig.
      delete data.uitzonderingen[body.datum];
      if (isOpvangdag(data, body.datum) !== body.opvang) data.uitzonderingen[body.datum] = body.opvang;
      if (Object.keys(data.uitzonderingen).length > 1500) return fout("Maximum aantal uitzonderingen bereikt.");
      break;
    }
    case "instellingen.opslaan": {
      const i = body.instellingen || {};
      const weekdagen = [...new Set(Array.isArray(i.weekdagen) ? i.weekdagen : [])].sort();
      if (weekdagen.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return fout("Ongeldige weekdagen.");
      if (!geldigeDatum(i.startdatum) || i.startdatum < "2020-01-01") return fout("Ongeldige startdatum.");
      const opvang = tekst(i.opvang, 60);
      if (!opvang) return fout("Naam van de opvang ontbreekt.");
      const tarief = parseBedrag(i.dagtarief);
      if (Number.isNaN(tarief) || (tarief !== null && (tarief < 0 || tarief > 1000))) return fout("Ongeldig dagtarief.");
      const tarieven = data.instellingen.tarieven.slice();
      if (tarief !== null) {
        if (!geldigeMaand(i.vanaf)) return fout("Ongeldige ingangsmaand.");
        const rest = tarieven.filter((t) => t.vanaf !== i.vanaf);
        if (rest.length >= 100) return fout("Maximum aantal tarieven bereikt.");
        tarieven.length = 0;
        tarieven.push(...rest, { vanaf: i.vanaf, bedrag: tarief });
        tarieven.sort((a, b) => a.vanaf.localeCompare(b.vanaf));
      }
      data.instellingen = { opvang, weekdagen, startdatum: i.startdatum, tarieven };
      break;
    }
    case "betaling.zet": {
      if (!geldigeMaand(body.maand) || typeof body.betaald !== "boolean") return fout("Ongeldige betaling.");
      if (!body.betaald) { delete data.betalingen[body.maand]; break; }
      const o = maandOverzicht(data, body.maand, nu);
      if (!o.aantal) return fout("Geen opvangdagen in deze maand.");
      if (!o.tarief) return fout("Vul eerst een dagtarief in.");
      // Bedrag en dagen vastleggen: een latere tariefwijziging verandert de historie niet.
      data.betalingen[body.maand] = { datum: vandaag(nu), bedrag: o.kosten, dagen: o.aantal };
      break;
    }
    default:
      return fout("Onbekende actie.");
  }
  return { ok: true, data };
}
