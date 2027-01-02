// Dashboard: aandachtspunten, kerncijfers, grafiek, btw-potje, week, to-do en laatste documenten.
// De boekhouding wordt alleen gelezen (GET) en berekend met dezelfde regels als de boekhoudpagina
// (belasting.js + boek-tools.js). Welke regels waar horen, staat in dashboard-data.js.
(function () {
  "use strict";
  const { $, esc, euro, datumNl, vandaag, toon, verzoek, stuur, probeer, zetHtml, kpi, icoon, docTotaal, docLink, docKlant } = window.Beheer;
  const B = window.Belasting;
  const T = window.BoekTools;
  const D = window.DashboardData;

  let todos = [];
  let agenda = [];
  let docs = null, boeken = null, opvang = null, lasten = null;
  let jaar = 0; // gekozen boekjaar voor omzet, winst en grafiek
  let allesLater = false;
  const klaar = new Set(); // bronnen die geladen zijn
  const mislukt = new Set(); // bronnen die niet geladen konden worden

  const euroHeel = (n) => euro(Math.round(n)).replace(/,00$/, "");
  const dagMaand = (iso) => datumNl(iso, { day: "numeric", month: "long" });
  const meervoud = (n, een, meer) => `${n} ${n === 1 ? een : meer}`;
  const postNaam = (p) => (p.type === "vast" ? `Vaste dagen ${p.periode.slice(5)} ${p.periode.slice(0, 4)}` : `Flexibele dagen ${datumNl(p.periode + "-01", { month: "long" })}`);

  // ---------- begroeting ----------
  $("snel").innerHTML =
    `<a href="/admin/factuur/">${icoon("plus")}Factuur of offerte</a>` +
    `<button type="button" data-snel="afspraak">${icoon("plus")}Afspraak</button>` +
    `<button type="button" data-snel="taak">${icoon("plus")}Taak</button>`;
  function renderGroet() {
    const uur = new Date().getHours();
    const nu = vandaag();
    $("groet").textContent = `Goede${uur < 6 ? "nacht" : uur < 12 ? "morgen" : uur < 18 ? "middag" : "navond"} Michael`;
    const datum = datumNl(nu, { weekday: "long", day: "numeric", month: "long" });
    let tekst = datum[0].toUpperCase() + datum.slice(1) + ".";
    if (klaar.has("agenda")) {
      const komend = agenda.filter((e) => e.soort === "afspraak" && e.datum >= nu);
      const nuAantal = komend.filter((e) => e.datum === nu).length;
      if (nuAantal) tekst += ` Vandaag ${meervoud(nuAantal, "afspraak", "afspraken")}: ${komend[0].titel}${komend[0].begin ? " om " + komend[0].begin : ""}${nuAantal > 1 ? " is de eerste" : ""}.`;
      else tekst += komend.length ? ` Vandaag geen afspraken. Eerstvolgende: ${komend[0].titel}, ${datumNl(komend[0].datum, { weekday: "long", day: "numeric", month: "long" })}.` : " Er staan geen afspraken gepland.";
    }
    $("groet-tekst").textContent = tekst;
  }

  // ---------- dit vraagt aandacht ----------
  const BRONNEN = { docs: "offertes", boeken: "btw", opvang: "dagopvang", todo: "taken" };
  function termijn(x, nu) {
    const n = D.dagenTot(nu, x.datum);
    if (x.laat) return `<span class="laat">Te laat, was ${dagMaand(x.datum)}</span>`;
    return `<span>${n === 0 ? "Vandaag" : n === 1 ? "Morgen" : `Nog ${n} dagen`}, uiterlijk ${dagMaand(x.datum)}</span>`;
  }
  function aandachtRegel(x, nu) {
    if (x.soort === "opvang") {
      const meer = x.aantal > 1 ? ` en ${meervoud(x.aantal - 1, "andere post", "andere posten")}` : "";
      return { kleur: "koraal", ico: "poot", href: "/admin/dagopvang/#betalen", titel: "Dagopvang betalen", sub: `<span>${esc(postNaam(x.post))}${meer}. </span>${termijn(x, nu)}` };
    }
    if (x.soort === "aangifte" || x.soort === "btw-betalen") {
      const ander = x.jaar !== Math.max(2026, Number(nu.slice(0, 4))) ? `<span>. Kies daar boekjaar ${x.jaar}</span>` : "";
      return { kleur: "oranje", ico: "klok", href: "/admin/boekhouding/", titel: `Btw ${x.soort === "aangifte" ? "aangeven" : "betalen"}, Q${x.kwartaal} ${x.jaar}`, sub: termijn(x, nu) + ander };
    }
    if (x.soort === "taken") return { kleur: "koraal", ico: "vink", href: "#todo-titel", titel: meervoud(x.aantal, "taak is te laat", "taken zijn te laat"), sub: `<span>${esc(x.tekst)}, was ${dagMaand(x.datum)}</span>` };
    return { kleur: "geel", ico: "document", href: "/admin/facturen/", titel: meervoud(x.aantal, "offerte staat open", "offertes staan open"), sub: `<span>Incl. btw${x.datum ? `, oudste van ${dagMaand(x.datum)}` : ""}</span>` };
  }
  function renderAandacht() {
    const nu = vandaag();
    const pot = boeken && D.btwPot(boeken, nu);
    const punten = D.aandacht({ pot, opvang, docs, todos, totaalVan: docTotaal }, nu).map((x) => {
      const r = aandachtRegel(x, nu);
      return `<li class="k-${r.kleur}"><a href="${r.href}"><span class="teken">${icoon(r.ico)}</span><span class="wat"><b>${r.titel}</b>${r.sub}</span>` +
        `${x.bedrag ? `<span class="geld">${x.bedrag < 0 ? "terug " : ""}${euroHeel(Math.abs(x.bedrag))}</span>` : ""}</a></li>`;
    });
    // Nooit "alles is bij" melden zolang een bron ontbreekt.
    const weg = Object.keys(BRONNEN).filter((b) => mislukt.has(b));
    const rustig = (kleur, ico, titel, sub) => `<li class="k-${kleur}"><div class="rustig"><span class="teken">${icoon(ico)}</span><span class="wat"><b>${titel}</b><span>${sub}</span></span></div></li>`;
    if (weg.length) punten.push(rustig("koraal", "kruis", "Niet alles kon laden", `Ontbreekt: ${weg.map((b) => BRONNEN[b]).join(", ")}. Ververs de pagina.`));
    else if (!Object.keys(BRONNEN).every((b) => klaar.has(b))) { if (!punten.length) punten.push(rustig("geel", "klok", "Even kijken", "Gegevens laden")); }
    else if (!punten.length) punten.push(rustig("mint", "vink", "Alles is bij", "Niets dat nu aandacht vraagt."));
    zetHtml($("aandacht"), punten.join(""));
  }

  // ---------- kerncijfers ----------
  function renderKpi() {
    const wacht = (bron) => (mislukt.has(bron) ? ["—", "Kon niet laden"] : ["…", "Laden"]);
    let omzet = wacht("boeken"), winst = wacht("boeken"), op = wacht("opvang"), over = wacht("lasten");
    if (boeken) {
      const c = B.berekenJaar(boeken[jaar]);
      omzet = [euro(c.omzetNetto), "excl. btw"];
      winst = [euro(c.winst), `na ${euro(c.kostenNetto)} kosten`, c.winst < 0 ? "rood" : ""];
    }
    if (opvang) {
      const p = opvang.eerstvolgende;
      op = p ? [euro(opvang.bedrag), `${postNaam(p)}, ${p.status === "te_laat" ? "te laat sinds" : p.type === "vast" ? "vóór" : "uiterlijk"} ${datumNl(p.vervaldatum)}`, p.status === "te_laat" ? "rood" : ""] : [euro(0), "Alles betaald", "groen"];
    }
    if (lasten) over = [euro(lasten.totaal.over.perMaand), `${euro(lasten.totaal.inkomsten.perMaand)} in, ${euro(lasten.totaal.lasten.perMaand)} uit`, lasten.totaal.over.perMaand < 0 ? "rood" : ""];
    const naam = boeken ? " " + jaar : "";
    zetHtml($("kpi"),
      kpi("Omzet" + naam, ...omzet, "", "/admin/boekhouding/", "oranje") +
      kpi("Winst" + naam, winst[0], winst[1], winst[2], "/admin/boekhouding/", "mint") +
      kpi("Dagopvang open", op[0], op[1], op[2], "/admin/dagopvang/", "blauw") +
      kpi("Privé over per maand", over[0], over[1], over[2], "/admin/vaste-lasten/", "koraal"));
  }

  // ---------- grafiek ----------
  let maandRijen = null;
  function renderGrafiek() {
    if (!boeken) { $("grafiek").innerHTML = `<p class="leeg${mislukt.has("boeken") ? " fout" : ""}">${mislukt.has("boeken") ? "Kon de boekhouding niet laden." : "Laden"}</p>`; return; }
    zetHtml($("jaren"), Object.keys(boeken).map((j) => `<button type="button" data-jaar="${j}" data-f="j-${j}" aria-pressed="${Number(j) === jaar}">${j}</button>`).join(""));
    const v = T.periodeVergelijking(boeken[jaar], jaar, "maand", 0);
    maandRijen = v.rijen;
    window.Grafiek.teken($("grafiek"), maandRijen, euro);
    const q = v.aangifteKwartalen;
    $("grafiek-noot").hidden = !q.length;
    $("grafiek-noot").textContent = q.length ? `${q.map((k) => "Q" + k).join(" en ")} komt uit de ingediende aangifte en heeft geen cijfers per maand. In omzet en winst telt het wel mee.` : "";
    $("maanden").innerHTML = maandRijen.map((r) => `<tr><th scope="row">${r.label}</th><td class="r">${euro(r.omzet)}</td><td class="r">${euro(r.kosten)}</td><td class="r">${euro(r.verschil)}</td></tr>`).join("");
  }
  let breedte = 0;
  new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (maandRijen && w !== breedte) window.Grafiek.teken($("grafiek"), maandRijen, euro);
    breedte = w;
  }).observe($("grafiek"));

  // ---------- btw-potje ----------
  function potStatus(k) {
    if (k.status === "voldaan") return "Voldaan";
    if (k.status === "ingediend") return k.saldo > 0 ? `Ingediend, betalen vóór ${dagMaand(D.plusDagen(k.deadline, 1))}` : k.saldo < 0 ? "Ingediend, krijg je terug" : "Ingediend";
    if (!k.afgelopen) return k.saldo < 0 ? "Loopt nog, nu terug te vragen" : "Loopt nog";
    return `Aangeven uiterlijk ${dagMaand(k.deadline)}`;
  }
  function renderPot() {
    if (!boeken) { $("pot").innerHTML = `<p class="leeg${mislukt.has("boeken") ? " fout" : ""}">${mislukt.has("boeken") ? "Kon de btw niet laden." : "Laden"}</p>`; return; }
    const pot = D.btwPot(boeken, vandaag());
    const eerste = pot.kwartalen.find((k) => k.moet || (k.status === "ingediend" && k.openstaand && k.saldo > 0));
    // De laatste vier, met in elk geval het kwartaal dat als eerste aan de beurt is.
    const zichtbaar = pot.kwartalen.filter((k, i, alle) => k === eerste || i >= alle.length - 4);
    $("pot").innerHTML = `<div class="potbedrag"><strong>${euro(pot.teBetalen)}</strong><span>opzij zetten${pot.terug ? `, ${euro(pot.terug)} krijg je terug` : ""}</span></div>` +
      (zichtbaar.length ? `<ul class="kwartalen">${zichtbaar.map((k) => `<li class="${k === eerste ? "nu" : ""}"><b>Q${k.kwartaal} ${k.jaar}</b><span>${potStatus(k)}</span><b>${k.saldo < 0 ? "− " : ""}${euro(Math.abs(k.saldo))}</b></li>`).join("")}</ul>` : '<p class="leeg">Nog geen btw-gegevens.</p>');
  }

  // ---------- laatste documenten ----------
  function renderDocs() {
    if (!docs) { $("docs").innerHTML = `<li class="leeg${mislukt.has("docs") ? " fout" : ""}">${mislukt.has("docs") ? "Kon documenten niet laden." : "Laden"}</li>`; return; }
    const ditJaar = vandaag().slice(0, 4);
    const aantal = docs.filter((d) => d.type === "factuur" && String(d.datum).startsWith(ditJaar)).length;
    const open = docs.filter((d) => d.type === "offerte" && !d.omgezet_naar).length;
    $("docs-telling").textContent = `${meervoud(aantal, "factuur", "facturen")} in ${ditJaar}, ${meervoud(open, "open offerte", "open offertes")}`;
    $("docs").innerHTML = docs.slice(0, 5).map((d) =>
      `<li><a href="${docLink(d.nummer)}"><span class="soort k-${d.type === "factuur" ? "oranje" : "geel"}">${d.type === "factuur" ? "Factuur" : "Offerte"}</span>` +
      `<span class="wie">${esc(docKlant(d))}<span>${esc(d.nummer)}${/^\d{4}-\d{2}-\d{2}$/.test(d.datum) ? ", " + dagMaand(d.datum) : ""}</span></span><span class="bedrag">${euro(docTotaal(d))}</span></a></li>`).join("") || '<li class="leeg">Nog geen documenten.</li>';
  }

  // ---------- to-do ----------
  function renderTodo() {
    const nu = vandaag();
    const rijen = todos.slice().sort((a, b) =>
      Number(a.klaar) - Number(b.klaar) || (a.deadline || "9999").localeCompare(b.deadline || "9999") || a.aangemaakt.localeCompare(b.aangemaakt));
    $("wis-klaar").hidden = !todos.some((t) => t.klaar);
    zetHtml($("todo-lijst"), rijen.map((t) => {
      const laat = !t.klaar && t.deadline && t.deadline < nu;
      return `<li class="${t.klaar ? "klaar" : ""}"><input type="checkbox" id="t-${t.id}" data-f="t-${t.id}" data-id="${t.id}"${t.klaar ? " checked" : ""}>` +
        `<label class="hoofd vink" for="t-${t.id}"><span>${esc(t.tekst)}` +
        (t.deadline ? `<span class="sub ${laat ? "rood" : ""}">${laat ? "Te laat · " : ""}${datumNl(t.deadline)}</span>` : "") +
        `</span></label><button class="btn btn-ghost btn-klein" type="button" data-weg="${t.id}" data-f="w-${t.id}" aria-label="Verwijder ${esc(t.tekst)}">✕</button></li>`;
    }).join("") || '<li class="leeg">Niets meer te doen.</li>');
  }
  async function todo(body) {
    const ok = await probeer(async () => { todos = (await stuur("/api/todo", body)).items; });
    renderTodo();
    renderAandacht();
    if (ok) laadAgenda();
    return ok;
  }

  // ---------- agenda ----------
  const SOORT = { afspraak: "oranje", todo: "geel", opvang: "blauw", btw: "mint", last: "koraal", inkomst: "mint" };
  function agendaRegel(e) {
    const tijd = e.begin ? `${e.begin}${e.eind ? "–" + e.eind : ""}` : "";
    const sub = {
      afspraak: [tijd || "Hele dag", e.locatie].filter(Boolean).join(", "),
      todo: "Taak", opvang: tijd, btw: "Btw",
      last: `${euro(e.bedrag || 0)} wordt afgeschreven`, inkomst: `${euro(e.bedrag || 0)} komt binnen`,
    }[e.soort];
    const titel = esc(e.soort === "todo" ? e.titel.replace(/^To-do: /, "") : e.titel);
    const knop = (attr, f, ico, label) => `<button class="knopje" type="button" ${attr}="${e.id}" data-f="${f}-${e.id}" aria-label="${label} ${titel}">${icoon(ico)}</button>`;
    const knoppen = e.soort === "last" || e.soort === "inkomst" ? "" :
      `<span class="knopjes"><a class="knopje" data-f="d-${e.id}" href="/api/agenda?download=${encodeURIComponent(e.id)}" aria-label="Zet ${titel} in je agenda (.ics)" title="Zet in je agenda (.ics)">${icoon("download")}</a>` +
      (e.soort === "afspraak" ? knop("data-wijzig", "e", "potlood", "Wijzig") + knop("data-weg", "x", "kruis", "Verwijder") : "") + "</span>";
    return `<li class="k-${SOORT[e.soort]}"><span class="hoofd">${titel}<span class="sub">${esc(sub)}</span></span>${knoppen}</li>`;
  }
  const dagRij = (g, opties) => `<div class="dagrij"><h3>${datumNl(g.datum, opties)}</h3><ul>${g.items.map(agendaRegel).join("")}</ul></div>`;
  const LATER = 3; // aantal dagen onder "Daarna" voordat de knop verschijnt
  function renderAgenda() {
    const nu = vandaag();
    const plan = D.planning(agenda, lasten ? lasten.items : [], nu);
    const perDag = new Map(plan.week.map((g) => [g.datum, [...new Set(g.items.map((e) => SOORT[e.soort]))]]));
    $("weekstrook").innerHTML = plan.dagen.map((d) =>
      `<div class="${d === nu ? "vandaag" : ""}">${datumNl(d, { weekday: "short" })}<b>${Number(d.slice(8))}</b><span class="stippen">${(perDag.get(d) || []).map((k) => `<i class="k-${k}"></i>`).join("")}</span></div>`).join("");
    const later = allesLater ? plan.later : plan.later.slice(0, LATER);
    zetHtml($("agenda-lijst"),
      (plan.week.map((g) => dagRij(g, { weekday: "short", day: "numeric" })).join("") || '<p class="leeg">Niets gepland deze week.</p>') +
      (later.length ? '<h3 class="tussenkop">Daarna</h3>' + later.map((g) => dagRij(g, { day: "numeric", month: "short" })).join("") : "") +
      (plan.later.length > LATER ? `<button class="btn btn-ghost btn-klein" type="button" data-later data-f="later" aria-expanded="${allesLater}">${allesLater ? "Toon minder" : `Toon alles (nog ${plan.later.length - LATER})`}</button>` : ""));
  }
  function zetAgenda(d) {
    agenda = d.items;
    klaar.add("agenda");
    $("feed-url").value = d.feed;
    $("feed-abonneer").href = d.feed.replace(/^https?:/, "webcal:");
    renderAgenda();
    renderGroet();
  }
  const laadAgenda = () => probeer(async () => zetAgenda(await verzoek("/api/agenda")));
  const agendaActie = (body) => probeer(async () => zetAgenda(await stuur("/api/agenda", body)));

  const VELDEN = ["id", "titel", "datum", "begin", "eind", "locatie", "notitie"];
  function openForm(e) {
    for (const v of VELDEN) $("ag-" + v).value = e?.[v] || "";
    if (!e) $("ag-datum").value = vandaag();
    $("form-agenda").hidden = false;
    $("nieuw-afspraak").setAttribute("aria-expanded", "true");
    $("ag-titel").focus();
  }
  function sluitForm() {
    $("form-agenda").hidden = true;
    $("nieuw-afspraak").setAttribute("aria-expanded", "false");
    $("nieuw-afspraak").focus();
  }

  // ---------- events ----------
  $("form-todo").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (await todo({ actie: "toevoegen", tekst: $("todo-tekst").value, deadline: $("todo-datum").value })) e.target.reset();
  });
  $("todo-lijst").addEventListener("change", (e) => { if (e.target.dataset.id) todo({ actie: "zet", id: e.target.dataset.id, klaar: e.target.checked }); });
  $("todo-lijst").addEventListener("click", (e) => { const k = e.target.closest("[data-weg]"); if (k) todo({ actie: "verwijder", id: k.dataset.weg }); });
  $("wis-klaar").addEventListener("click", () => todo({ actie: "wis-klaar" }));

  $("nieuw-afspraak").addEventListener("click", () => openForm(null));
  $("snel").addEventListener("click", (e) => {
    const knop = e.target.closest("[data-snel]");
    if (knop?.dataset.snel === "afspraak") openForm(null);
    if (knop?.dataset.snel === "taak") $("todo-tekst").focus();
  });
  $("jaren").addEventListener("click", (e) => {
    const knop = e.target.closest("[data-jaar]");
    if (!knop) return;
    jaar = Number(knop.dataset.jaar);
    renderKpi();
    renderGrafiek();
  });
  $("ag-annuleer").addEventListener("click", sluitForm);
  $("form-agenda").addEventListener("submit", async (e) => {
    e.preventDefault();
    const item = Object.fromEntries(VELDEN.map((v) => [v, $("ag-" + v).value]));
    if (await agendaActie({ actie: "opslaan", item })) sluitForm();
  });
  $("agenda-lijst").addEventListener("click", (e) => {
    const wijzig = e.target.closest("[data-wijzig]");
    const weg = e.target.closest("[data-weg]");
    if (e.target.closest("[data-later]")) { allesLater = !allesLater; renderAgenda(); }
    if (wijzig) openForm(agenda.find((a) => a.id === wijzig.dataset.wijzig));
    if (weg && confirm("Afspraak verwijderen?")) agendaActie({ actie: "verwijder", id: weg.dataset.weg });
  });

  $("feed-kopieer").addEventListener("click", () => probeer(async () => {
    await navigator.clipboard.writeText($("feed-url").value);
    toon("Link gekopieerd.");
  }));
  $("feed-vernieuw").addEventListener("click", async () => {
    if (!confirm("Nieuwe link maken? Je iPhone moet dan opnieuw abonneren; de oude link werkt niet meer.")) return;
    if (await agendaActie({ actie: "token.vernieuwen" })) toon("Nieuwe feed-link gemaakt.");
  });

  // ---------- start ----------
  function renderAlles() { renderAandacht(); renderKpi(); renderGrafiek(); renderPot(); renderDocs(); }
  async function bron(naam, fn, na) {
    try { await fn(); klaar.add(naam); } catch { mislukt.add(naam); }
    na();
    renderAandacht();
  }
  renderGroet();
  renderAlles();
  bron("docs", async () => { docs = (await verzoek("/api/documenten")).documenten || []; }, renderDocs);
  bron("boeken", async () => {
    // Ook het vorige jaar: Q4 loopt door tot eind januari.
    const dit = Math.max(2026, Number(vandaag().slice(0, 4)));
    const geladen = {};
    await Promise.all([dit - 1, dit].filter((j) => j >= 2026).map(async (j) => { geladen[j] = (await verzoek("/api/boekhouding?jaar=" + j)).boek; }));
    jaar = D.standaardJaar(geladen, vandaag());
    boeken = geladen;
  }, () => { renderKpi(); renderGrafiek(); renderPot(); });
  bron("opvang", async () => { opvang = (await verzoek("/api/dagopvang")).openstaand; }, renderKpi);
  bron("lasten", async () => { lasten = await verzoek("/api/vastelasten"); }, () => { renderKpi(); if (klaar.has("agenda")) renderAgenda(); });
  bron("todo", async () => { todos = (await verzoek("/api/todo")).items; }, () => {
    if (klaar.has("todo")) renderTodo();
    else $("todo-lijst").innerHTML = '<li class="leeg fout">Kon taken niet laden.</li>';
  });
  laadAgenda().then((ok) => { if (!ok) $("agenda-lijst").innerHTML = '<p class="leeg fout">Kon agenda niet laden.</p>'; });
})();
