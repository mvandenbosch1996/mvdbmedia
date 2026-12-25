// Privé vaste lasten.
(function () {
  "use strict";
  const { $, esc, euro, datumNl, vandaag, verzoek, stuur, probeer, zetHtml, kpi } = window.Beheer;
  const MAANDEN = { maand: 1, kwartaal: 3, halfjaar: 6, jaar: 12 };
  const VELDEN = { id: "vl-id", naam: "vl-naam", categorie: "vl-categorie", bedrag: "vl-bedrag", frequentie: "vl-frequentie", incasso: "vl-incasso", einddatum: "vl-eind" };
  let items = [];

  function render(totaal) {
    const perCategorie = {};
    const nu = vandaag();
    const actief = (x) => !x.einddatum || x.einddatum >= nu;
    for (const x of items.filter(actief)) perCategorie[x.categorie] = (perCategorie[x.categorie] || 0) + x.bedrag / MAANDEN[x.frequentie];
    const grootste = Object.entries(perCategorie).sort((a, b) => b[1] - a[1])[0];
    $("kpi").innerHTML =
      kpi("Per maand", euro(totaal.perMaand), "gemiddeld, alle frequenties omgerekend", "accent") +
      kpi("Per jaar", euro(totaal.perJaar), "bij gelijkblijvende bedragen") +
      kpi("Lopende posten", String(totaal.aantal), "") +
      kpi("Grootste categorie", grootste ? grootste[0] : "—", grootste ? `${euro(grootste[1])} per maand` : "");

    $("leeg").hidden = items.length > 0;
    zetHtml($("tbody"), items.slice().sort((a, b) => a.categorie.localeCompare(b.categorie, "nl") || a.naam.localeCompare(b.naam, "nl")).map((x) =>
      `<tr><td data-label="Naam"><span>${esc(x.naam)}${actief(x) ? "" : ' <span class="badge">Gestopt</span>'}</span></td>` +
      `<td data-label="Categorie">${esc(x.categorie)}</td>` +
      `<td data-label="Volgende incasso">${x.volgende ? datumNl(x.volgende) : "—"}${x.einddatum ? " · tot " + datumNl(x.einddatum) : ""}</td>` +
      `<td data-label="Bedrag" class="r">${euro(x.bedrag)} / ${x.frequentie}</td>` +
      `<td data-label="Per maand" class="r">${actief(x) ? euro(x.bedrag / MAANDEN[x.frequentie]) : "—"}</td>` +
      `<td class="r"><span class="acties"><button class="btn btn-ghost btn-klein" type="button" data-wijzig="${x.id}" data-f="e-${x.id}" aria-label="Wijzig ${esc(x.naam)}">Wijzig</button>` +
      `<button class="btn btn-ghost btn-klein" type="button" data-weg="${x.id}" data-f="x-${x.id}" aria-label="Verwijder ${esc(x.naam)}">✕</button></span></td></tr>`).join(""));
  }
  const zet = (d) => { items = d.items; render(d.totaal); };
  const actie = (body) => probeer(async () => zet(await stuur("/api/vastelasten", body)));

  function reset() {
    $("form-last").reset();
    $("vl-id").value = "";
    $("vl-titel").textContent = "Vaste last toevoegen";
    $("vl-annuleer").hidden = true;
  }

  $("form-last").addEventListener("submit", async (e) => {
    e.preventDefault();
    const item = Object.fromEntries(Object.entries(VELDEN).map(([k, id]) => [k, $(id).value]));
    if (await actie({ actie: "opslaan", item })) reset();
  });
  $("vl-annuleer").addEventListener("click", reset);
  $("tbody").addEventListener("click", (e) => {
    const wijzig = e.target.closest("[data-wijzig]");
    const weg = e.target.closest("[data-weg]");
    if (wijzig) {
      const x = items.find((i) => i.id === wijzig.dataset.wijzig);
      for (const [k, id] of Object.entries(VELDEN)) $(id).value = x[k] ?? "";
      $("vl-titel").textContent = "Vaste last wijzigen";
      $("vl-annuleer").hidden = false;
      $("vl-naam").focus();
    }
    if (weg && confirm("Deze vaste last verwijderen?")) actie({ actie: "verwijder", id: weg.dataset.weg }).then(reset);
  });

  probeer(async () => zet(await verzoek("/api/vastelasten")));
})();
