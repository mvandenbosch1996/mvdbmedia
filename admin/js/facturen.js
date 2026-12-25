// Facturen- en offertelijst.
(function () {
  "use strict";
  const { $, esc, euro, datumNl, verzoek } = window.Beheer;
  let alle = [];
  let filter = "alle";

  // synced met bereken() in admin/js/factuur.js — bij wijziging beide bijwerken.
  function bereken(doc) {
    const subtotaal = (doc.regels || []).reduce((s, r) => s + ((Number(r.aantal) || 0) * (Number(r.stukprijs) || 0)), 0);
    const korting = doc.korting || { type: "geen", waarde: 0 };
    let kortingBedrag = 0;
    if (korting.type === "bedrag") kortingBedrag = Number(korting.waarde) || 0;
    else if (korting.type === "percentage") kortingBedrag = subtotaal * (Number(korting.waarde) || 0) / 100;
    const na = Math.max(0, subtotaal - Math.min(kortingBedrag, subtotaal));
    return na + (doc.btwVerlegd ? 0 : na * ((doc.btwTarief ?? 21) / 100));
  }
  const link = (nummer) => "/admin/factuur?doc=" + encodeURIComponent(nummer);
  const klant = (d) => d.klant?.bedrijf || d.klant?.contact || d.klant?.email || "—";

  function status(d) {
    if (d.type === "factuur") return "Factuur";
    if (d.omgezet_naar) return `<a href="${link(d.omgezet_naar)}">&rarr; ${esc(d.omgezet_naar)}</a>`;
    return "Open";
  }

  function render() {
    const docs = alle.filter((d) => filter === "alle" || d.type === filter);
    $("leeg").hidden = docs.length > 0;
    $("tbody").innerHTML = docs.map((d) =>
      `<tr data-href="${link(d.nummer)}">` +
      `<td data-label="Nummer"><span><a href="${link(d.nummer)}">${esc(d.nummer)}</a><span class="badge ${d.type === "factuur" ? "badge-accent" : ""}">${d.type === "factuur" ? "Factuur" : "Offerte"}</span></span></td>` +
      `<td data-label="Klant">${esc(klant(d))}</td>` +
      `<td data-label="Datum">${esc(/^\d{4}-\d{2}-\d{2}$/.test(d.datum) ? datumNl(d.datum) : d.datum || "")}</td>` +
      `<td data-label="Bedrag" class="r">${euro(bereken(d))}</td>` +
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
