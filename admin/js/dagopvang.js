// Dagopvang: kalender met dagstatussen, aankomende dagen, betaalposten, contract en periodes.
(function () {
  "use strict";
  const { $, esc, euro, datumNl, vandaag, toon, verzoek, stuur, probeer, zetHtml } = window.Beheer;
  const EERSTE = 6; // aantal aankomende dagen vóór "Toon meer"
  let maand = vandaag().slice(0, 7);
  let data = null;
  let alles = false;
  let betaalPost = null;

  const maandNaam = (m) => datumNl(m + "-01", { month: "long", year: "numeric" });
  const dagNaam = (d) => datumNl(d, { weekday: "long", day: "numeric", month: "long" });
  const STATUS = { betaald: ["Betaald", "badge-groen"], open: ["Open", "badge-accent"], te_laat: ["Te laat", "badge-rood"] };
  const SOORT = { vast: "Vast", flex: "Flexibel", vervallen: "Vervallen", vrij: "Vrij" };
  const schuif = (m, n) => {
    const [j, mm] = m.split("-").map(Number);
    return new Date(Date.UTC(j, mm - 1 + n, 1)).toISOString().slice(0, 7);
  };
  const omschrijf = (d) => {
    if (d.ziek) return "Ziek / afwezig";
    if (d.periode && d.soort !== "flex") return `Alleen flexibel · ${d.periode}`;
    if (d.soort === "vrij") return d.weekdag > 5 ? "Gesloten" : "Beschikbaar";
    return SOORT[d.soort];
  };
  const postNaam = (p) => {
    if (p.type === "vast") return `Vaste dagen ${p.periode.slice(5)} ${p.periode.slice(0, 4)}`;
    return `${p.type === "flex" ? "Flexibele dagen" : "Opvang"} ${maandNaam(p.periode)}`;
  };
  // ISO-weeknummer en maandag van de week.
  const week = (iso) => {
    const d = new Date(iso + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  };

  function renderKalender() {
    const m = data.maand;
    $("maand-titel").textContent = maandNaam(m.maand);
    const leeg = "<span></span>".repeat(m.dagen[0].weekdag - 1);
    zetHtml($("kalender"), leeg + m.dagen.map((d) => {
      const uitleg = `${dagNaam(d.datum)}: ${omschrijf(d)}. Klik voor ${SOORT[d.volgende].toLowerCase()}`;
      return `<button type="button" class="dag s-${d.soort}${d.ziek ? " ziek" : ""}${d.afwijkend ? " afwijkend" : ""}${d.datum === vandaag() ? " vandaag" : ""}" ` +
        `data-f="${d.datum}" data-datum="${d.datum}" data-soort="${d.soort}" data-volgende="${d.volgende}" title="${esc(omschrijf(d))}" aria-label="${esc(uitleg)}">${Number(d.datum.slice(8))}</button>`;
    }).join(""));
    $("flex-loopt").textContent = m.maand >= vandaag().slice(0, 7) && m.flexDagen
      ? `Flexibel in ${maandNaam(m.maand)}: ${m.flexDagen} ${m.flexDagen === 1 ? "dag" : "dagen"}, ${euro(m.flexBedrag)}. Verschijnt na afloop van de maand bij Betalingen.` : "";
  }

  function renderKomend() {
    const { komend, instellingen: i } = data;
    const zichtbaar = alles ? komend : komend.slice(0, EERSTE);
    const weken = new Map();
    for (const d of zichtbaar) {
      const w = week(d.datum);
      if (!weken.has(w)) weken.set(w, []);
      weken.get(w).push(d);
    }
    zetHtml($("komend"), [...weken].map(([w, dagen]) =>
      `<h3 class="week">Week ${w}</h3><ul class="lijst">` + dagen.map((d) => {
        const geboekt = d.soort === "vast" || d.soort === "flex";
        const label = d.ziek ? "Ziek" : d.periode && !geboekt ? "Alleen flexibel" : SOORT[d.soort];
        const sub = [d.periode, geboekt && !d.ziek ? `${i.brengtijd}–${i.haaltijd}` : ""].filter(Boolean).join(" · ");
        return `<li><span class="hoofd">${esc(datumNl(d.datum, { weekday: "short", day: "numeric", month: "short" }))}<span class="sub">${esc(sub)}</span></span>` +
          `<span class="badge ${d.ziek ? "badge-rood" : geboekt ? "badge-accent" : ""}">${label}</span>` +
          (geboekt ? `<button class="btn btn-ghost btn-klein" type="button" data-ziek="${d.datum}" data-waarde="${!d.ziek}" data-f="z-${d.datum}" ` +
            `aria-label="${d.ziek ? "Toch aanwezig" : "Ziek of afwezig"} op ${esc(dagNaam(d.datum))}">${d.ziek ? "Herstel" : "Ziek/afwezig"}</button>` : "") + `</li>`;
      }).join("") + "</ul>").join("") || '<p class="leeg">Geen komende opvangdagen.</p>');
    $("meer").hidden = komend.length <= EERSTE;
    $("meer").textContent = alles ? "Toon minder" : `Toon meer (${komend.length - EERSTE})`;
    $("meer").setAttribute("aria-expanded", String(alles));
  }

  function renderBetalingen() {
    const { posten, openstaand: o } = data;
    $("totaal").innerHTML = `Totaal openstaand<strong class="${o.bedrag > 0 ? "accent" : ""}">${esc(euro(o.bedrag))}</strong>`;
    // Eerst wat nog betaald moet worden, daarna de historie (nieuwste boven).
    const rijen = [...posten.filter((p) => p.status !== "betaald"), ...posten.filter((p) => p.status === "betaald").reverse()];
    zetHtml($("posten"), rijen.map((p) => {
      const [label, klasse] = STATUS[p.status];
      const b = p.betaling;
      const details = b ? [`Betaald op ${datumNl(b.datum)}`, b.methode, b.notitie, p.planning !== p.bedrag ? `planning nu ${euro(p.planning)}` : ""].filter(Boolean).join(" · ") : "";
      return `<tr><td data-label="Post"><span>${esc(postNaam(p))}<span class="sub">${p.dagen} ${p.dagen === 1 ? "dag" : "dagen"}${details ? " · " + esc(details) : ""}</span></span></td>` +
        `<td data-label="Vervaldatum">${b ? "—" : esc(datumNl(p.vervaldatum))}</td>` +
        `<td data-label="Bedrag" class="r">${esc(euro(p.bedrag))}</td>` +
        `<td data-label="Status"><span class="badge ${klasse}">${label}</span></td>` +
        `<td class="r"><button class="btn btn-klein ${b ? "btn-ghost" : "btn-oranje"}" type="button" data-post="${p.id}" data-betaald="${!b}" data-f="p-${p.id}" ` +
        `aria-label="${b ? "Zet op open" : "Markeer als betaald"}: ${esc(postNaam(p))}">${b ? "Zet op open" : "Markeer betaald"}</button></td></tr>`;
    }).join("") || '<tr><td colspan="5" class="leeg">Nog niets te betalen.</td></tr>');
  }

  function renderPeriodes() {
    const nu = vandaag();
    const jaar = Number(nu.slice(0, 4));
    zetHtml($("feest-knoppen"), [jaar, jaar + 1].map((j) =>
      `<button class="btn btn-ghost btn-klein" type="button" data-feest="${j}" data-f="f-${j}">+ Feestdagen ${j}</button>`).join(""));
    zetHtml($("periodes"), data.periodes.filter((p) => p.tot >= `${jaar}-01-01`).sort((a, b) => Number(a.tot < nu) - Number(b.tot < nu) || a.van.localeCompare(b.van)).map((p) =>
      `<li><span class="hoofd">${esc(p.naam)}<span class="sub">${esc(datumNl(p.van))}${p.tot !== p.van ? " t/m " + esc(datumNl(p.tot)) : ""}${p.tot < nu ? " · voorbij" : ""}</span></span>` +
      `<button class="btn btn-ghost btn-klein" type="button" data-weg="${p.id}" data-f="x-${p.id}" aria-label="Verwijder ${esc(p.naam)}">✕</button></li>`).join("") ||
      '<li class="leeg">Nog geen periodes.</li>');
  }

  function renderFormulier() {
    const { instellingen: i, tarief, maand: m } = data;
    for (const v of document.querySelectorAll('[name="weekdag"]')) v.checked = i.weekdagen.includes(Number(v.value));
    $("in-vast").value = tarief.vast;
    $("in-flex").value = tarief.flex;
    $("in-vanaf").value = m.maand;
    $("in-breng").value = i.brengtijd;
    $("in-haal").value = i.haaltijd;
    $("in-termijn").value = i.termijn;
    $("in-opvang").value = i.opvang;
    $("in-start").value = i.startdatum;
    $("in-ziek").checked = i.ziekBetaald;
  }

  function render(vulFormulier) {
    renderKalender();
    renderKomend();
    renderBetalingen();
    renderPeriodes();
    if (vulFormulier) renderFormulier();
  }

  const laad = (vul) => probeer(async () => {
    const gevraagd = maand;
    const d = await verzoek("/api/dagopvang?maand=" + gevraagd);
    if (gevraagd !== maand) return; // intussen verder gebladerd
    data = d;
    render(vul);
  });
  const actie = (body, vul) => probeer(async () => { data = await stuur("/api/dagopvang", { ...body, toon: maand }); render(vul); });
  const sluitBetaling = () => {
    $("form-betaling").hidden = true;
    document.querySelector(`[data-post="${CSS.escape(betaalPost || "")}"]`)?.focus();
    betaalPost = null;
  };

  // Het tarievenformulier volgt de getoonde maand, zodat opslaan geen ander tarief overschrijft.
  $("vorige").addEventListener("click", () => { maand = schuif(maand, -1); laad(true); });
  $("volgende").addEventListener("click", () => { maand = schuif(maand, 1); laad(true); });
  $("kalender").addEventListener("click", (e) => {
    const k = e.target.closest("[data-datum]");
    if (k) actie({ actie: "dag.zet", datum: k.dataset.datum, status: k.dataset.volgende });
  });
  $("komend").addEventListener("click", (e) => {
    const k = e.target.closest("[data-ziek]");
    if (k) actie({ actie: "dag.ziek", datum: k.dataset.ziek, ziek: k.dataset.waarde === "true" });
  });
  $("meer").addEventListener("click", () => { alles = !alles; renderKomend(); });
  $("posten").addEventListener("click", (e) => {
    const k = e.target.closest("[data-post]");
    if (!k) return;
    if (k.dataset.betaald !== "true") {
      if (confirm("Betaling verwijderen en post weer openzetten?")) actie({ actie: "betaling.zet", post: k.dataset.post, betaald: false });
      return;
    }
    betaalPost = k.dataset.post;
    const p = data.posten.find((x) => x.id === betaalPost);
    $("form-betaling").reset();
    $("bt-datum").value = $("bt-datum").max = vandaag();
    $("betaling-kop").textContent = `${postNaam(p)} · ${euro(p.bedrag)}`;
    $("form-betaling").hidden = false;
    $("bt-datum").focus();
  });
  $("bt-annuleer").addEventListener("click", sluitBetaling);
  $("form-betaling").addEventListener("submit", async (e) => {
    e.preventDefault();
    const ok = await actie({ actie: "betaling.zet", post: betaalPost, betaald: true, datum: $("bt-datum").value, methode: $("bt-methode").value, notitie: $("bt-notitie").value });
    if (ok) { sluitBetaling(); toon("Gemarkeerd als betaald."); }
  });
  $("form-periode").addEventListener("submit", async (e) => {
    e.preventDefault();
    const periode = { naam: $("pe-naam").value, van: $("pe-van").value, tot: $("pe-tot").value };
    if (await actie({ actie: "periode.opslaan", periode })) e.target.reset();
  });
  $("feest-knoppen").addEventListener("click", async (e) => {
    const k = e.target.closest("[data-feest]");
    if (k && await actie({ actie: "periode.feestdagen", jaar: Number(k.dataset.feest) })) toon(`Feestdagen ${k.dataset.feest} toegevoegd.`);
  });
  $("periodes").addEventListener("click", (e) => {
    const k = e.target.closest("[data-weg]");
    if (k && confirm("Periode verwijderen?")) actie({ actie: "periode.verwijder", id: k.dataset.weg });
  });
  $("form-instellingen").addEventListener("submit", async (e) => {
    e.preventDefault();
    const instellingen = {
      weekdagen: [...document.querySelectorAll('[name="weekdag"]:checked')].map((v) => Number(v.value)),
      tariefVast: $("in-vast").value, tariefFlex: $("in-flex").value, vanaf: $("in-vanaf").value,
      brengtijd: $("in-breng").value, haaltijd: $("in-haal").value, termijn: $("in-termijn").value,
      opvang: $("in-opvang").value, startdatum: $("in-start").value, ziekBetaald: $("in-ziek").checked,
    };
    if (await actie({ actie: "instellingen.opslaan", instellingen }, true)) toon("Opgeslagen.");
  });

  laad(true);
})();
