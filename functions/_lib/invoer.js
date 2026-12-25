// functions/_lib/invoer.js
// Pure validatiehelpers (geen Workers-API's, dus ook in Node te testen).

export { geldigeDatum, parseBedrag } from "./boekhouding.js"; // alleen lezen: boekhouding.js blijft ongewijzigd

export const fout = (error, status = 400) => ({ ok: false, error, status });

// Stuurtekens worden spaties; daarna trimmen en afkappen.
export const tekst = (v, max) =>
  Array.from(String(v ?? ""), (ch) => {
    const c = ch.charCodeAt(0);
    return c < 32 || c === 127 ? " " : ch;
  }).join("").trim().slice(0, max);

export const geldigeTijd = (s) => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

export function vandaag(nu = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" }).format(nu);
}

export function plusDagen(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
