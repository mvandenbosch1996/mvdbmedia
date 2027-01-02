// Facturen- en offertelijst.
(function () {
  "use strict";
  const { $, esc, euro, datumNl, verzoek, docTotaal, docLink, docKlant } = window.Beheer;
  let alle = [];
  let filter = "alle";

  // Het totaal (voorheen bereken() in dit bestand) staat in shell.js: docTotaal.

  function status(d) {
    if (d.type === "factuur") return "Factuur";
    if (d.omgezet_naar) return `<a href="${docLink(d.omgezet_naar)}">&rarr; ${esc(d.omgezet_naar)}</a>`;
    return "Open";
  }

  function render() {
    const docs = alle.filter((d) => filter === "alle" || d.type === filter);
    $("leeg").hidden = docs.length > 0;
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
  for (const knop of document.querySelectorAll("[data-filter]")) {
    knop.addEventListener("click", () => {
      filter = knop.dataset.filter;
      for (const k of document.querySelectorAll("[data-filter]")) k.setAttribute("aria-pressed", String(k === knop));
      render();
    });
  }

  verzoek("/api/documenten")
    .then((d) => { alle = d.documenten || []; render(); })
    .catch(() => { $("fout").hidden = false; $("fout").textContent = "Kon documenten niet laden."; });
})();
