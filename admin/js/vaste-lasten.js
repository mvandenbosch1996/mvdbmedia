// Privé vaste lasten en inkomsten.
(function () {
  "use strict";
  const { $, esc, euro, datumNl, vandaag, verzoek, stuur, probeer, zetHtml, kpi } = window.Beheer;
  const MAANDEN = { maand: 1, kwartaal: 3, halfjaar: 6, jaar: 12 };
  const VELDEN = { id: "vl-id", type: "vl-type", naam: "vl-naam", categorie: "vl-categorie", bedrag: "vl-bedrag", frequentie: "vl-frequentie", incasso: "vl-incasso", einddatum: "vl-eind" };
  let items = [];

  const SOORTEN = {
    last: { naam: "Vaste last", datum: "Incassodatum", kolom: "Volgende incasso", categorieen: "categorieen" },
    inkomst: { naam: "Inkomst", datum: "Ontvangstdatum", kolom: "Volgende ontvangst", categorieen: "categorieen-inkomst" },
  };
  const geld = (n) => `<span class="${n < 0 ? "rood" : "groen"}">${euro(n)}</span>`;

  function render({ lasten, inkomsten, over }) {
    const perCategorie = {};
    const nu = vandaag();
    const actief = (x) => !x.einddatum || x.einddatum >= nu;
    for (const x of items.filter((i) => i.type === "last" && actief(i))) perCategorie[x.categorie] = (perCategorie[x.categorie] || 0) + x.bedrag / MAANDEN[x.frequentie];
    const grootste = Object.entries(perCategorie).sort((a, b) => b[1] - a[1])[0];
    $("kpi").innerHTML =
      kpi("Vaste lasten / maand", euro(lasten.perMaand), "gemiddeld, alle frequenties omgerekend") +
      kpi("Inkomsten / maand", euro(inkomsten.perMaand), "gemiddeld, alle frequenties omgerekend") +
      kpi("Over per maand", euro(over.perMaand), `jaarsaldo ${euro(over.perJaar)}`, over.perMaand < 0 ? "rood" : "accent") +
      kpi("Grootste last", grootste ? grootste[0] : "—",
        `${grootste ? euro(grootste[1]) + " per maand · " : ""}lopend: ${lasten.aantal} ${lasten.aantal === 1 ? "last" : "lasten"}, ${inkomsten.aantal} ${inkomsten.aantal === 1 ? "inkomst" : "inkomsten"}`);

    zetHtml($("overzicht"), [
      ["Binnenkomt", euro(inkomsten.perMaand), euro(inkomsten.perJaar)],
      ["Gaat af", euro(lasten.perMaand), euro(lasten.perJaar)],
      ["Over", geld(over.perMaand), geld(over.perJaar)],
    ].map(([label, maand, jaar]) => `<tr><th scope="row">${label}</th><td class="r">${maand}</td><td class="r">${jaar}</td></tr>`).join(""));

    for (const [type, soort] of Object.entries(SOORTEN)) {
      const eigen = items.filter((x) => x.type === type);
      $("leeg-" + type).hidden = eigen.length > 0;
      zetHtml($("tbody-" + type), eigen.sort((a, b) => a.categorie.localeCompare(b.categorie, "nl") || a.naam.localeCompare(b.naam, "nl")).map((x) =>
        `<tr><td data-label="Naam"><span>${esc(x.naam)}${actief(x) ? "" : ' <span class="badge">Gestopt</span>'}</span></td>` +
        `<td data-label="Categorie">${esc(x.categorie)}</td>` +
        `<td data-label="${soort.kolom}">${x.volgende ? datumNl(x.volgende) : "—"}${x.einddatum ? " · tot " + datumNl(x.einddatum) : ""}</td>` +
        `<td data-label="Bedrag" class="r">${euro(x.bedrag)} / ${x.frequentie}</td>` +
        `<td data-label="Per maand" class="r">${actief(x) ? euro(x.bedrag / MAANDEN[x.frequentie]) : "—"}</td>` +
        `<td class="r"><span class="acties"><button class="btn btn-ghost btn-klein" type="button" data-wijzig="${x.id}" data-f="e-${x.id}" aria-label="Wijzig ${esc(x.naam)}">Wijzig</button>` +
        `<button class="btn btn-ghost btn-klein" type="button" data-weg="${x.id}" data-f="x-${x.id}" aria-label="Verwijder ${esc(x.naam)}">✕</button></span></td></tr>`).join(""));
    }
  }
  const zet = (d) => { items = d.items; render(d.totaal); };
  const actie = (body) => probeer(async () => zet(await stuur("/api/vastelasten", body)));

  // Koppen en suggesties volgen het gekozen type.
  function toonType() {
    const soort = SOORTEN[$("vl-type").value];
    $("vl-titel").textContent = `${soort.naam} ${$("vl-id").value ? "wijzigen" : "toevoegen"}`;
    $("vl-incasso-label").textContent = soort.datum;
    $("vl-categorie").setAttribute("list", soort.categorieen);
  }
  // Het gekozen type blijft staan, zodat je er meerdere achter elkaar kunt invoeren.
  function reset() {
    const type = $("vl-type").value;
    $("form-last").reset();
    $("vl-id").value = "";
    $("vl-type").value = type;
    $("vl-annuleer").hidden = true;
    toonType();
  }
  $("vl-type").addEventListener("change", toonType);

  $("form-last").addEventListener("submit", async (e) => {
    e.preventDefault();
    const item = Object.fromEntries(Object.entries(VELDEN).map(([k, id]) => [k, $(id).value]));
    if (await actie({ actie: "opslaan", item })) reset();
  });
  $("vl-annuleer").addEventListener("click", reset);
  $("main").addEventListener("click", (e) => {
    const wijzig = e.target.closest("[data-wijzig]");
    const weg = e.target.closest("[data-weg]");
    if (wijzig) {
      const x = items.find((i) => i.id === wijzig.dataset.wijzig);
      for (const [k, id] of Object.entries(VELDEN)) $(id).value = x[k] ?? "";
      toonType();
      $("vl-annuleer").hidden = false;
      $("vl-naam").focus();
    }
    if (weg && confirm("Deze regel verwijderen?")) actie({ actie: "verwijder", id: weg.dataset.weg }).then(reset);
  });

  probeer(async () => zet(await verzoek("/api/vastelasten")));
})();
