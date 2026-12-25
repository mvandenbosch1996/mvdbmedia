// functions/_lib/lijsten.js
// Validatie en mutaties voor privé vaste lasten, to-do's en agenda-afspraken. Pure functies.

import { fout, tekst, geldigeDatum, geldigeTijd, parseBedrag, vandaag } from "./invoer.js";

export const FREQUENTIES = { maand: 1, kwartaal: 3, halfjaar: 6, jaar: 12 }; // waarde = aantal maanden
export const MAX_ITEMS = 500;

export const leegLijst = () => ({ items: [] });

// Voegt toe (zonder id) of vervangt (met id).
function upsert(data, id, velden) {
  if (id) {
    const i = data.items.findIndex((x) => x.id === id);
    if (i < 0) return fout("Niet gevonden.", 404);
    data.items[i] = { ...data.items[i], ...velden };
  } else {
    if (data.items.length >= MAX_ITEMS) return fout("Maximum aantal regels bereikt.");
    data.items.push({ id: crypto.randomUUID(), ...velden });
  }
  return { ok: true, data };
}

function verwijder(data, id) {
  const i = data.items.findIndex((x) => x.id === id);
  if (i < 0) return fout("Niet gevonden.", 404);
  data.items.splice(i, 1);
  return { ok: true, data };
}

// ---------- vaste lasten ----------
export function pasVasteLastenToe(data, actie, body) {
  if (actie === "verwijder") return verwijder(data, body.id);
  if (actie !== "opslaan") return fout("Onbekende actie.");
  const i = body.item || {};
  const naam = tekst(i.naam, 100);
  if (!naam) return fout("Naam ontbreekt.");
  const bedrag = parseBedrag(i.bedrag);
  if (bedrag === null || Number.isNaN(bedrag) || bedrag <= 0) return fout("Ongeldig bedrag.");
  if (!Object.hasOwn(FREQUENTIES, i.frequentie)) return fout("Ongeldige frequentie.");
  const incasso = tekst(i.incasso, 10);
  if (incasso && !geldigeDatum(incasso)) return fout("Ongeldige incassodatum.");
  const einddatum = tekst(i.einddatum, 10);
  if (einddatum && !geldigeDatum(einddatum)) return fout("Ongeldige einddatum.");
  return upsert(data, tekst(i.id, 60), { naam, categorie: tekst(i.categorie, 40) || "Overig", bedrag, frequentie: i.frequentie, incasso, einddatum });
}

// Eerstvolgende afschrijving vanaf vandaag, doorgerekend vanuit één bekende incassodatum.
// Een dag die niet bestaat (31 februari) wordt de laatste dag van die maand.
export function volgendeIncasso(item, nu = new Date()) {
  if (!item.incasso) return "";
  const vanaf = vandaag(nu);
  const [jaar, maand, dag] = item.incasso.split("-").map(Number);
  let datum = item.incasso;
  for (let n = FREQUENTIES[item.frequentie]; datum < vanaf; n += FREQUENTIES[item.frequentie]) {
    const laatste = new Date(Date.UTC(jaar, maand + n, 0)).getUTCDate();
    datum = new Date(Date.UTC(jaar, maand - 1 + n, Math.min(dag, laatste))).toISOString().slice(0, 10);
  }
  return item.einddatum && datum > item.einddatum ? "" : datum;
}

export function vasteLastenTotaal(data, nu = new Date()) {
  const dag = vandaag(nu);
  const actief = data.items.filter((x) => !x.einddatum || x.einddatum >= dag);
  const perJaarCent = actief.reduce((s, x) => s + Math.round(x.bedrag * 100) * (12 / FREQUENTIES[x.frequentie]), 0);
  return { aantal: actief.length, perMaand: Math.round(perJaarCent / 12) / 100, perJaar: perJaarCent / 100 };
}

// ---------- to-do ----------
export function pasTodoToe(data, actie, body, nu = new Date()) {
  if (actie === "verwijder") return verwijder(data, body.id);
  if (actie === "wis-klaar") { data.items = data.items.filter((x) => !x.klaar); return { ok: true, data }; }
  if (actie === "zet") {
    if (typeof body.klaar !== "boolean") return fout("Ongeldige waarde.");
    if (!body.id) return fout("Niet gevonden.", 404);
    return upsert(data, body.id, { klaar: body.klaar });
  }
  if (actie !== "toevoegen") return fout("Onbekende actie.");
  const t = tekst(body.tekst, 200);
  if (!t) return fout("Omschrijving ontbreekt.");
  const deadline = tekst(body.deadline, 10);
  if (deadline && !geldigeDatum(deadline)) return fout("Ongeldige datum.");
  return upsert(data, "", { tekst: t, deadline, klaar: false, aangemaakt: nu.toISOString() });
}

// ---------- agenda ----------
export function pasAgendaToe(data, actie, body) {
  if (actie === "verwijder") return verwijder(data, body.id);
  if (actie !== "opslaan") return fout("Onbekende actie.");
  const i = body.item || {};
  const titel = tekst(i.titel, 120);
  if (!titel) return fout("Titel ontbreekt.");
  if (!geldigeDatum(i.datum)) return fout("Ongeldige datum.");
  const begin = tekst(i.begin, 5);
  const eind = tekst(i.eind, 5);
  if (begin && !geldigeTijd(begin)) return fout("Ongeldige begintijd.");
  if (eind && !geldigeTijd(eind)) return fout("Ongeldige eindtijd.");
  if (eind && !begin) return fout("Eindtijd zonder begintijd.");
  if (eind && eind <= begin) return fout("Eindtijd moet na de begintijd liggen.");
  return upsert(data, tekst(i.id, 60), { titel, datum: i.datum, begin, eind, locatie: tekst(i.locatie, 120), notitie: tekst(i.notitie, 500) });
}
