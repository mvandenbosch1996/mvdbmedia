// Dagopvang: tabs, contract, aankomende dagen, kalender met selectie, betalingen en profiel.
(function () {
  "use strict";
  const { $, esc, euro, datumNl, vandaag, toon, verzoek, stuur, probeer, zetHtml } = window.Beheer;
  const EERSTE = 6; // aantal aankomende dagen vóór "Toon meer"
  const TABS = ["overzicht", "kalender", "betalen", "profiel"];
  const DAGNAMEN = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];
  const UITLEG = {
    aaneen: "Klik op de eerste en daarna op de laatste dag om meerdere dagen achter elkaar te kiezen.",
    los: "Klik op elke dag die je wilt kiezen. Nog een keer klikken haalt de dag weg.",
  };
  let maand = vandaag().slice(0, 7);
  let data = null;
  let alles = false;
  let modus = "aaneen";
  let anker = null;
  let gekozen = new Set();
  let betaalPost = null;

  const maandNaam = (m) => datumNl(m + "-01", { month: "long", year: "numeric" });
  const hoofdletter = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const dagNaam = (d) => datumNl(d, { weekday: "long", day: "numeric", month: "long" });
  const kortDag = (d) => datumNl(d, { weekday: "short", day: "numeric", month: "short" });
  const langeDatum = (d) => datumNl(d, { day: "numeric", month: "long", year: "numeric" });
  const meervoud = (n) => `${n} ${n === 1 ? "dag" : "dagen"}`;
  const geboekt = (d) => d.soort === "vast" || d.soort === "flex";
  const schuif = (m, n) => {
    const [j, mm] = m.split("-").map(Number);
    return new Date(Date.UTC(j, mm - 1 + n, 1)).toISOString().slice(0, 7);
  };
  const kwartaalNaam = (kw) => {
    const start = (Number(kw.slice(6)) - 1) * 3 + 1;
    const naam = (m) => datumNl(`${kw.slice(0, 4)}-${String(m).padStart(2, "0")}-01`, { month: "long" });
    return `${kw.slice(5)} ${kw.slice(0, 4)} (${naam(start)} – ${naam(start + 2)})`;
  };
  const postNaam = (p) => (p.type === "vast" ? `Kwartaal ${kwartaalNaam(p.periode)}` : `${p.type === "flex" ? "Flexibele dagen" : "Opvang"} ${maandNaam(p.periode)}`);
  const omschrijf = (d) => {
    if (d.ziek) return "Ziek / afwezig";
    if (d.periode && d.soort !== "flex") return `Vakantie: ${d.periode}, alleen flexibel`;
    if (d.soort === "vrij") return d.weekdag > 5 ? "Gesloten" : "Beschikbaar";
    return { vast: "Vaste dag", flex: "Flexibel geboekt", vervallen: "Vervallen" }[d.soort];
  };
  // Klasse en kort label van een kalenderdag.
  const uiterlijk = (d) => {
    if (d.ziek) return ["ziek", "Ziek"];
    if (d.soort === "flex") return ["s-flex", "Flex"];
    if (d.soort === "vast") return ["s-vast", "Vast"];
    if (d.periode) return ["s-vakantie", "Vakantie"];
    if (d.soort === "vervallen") return ["s-weg", "Weg"];
    return [d.weekdag > 5 ? "s-dicht" : "s-vrij", ""];
  };
  // ISO-weeknummer.
  const week = (iso) => {
    const d = new Date(iso + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  };

  // ---------- tabs ----------
  function kiesTab(naam, focus) {
    const tab = TABS.includes(naam) ? naam : TABS[0];
    for (const t of TABS) {
      const knop = $("tab-" + t);
      knop.setAttribute("aria-selected", String(t === tab));
      knop.tabIndex = t === tab ? 0 : -1;
      $("paneel-" + t).hidden = t !== tab;
    }
    if (focus) $("tab-" + tab).focus();
    $("tab-" + tab).scrollIntoView({ block: "nearest", inline: "nearest" });
    history.replaceState(null, "", "#" + tab);
  }

  // ---------- overzicht ----------
  function renderContract() {
    const { contract: c, instellingen: i, tarief } = data;
    $("contract-tarief").textContent = `Vast ${euro(tarief.vast)}`;
    $("contract-dagen").innerHTML = i.weekdagen.map((d) => `<li>${DAGNAMEN[d - 1]}</li>`).join("") || "<li>geen</li>";
    const som = c.tarief === null ? euro(c.bedrag) : `${c.dagen} × 1 × ${euro(c.tarief)} = ${euro(c.bedrag)}`;
    $("contract-regels").innerHTML =
      `<div><dt>Dit kwartaal (${esc(kwartaalNaam(c.periode))})</dt><dd>${meervoud(c.dagen)}</dd></div>` +
      `<div><dt>Kwartaalbedrag</dt><dd>${esc(som)}</dd></div>`;
    $("contract-vakantie").textContent = c.vervallen
      ? `${c.vervallen} vaste dag(en) vallen dit kwartaal door vakantie; wil je dan toch opvang, boek flexibel (${euro(tarief.flex)}).` : "";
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
        const label = d.ziek ? "Ziek" : geboekt(d) ? (d.soort === "vast" ? "Vast" : "Flexibel") : d.periode ? "Alleen flexibel" : "Vervallen";
        const sub = [d.periode, geboekt(d) && !d.ziek ? `${i.brengtijd}–${i.haaltijd}` : ""].filter(Boolean).join(" · ");
        return `<li><span class="hoofd">${esc(kortDag(d.datum))}<span class="sub">${esc(sub)}</span></span>` +
          `<span class="badge ${d.ziek ? "badge-rood" : geboekt(d) ? "badge-accent" : ""}">${label}</span>` +
          (geboekt(d) ? `<button class="btn btn-ghost btn-klein" type="button" data-ziek="${d.datum}" data-waarde="${!d.ziek}" data-f="z-${d.datum}" ` +
            `aria-label="${d.ziek ? "Toch aanwezig" : "Ziek of afwezig"} op ${esc(dagNaam(d.datum))}">${d.ziek ? "Herstel" : "Ziek/afwezig"}</button>` : "") + `</li>`;
      }).join("") + "</ul>").join("") || '<p class="leeg">Geen komende opvangdagen.</p>');
    $("meer").hidden = komend.length <= EERSTE;
    $("meer").textContent = alles ? "Toon minder" : `Toon meer (${komend.length - EERSTE})`;
    $("meer").setAttribute("aria-expanded", String(alles));
  }

  // ---------- kalender ----------
  function renderKalender() {
    const { maand: m, tarief } = data;
    const nu = vandaag();
    $("maand-titel").textContent = hoofdletter(maandNaam(m.maand));
    $("modus-uitleg").textContent = UITLEG[modus];
    $("leg-vast").textContent = `Vaste dag (${euro(tarief.vast)})`;
    $("leg-flex").textContent = `Flexibele boeking (${euro(tarief.flex)})`;
    const leeg = "<span></span>".repeat(m.dagen[0].weekdag - 1);
    zetHtml($("kalender"), leeg + m.dagen.map((d) => {
      const [klasse, label] = uiterlijk(d);
      return `<button type="button" class="dag ${klasse}${d.datum < nu ? " voorbij" : ""}${d.datum === nu ? " vandaag" : ""}" data-f="${d.datum}" data-datum="${d.datum}" data-soort="${d.soort}" ` +
        `aria-pressed="${gekozen.has(d.datum)}" aria-label="${esc(dagNaam(d.datum))}: ${esc(omschrijf(d))}" title="${esc(omschrijf(d))}">` +
        `<span>${Number(d.datum.slice(8))}</span>${label ? `<small>${label}</small>` : ""}</button>`;
    }).join(""));
    renderSamenvatting();
  }

  function renderSamenvatting() {
    const dagen = data.maand.dagen.filter((d) => gekozen.has(d.datum));
    if (!dagen.length) {
      zetHtml($("samenvatting"), '<p class="voor">Selecteer één of meer dagen in de kalender. Dit is voor <strong>Ziggy</strong>.</p>');
      return;
    }
    const n = dagen.length;
    const { flex, vast } = data.tarief;
    const een = n === 1 ? dagen[0] : null;
    const vastMag = dagen.some((d) => !d.periode);
    const knop = (actie, tekst, klasse) => `<button class="btn ${klasse || "btn-ghost"}" type="button" data-zet="${actie}" data-f="s-${actie}">${esc(tekst)}</button>`;
    zetHtml($("samenvatting"),
      `<p><strong>${meervoud(n)}</strong> voor Ziggy: ${esc(een ? dagNaam(een.datum) : `${kortDag(dagen[0].datum)} t/m ${kortDag(dagen[n - 1].datum)}`)}` +
      `${een ? `<br><span class="voor">Nu: ${esc(omschrijf(een))}</span>` : ""}</p>` +
      knop("flex", `Boek flexibel · ${n} × ${euro(flex)} = ${euro(Math.round(flex * 100) * n / 100)}`, "btn-oranje") +
      (vastMag ? knop("vast", `Zet als vaste dag (${euro(vast)})`) : "") +
      knop("vervallen", "Laat vervallen") +
      knop("standaard", "Terug naar contract") +
      (een && geboekt(een) ? knop("ziek", een.ziek ? "Toch aanwezig" : "Ziek / afwezig") : "") +
      knop("wis", "Wis selectie"));
  }

  function kiesDag(datum) {
    if (modus === "los") {
      if (!gekozen.delete(datum)) gekozen.add(datum);
    } else if (anker && anker !== datum) {
      const [van, tot] = [anker, datum].sort();
      gekozen = new Set(data.maand.dagen.map((d) => d.datum).filter((d) => d >= van && d <= tot));
      anker = null;
    } else {
      const weg = gekozen.size === 1 && gekozen.has(datum);
      gekozen = new Set(weg ? [] : [datum]);
      anker = weg ? null : datum;
    }
    renderKalender();
  }
  const wisSelectie = () => { gekozen = new Set(); anker = null; };

  // ---------- betalingen ----------
  const statusPil = (p) => (p.status === "betaald" ? '<span class="pil groen">✓ Betaald</span>' : p.status === "te_laat" ? '<span class="pil rood">Te laat</span>' : '<span class="pil">Open</span>');
  const uiterlijkTekst = (p) => (p.type === "vast" ? `Vooruit betalen, vóór ${langeDatum(p.vervaldatum)} (start kwartaal)` : `Uiterlijk ${langeDatum(p.vervaldatum)} (dag 1 t/m 7 van de volgende maand)`);
  const betaalKnop = (p, plek, klasse) =>
    `<button class="btn ${klasse}" type="button" data-post="${p.id}" data-betaald="${!p.betaling}" data-f="${plek}-${p.id}" ` +
    `aria-label="${p.betaling ? "Zet op open" : "Markeer als betaald"}: ${esc(postNaam(p))}">${p.betaling ? "Zet op open" : "Markeer betaald"}</button>`;

  const nuKaart = (p) =>
    `<article class="nu"><h3>Ziggy · ${esc(postNaam(p))}</h3><span class="pil">${p.status === "te_laat" ? "Te laat" : "Nog te betalen"}</span>` +
    `<p class="bedrag">${esc(euro(p.bedrag))}</p><p class="voor">${meervoud(p.dagen)} · ${esc(uiterlijkTekst(p))}</p>` +
    `<p class="envelop">✉ Betaal contant: doe het bedrag in de <strong>enveloppe aan het naamkaartje van Ziggy bij de kooi</strong>.</p>` +
    betaalKnop(p, "n", "btn-oranje") + `</article>`;

  function postKaart(p) {
    const b = p.betaling;
    const regel = (kop, waarde) => `<div><dt>${kop}</dt><dd>${waarde}</dd></div>`;
    const som = p.tarief !== null && Math.round(p.tarief * 100) * p.dagen === Math.round(p.bedrag * 100)
      ? `${p.dagen} × 1 hond × ${esc(euro(p.tarief))}` : meervoud(p.dagen);
    const rijen = regel("Honden", "Ziggy") + (p.type === "vast"
      ? regel("Kwartaal", esc(kwartaalNaam(p.periode))) + regel("Vaste dagen", som) + regel("Vervallen (vakantie)", `${p.vervallen} dag(en)`) + regel("Bedrag", `<strong>${esc(euro(p.bedrag))}</strong>`)
      : regel("Maand", esc(hoofdletter(maandNaam(p.periode)))) + regel("Dagen", String(p.dagen)) + regel("Totaal", `<strong>${esc(euro(p.bedrag))}</strong>`) +
        (b ? "" : regel("Betalen uiterlijk", esc(langeDatum(p.vervaldatum))))) +
      regel("Status", statusPil(p)) +
      (b ? regel("Betaald op", esc([langeDatum(b.datum), b.methode, b.notitie].filter(Boolean).join(" · "))) : "") +
      (b && p.planning !== p.bedrag ? regel("Planning nu", esc(euro(p.planning))) : "");
    // Flexibele dagen van een lopende of toekomstige maand zijn nog niet af te rekenen.
    const knop = p.later && p.type === "flex" ? '<p class="hint">Af te rekenen na afloop van de maand.</p>' : betaalKnop(p, "p", "btn-ghost");
    return `<article class="post"><dl>${rijen}</dl>${knop}</article>`;
  }

  function renderBetalingen() {
    const { posten, openstaand: o } = data;
    $("totaal").innerHTML = `Totaal openstaand<strong class="${o.bedrag > 0 ? "accent" : ""}">${esc(euro(o.bedrag))}</strong>`;
    const nu = posten.filter((p) => p.status !== "betaald" && !p.later).slice(0, 2);
    zetHtml($("nu-betalen"), nu.map(nuKaart).join("") || '<p class="voor">Niets te betalen.</p>');
    const extra = posten.filter((p) => p.status !== "betaald").length - nu.length;
    $("alle").hidden = !extra;
    $("alle").textContent = `Alle betalingen bekijken (${extra} extra openstaand)`;
    const opPeriode = (a, b) => a.periode.localeCompare(b.periode);
    zetHtml($("posten-vast"), posten.filter((p) => p.type === "vast").sort(opPeriode).map(postKaart).join("") || '<p class="voor">Nog geen kwartalen.</p>');
    zetHtml($("posten-flex"), posten.filter((p) => p.type !== "vast").sort(opPeriode).map(postKaart).join("") || '<p class="voor">Nog geen flexibele dagen.</p>');
  }

  // ---------- profiel ----------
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
    $("in-opvang").value = i.opvang;
    $("in-start").value = i.startdatum;
    $("in-ziek").checked = i.ziekBetaald;
  }

  function render(vulFormulier) {
    renderContract();
    renderKomend();
    renderKalender();
    renderBetalingen();
    renderPeriodes();
    if (vulFormulier) renderFormulier();
  }

  // ---------- data ----------
  const laad = (vul) => probeer(async () => {
    const gevraagd = maand;
    const d = await verzoek("/api/dagopvang?maand=" + gevraagd);
    if (gevraagd !== maand) return; // intussen verder gebladerd
    data = d;
    render(vul);
  });
  const actie = (body, vul) => probeer(async () => { data = await stuur("/api/dagopvang", { ...body, toon: maand }); render(vul); });

  // ---------- events ----------
  for (const t of TABS) $("tab-" + t).addEventListener("click", () => kiesTab(t));
  document.querySelector('[role="tablist"]').addEventListener("keydown", (e) => {
    const i = TABS.indexOf(e.target.dataset.tab);
    const naar = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (i < 0 || naar === undefined) return;
    e.preventDefault();
    kiesTab(TABS[(naar + TABS.length) % TABS.length], true);
  });
  window.addEventListener("hashchange", () => kiesTab(location.hash.slice(1)));

  const blader = (n) => { maand = schuif(maand, n); wisSelectie(); laad(true); };
  $("vorige").addEventListener("click", () => blader(-1));
  $("volgende").addEventListener("click", () => blader(1));
  for (const k of document.querySelectorAll("[data-modus]")) {
    k.addEventListener("click", () => {
      modus = k.dataset.modus;
      for (const x of document.querySelectorAll("[data-modus]")) x.setAttribute("aria-pressed", String(x === k));
      wisSelectie();
      if (data) renderKalender();
    });
  }
  $("kalender").addEventListener("click", (e) => {
    const k = e.target.closest("[data-datum]");
    if (k) kiesDag(k.dataset.datum);
  });
  $("samenvatting").addEventListener("click", async (e) => {
    const k = e.target.closest("[data-zet]");
    if (!k) return;
    const zet = k.dataset.zet;
    const dagen = data.maand.dagen.filter((d) => gekozen.has(d.datum));
    if (zet === "wis") { wisSelectie(); renderKalender(); return; }
    if (zet === "ziek") { await actie({ actie: "dag.ziek", datum: dagen[0].datum, ziek: !dagen[0].ziek }); return; }
    const over = zet === "vast" ? dagen.filter((d) => d.periode).length : 0;
    if (await actie({ actie: "dagen.zet", datums: dagen.map((d) => d.datum), status: zet })) {
      wisSelectie();
      renderKalender();
      toon(over ? `Opgeslagen. ${meervoud(over)} in de vakantie overgeslagen.` : "Opgeslagen.");
    }
  });
  $("komend").addEventListener("click", (e) => {
    const k = e.target.closest("[data-ziek]");
    if (k) actie({ actie: "dag.ziek", datum: k.dataset.ziek, ziek: k.dataset.waarde === "true" });
  });
  $("meer").addEventListener("click", () => { alles = !alles; renderKomend(); });
  $("alle").addEventListener("click", () => { $("vast-titel").scrollIntoView(); $("vast-titel").focus(); });
  $("paneel-betalen").addEventListener("click", (e) => {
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
    $("betaling-wat").textContent = `${postNaam(p)} · ${euro(p.bedrag)}`;
    $("dlg-betaling").showModal();
  });
  $("bt-annuleer").addEventListener("click", () => $("dlg-betaling").close());
  $("form-betaling").addEventListener("submit", async (e) => {
    e.preventDefault();
    const ok = await actie({ actie: "betaling.zet", post: betaalPost, betaald: true, datum: $("bt-datum").value, methode: $("bt-methode").value, notitie: $("bt-notitie").value });
    $("dlg-betaling").close();
    if (ok) toon("Gemarkeerd als betaald.");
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
      brengtijd: $("in-breng").value, haaltijd: $("in-haal").value,
      opvang: $("in-opvang").value, startdatum: $("in-start").value, ziekBetaald: $("in-ziek").checked,
    };
    if (await actie({ actie: "instellingen.opslaan", instellingen }, true)) toon("Opgeslagen.");
  });

  kiesTab(location.hash.slice(1));
  laad(true);
})();
