// Facturen- en offertelijst.
(function () {
  "use strict";
  const { $, esc, euro, datumNl, verzoek, docTotaal, docLink, docKlant } = window.Beheer;
  let alle = [];
  let filter = "alle";
  let geladen = false; // pas na het laden iets over aantallen zeggen

  // Het totaal (voorheen bereken() in dit bestand) staat in shell.js: docTotaal.

  function status(d) {
    if (d.type === "factuur") return "Factuur";
    if (d.omgezet_naar) return `<a href="${docLink(d.omgezet_naar)}">&rarr; ${esc(d.omgezet_naar)}</a>`;
    return "Open";
  }

  function render() {
    if (!geladen) return;
    const tekst = $("zoek").value.trim();
    const docs = window.FacturenData.zoek(alle, { soort: filter, tekst, totaalVan: docTotaal });
    const gefilterd = tekst !== "" || filter !== "alle";
    $("leeg").hidden = docs.length > 0;
    $("leeg-tekst").textContent = !alle.length ? "Nog geen documenten." : tekst ? `Niets gevonden voor "${tekst}".` : "Geen documenten van deze soort.";
    $("wis").hidden = !alle.length;
    $("aantal").textContent = !alle.length ? "" : gefilterd ? `${docs.length} van ${alle.length} documenten` : `${alle.length} ${alle.length === 1 ? "document" : "documenten"}`;
    $("tbody").innerHTML = docs.map((d) =>
      `<tr data-href="${docLink(d.nummer)}">` +
      `<td data-label="Nummer"><span><a href="${docLink(d.nummer)}">${esc(d.nummer)}</a><span class="badge ${d.type === "factuur" ? "badge-accent" : ""}">${d.type === "factuur" ? "Factuur" : "Offerte"}</span></span></td>` +
      `<td data-label="Klant">${esc(docKlant(d))}</td>` +
      `<td data-label="Datum">${esc(/^\d{4}-\d{2}-\d{2}$/.test(d.datum) ? datumNl(d.datum) : d.datum || "")}</td>` +
      `<td data-label="Bedrag" class="r">${euro(docTotaal(d))}</td>` +
      `<td data-label="Status">${status(d)}</td></tr>`).join("");
  }

  $("tbody").addEventListener("click", (e) => {
    const rij = e.target.closest("tr[data-href]");
    if (rij && !e.target.closest("a")) location.href = rij.dataset.href;
  });
  function kiesFilter(soort) {
    filter = soort;
    for (const k of document.querySelectorAll("[data-filter]")) k.setAttribute("aria-pressed", String(k.dataset.filter === soort));
    render();
  }
  for (const knop of document.querySelectorAll("[data-filter]")) knop.addEventListener("click", () => kiesFilter(knop.dataset.filter));
  $("zoek").addEventListener("input", render);
  $("wis").addEventListener("click", () => { $("zoek").value = ""; kiesFilter("alle"); $("zoek").focus(); });

  verzoek("/api/documenten")
    .then((d) => { alle = d.documenten || []; geladen = true; render(); })
    .catch(() => { $("fout").hidden = false; $("fout").textContent = "Kon documenten niet laden."; });
})();
