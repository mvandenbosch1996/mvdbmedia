// Dagopvang: maandkalender, kwartaaloverzicht, betaalstatus en instellingen.
(function () {
  "use strict";
  const { $, esc, euro, datumNl, vandaag, toon, verzoek, stuur, probeer, zetHtml, kpi } = window.Beheer;
  let maand = vandaag().slice(0, 7);
  let data = null;

  const maandNaam = (m) => new Date(m + "-01T00:00:00").toLocaleDateString("nl-NL", { month: "long", year: "numeric" });
  const STATUS = { betaald: ["Betaald", "badge-groen"], open: ["Open", "badge-accent"], gepland: ["Gepland", ""], geen: ["Geen dagen", ""] };
  const schuif = (m, n) => {
    const [j, mm] = m.split("-").map(Number);
    return new Date(Date.UTC(j, mm - 1 + n, 1)).toISOString().slice(0, 7);
  };

  function render(vulFormulier) {
    const { maand: m, kwartaal: q, openstaand, instellingen: i } = data;
    $("kpi").innerHTML =
      kpi("Dagen deze maand", String(m.aantal), maandNaam(m.maand)) +
      kpi("Maandkosten", euro(m.kosten), m.tarief ? `${euro(m.tarief)} per dag` : "Vul nog een dagtarief in") +
      kpi(`Kwartaal Q${q.kwartaal} ${q.jaar}`, euro(q.kosten), `${q.aantal} dagen · ${euro(q.betaald)} betaald`) +
      kpi("Nog te betalen", euro(openstaand.bedrag), openstaand.bedrag > 0 ? openstaand.maanden.map(maandNaam).join(", ") : "t/m deze maand", openstaand.bedrag > 0 ? "accent" : "groen");

    $("maand-titel").textContent = maandNaam(m.maand);
    const leeg = "<span></span>".repeat(m.dagen[0].weekdag - 1);
    zetHtml($("kalender"), leeg + m.dagen.map((d) =>
      `<button type="button" class="dag${d.afwijkend ? " afwijkend" : ""}${d.datum === vandaag() ? " vandaag" : ""}" data-f="${d.datum}" data-datum="${d.datum}" aria-pressed="${d.opvang}" ` +
      `aria-label="${datumNl(d.datum, { weekday: "long", day: "numeric", month: "long" })}${d.afwijkend ? ", afwijkend" : ""}">${Number(d.datum.slice(8))}</button>`).join(""));

    $("kw-titel").textContent = `Kwartaal ${q.kwartaal} · ${q.jaar}`;
    zetHtml($("kwartaal"), q.maanden.map((x) => {
      const [label, klasse] = STATUS[x.status];
      const b = x.betaling;
      const sub = b
        ? `${b.dagen} dagen · ${euro(b.bedrag)} betaald op ${datumNl(b.datum)}${b.bedrag !== x.kosten ? ` · planning nu ${euro(x.kosten)}` : ""}`
        : `${x.aantal} dagen · ${euro(x.kosten)}`;
      const knop = x.status === "geen" ? "" :
        `<button class="btn btn-ghost btn-klein" type="button" data-betaal="${x.maand}" data-betaald="${!b}" data-f="b-${x.maand}">${b ? "Zet op open" : "Markeer betaald"}</button>`;
      return `<li><span class="hoofd">${esc(maandNaam(x.maand))}<span class="sub">${esc(sub)}</span></span><span class="badge ${klasse}">${label}</span>${knop}</li>`;
    }).join(""));

    if (!vulFormulier) return;
    for (const v of document.querySelectorAll('[name="weekdag"]')) v.checked = i.weekdagen.includes(Number(v.value));
    $("in-opvang").value = i.opvang;
    $("in-start").value = i.startdatum;
    const laatste = i.tarieven.filter((t) => t.vanaf <= m.maand).pop() || i.tarieven[0];
    $("in-tarief").value = laatste ? laatste.bedrag : "";
    $("in-vanaf").value = laatste ? laatste.vanaf : i.startdatum.slice(0, 7);
  }

  const laad = (vul) => probeer(async () => {
    const gevraagd = maand;
    const d = await verzoek("/api/dagopvang?maand=" + gevraagd);
    if (gevraagd !== maand) return; // intussen verder gebladerd
    data = d;
    render(vul);
  });
  const actie = (body, vul) => probeer(async () => { data = await stuur("/api/dagopvang", { ...body, toon: maand }); render(vul); });

  $("vorige").addEventListener("click", () => { maand = schuif(maand, -1); laad(false); });
  $("volgende").addEventListener("click", () => { maand = schuif(maand, 1); laad(false); });
  $("kalender").addEventListener("click", (e) => {
    const k = e.target.closest("[data-datum]");
    if (k) actie({ actie: "dag.zet", datum: k.dataset.datum, opvang: k.getAttribute("aria-pressed") !== "true" });
  });
  $("kwartaal").addEventListener("click", (e) => {
    const k = e.target.closest("[data-betaal]");
    if (k) actie({ actie: "betaling.zet", maand: k.dataset.betaal, betaald: k.dataset.betaald === "true" });
  });
  $("form-instellingen").addEventListener("submit", async (e) => {
    e.preventDefault();
    const instellingen = {
      weekdagen: [...document.querySelectorAll('[name="weekdag"]:checked')].map((v) => Number(v.value)),
      opvang: $("in-opvang").value, startdatum: $("in-start").value,
      dagtarief: $("in-tarief").value, vanaf: $("in-vanaf").value,
    };
    if (await actie({ actie: "instellingen.opslaan", instellingen }, true)) toon("Opgeslagen.");
  });

  laad(true);
})();
