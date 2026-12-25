// functions/_lib/ics.js
// iCalendar (RFC 5545) voor Apple Agenda, plus het samenvoegen van alle bronnen tot agenda-items.

import { plusDagen, vandaag } from "./invoer.js";
import { isOpvangdag } from "./dagopvang.js";

// Eén lijst uit afspraken, open to-do's met datum, opvangdagen (-30 t/m +90 dagen) en btw-deadlines.
export function agendaBronnen({ agenda, todo, dagopvang }, nu = new Date()) {
  const dag = vandaag(nu);
  const uit = agenda.items.map((a) => ({ ...a, soort: "afspraak" }));
  for (const t of todo.items) {
    if (!t.klaar && t.deadline) uit.push({ id: `todo-${t.id}`, soort: "todo", titel: `To-do: ${t.tekst}`, datum: t.deadline });
  }
  for (let i = -30; i <= 90; i++) {
    const datum = plusDagen(dag, i);
    if (isOpvangdag(dagopvang, datum)) {
      const { opvang, brengtijd: begin, haaltijd: eind } = dagopvang.instellingen;
      uit.push({ id: `opvang-${datum}`, soort: "opvang", titel: `Ziggy bij ${opvang}`, datum, begin, eind });
    }
  }
  // Uiterste aangiftedatum = laatste dag van de maand na het kwartaal. Onderneming gestart in Q2 2026.
  const jaar = Number(dag.slice(0, 4));
  for (const j of [jaar - 1, jaar, jaar + 1]) {
    for (let q = 1; q <= 4; q++) {
      if (j < 2026 || (j === 2026 && q < 2)) continue;
      const datum = new Date(Date.UTC(j, q * 3 + 1, 0)).toISOString().slice(0, 10);
      if (datum >= plusDagen(dag, -30) && datum <= plusDagen(dag, 200)) {
        uit.push({ id: `btw-${j}-q${q}`, soort: "btw", titel: `Btw-aangifte Q${q} ${j} (uiterste datum)`, datum });
      }
    }
  }
  return uit.sort((a, b) => a.datum.localeCompare(b.datum) || String(a.begin || "").localeCompare(String(b.begin || "")));
}

const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

// Regels van maximaal 75 bytes; vervolgregels beginnen met een spatie.
function vouw(regel) {
  const enc = new TextEncoder();
  let uit = "", lengte = 0;
  for (const ch of regel) {
    const n = enc.encode(ch).length;
    if (lengte + n > 75) { uit += "\r\n "; lengte = 1; }
    uit += ch;
    lengte += n;
  }
  return uit;
}

const kaal = (iso) => iso.replace(/-/g, "");
const tijd = (iso, hhmm) => `${kaal(iso)}T${hhmm.replace(":", "")}00`;

const TIJDZONE = [
  "BEGIN:VTIMEZONE", "TZID:Europe/Amsterdam",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE",
];

function event(e, stempel) {
  const r = ["BEGIN:VEVENT", `UID:${e.id}@mvdbmedia.nl`, `DTSTAMP:${stempel}`];
  if (e.begin) {
    // Zonder eindtijd duurt een afspraak een uur (eventueel tot na middernacht).
    let eindDatum = e.datum, eind = e.eind;
    if (!eind) {
      const uur = Number(e.begin.slice(0, 2)) + 1;
      if (uur === 24) eindDatum = plusDagen(e.datum, 1);
      eind = `${String(uur % 24).padStart(2, "0")}${e.begin.slice(2)}`;
    }
    r.push(`DTSTART;TZID=Europe/Amsterdam:${tijd(e.datum, e.begin)}`, `DTEND;TZID=Europe/Amsterdam:${tijd(eindDatum, eind)}`);
  } else {
    r.push(`DTSTART;VALUE=DATE:${kaal(e.datum)}`, `DTEND;VALUE=DATE:${kaal(plusDagen(e.datum, 1))}`, "TRANSP:TRANSPARENT");
  }
  r.push(`SUMMARY:${esc(e.titel)}`);
  if (e.locatie) r.push(`LOCATION:${esc(e.locatie)}`);
  if (e.notitie) r.push(`DESCRIPTION:${esc(e.notitie)}`);
  r.push("END:VEVENT");
  return r;
}

export function bouwIcs(items, nu = new Date()) {
  const stempel = nu.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MVDBmedia//Beheer//NL", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:MVDBmedia", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
    ...TIJDZONE,
    ...items.flatMap((e) => event(e, stempel)),
    "END:VCALENDAR",
  ].map(vouw).join("\r\n") + "\r\n";
}

export function icsResponse(tekst, bestandsnaam, dispositie = "inline") {
  return new Response(tekst, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `${dispositie}; filename="${bestandsnaam}"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
