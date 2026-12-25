// Dashboard: kerncijfers, to-do en agenda. De btw-reservering komt uit de bestaande boekhouddata
// (alleen GET), berekend met dezelfde regels als de boekhoudpagina (belasting.js + boek-tools.js).
(function () {
  "use strict";
  const { $, esc, euro, datumNl, vandaag, toon, verzoek, stuur, probeer, zetHtml, kpi } = window.Beheer;
  const B = window.Belasting;
  const T = window.BoekTools;
  const kpis = {};
  let todos = [];
  let agenda = [];

  // ---------- kerncijfers ----------
  const VOLGORDE = ["documenten", "btw", "opvang", "lasten"];
  const TITELS = { documenten: ["Facturen & offertes", "/admin/facturen/"], btw: ["Btw-reservering", "/admin/boekhouding/"], opvang: ["Dagopvang openstaand", "/admin/dagopvang/"], lasten: ["Vaste lasten per maand", "/admin/vaste-lasten/"] };
  function renderKpi() {
    $("kpi").innerHTML = VOLGORDE.map((k) => {
      const v = kpis[k] || { waarde: "…", sub: "Laden" };
      return kpi(TITELS[k][0], v.waarde, v.sub, v.klasse, TITELS[k][1]);
    }).join("");
  }
  async function laadKpi(naam, fn) {
    try { kpis[naam] = await fn(); } catch { kpis[naam] = { waarde: "—", sub: "Kon niet laden" }; }
    renderKpi();
  }

  async function documenten() {
    const { documenten: docs = [] } = await verzoek("/api/documenten");
    const jaar = vandaag().slice(0, 4);
    const facturen = docs.filter((d) => d.type === "factuur" && String(d.datum).startsWith(jaar)).length;
    const open = docs.filter((d) => d.type === "offerte" && !d.omgezet_naar).length;
    return { waarde: String(facturen), sub: `facturen in ${jaar} · ${open} open ${open === 1 ? "offerte" : "offertes"}` };
  }

  async function btw() {
    const jaar = Math.max(2026, Number(vandaag().slice(0, 4)));
    let teBetalen = 0, eerste = null;
    // Ook het vorige jaar: Q4 loopt door tot eind januari.
    for (const j of [jaar - 1, jaar].filter((x) => x >= 2026)) {
      const { boek } = await verzoek("/api/boekhouding?jaar=" + j);
      const r = T.btwReservering(B.berekenJaar(boek), boek.aangiften, j);
      teBetalen += Math.round(r.teBetalen * 100);
      if (!eerste && r.volgendeDeadline) eerste = { q: r.volgendeKwartaal, datum: r.volgendeDeadline };
    }
    return { waarde: euro(teBetalen / 100), klasse: teBetalen > 0 ? "accent" : "", sub: eerste ? `Q${eerste.q} uiterlijk ${datumNl(eerste.datum)}` : "Niets te reserveren" };
  }

  async function opvang() {
    const { openstaand: o } = await verzoek("/api/dagopvang");
    const p = o.eerstvolgende;
    if (!p) return { waarde: euro(0), klasse: "groen", sub: "Alles betaald" };
    const naam = p.type === "vast" ? `vast ${p.periode.slice(5)} ${p.periode.slice(0, 4)}` : `flexibel ${datumNl(p.periode + "-01", { month: "long" })}`;
    const wanneer = p.status === "te_laat" ? "te laat sinds" : p.type === "vast" ? "vóór" : "uiterlijk";
    return { waarde: euro(o.bedrag), klasse: p.status === "te_laat" ? "rood" : "accent", sub: `Eerstvolgende: ${euro(p.bedrag)} ${naam}, ${wanneer} ${datumNl(p.vervaldatum)}` };
  }

  async function lasten() {
    const { totaal } = await verzoek("/api/vastelasten");
    const { aantal, perMaand, perJaar } = totaal.lasten;
    return { waarde: euro(perMaand), sub: `${aantal} posten · ${euro(perJaar)} per jaar` };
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
    if (ok) laadAgenda();
    return ok;
  }

  // ---------- agenda ----------
  const SOORT = { afspraak: "Afspraak", todo: "To-do", opvang: "Opvang", btw: "Btw" };
  function renderAgenda() {
    const nu = vandaag();
    // Dagelijkse opvang alleen voor de komende week, anders verdringt die de afspraken (de feed bevat alles).
    const week = new Date(Date.parse(nu) + 7 * 86400000).toISOString().slice(0, 10);
    const komend = agenda.filter((e) => e.datum >= nu && (e.soort !== "opvang" || e.datum <= week)).slice(0, 12);
    zetHtml($("agenda-lijst"), komend.map((e) =>
      `<li><span class="hoofd">${esc(e.titel)}<span class="sub">${datumNl(e.datum, { weekday: "short", day: "numeric", month: "short" })}` +
      `${e.begin ? ` · ${e.begin}${e.eind ? "–" + e.eind : ""}` : ""}${e.locatie ? " · " + esc(e.locatie) : ""}</span></span>` +
      `<span class="badge ${e.soort === "btw" ? "badge-accent" : ""}">${SOORT[e.soort]}</span>` +
      `<a class="btn btn-ghost btn-klein" data-f="d-${e.id}" href="/api/agenda?download=${encodeURIComponent(e.id)}" aria-label="Zet ${esc(e.titel)} in je agenda">.ics</a>` +
      (e.soort === "afspraak"
        ? `<button class="btn btn-ghost btn-klein" type="button" data-wijzig="${e.id}" data-f="e-${e.id}" aria-label="Wijzig ${esc(e.titel)}">✎</button>` +
          `<button class="btn btn-ghost btn-klein" type="button" data-weg="${e.id}" data-f="x-${e.id}" aria-label="Verwijder ${esc(e.titel)}">✕</button>`
        : "") + `</li>`).join("") || '<li class="leeg">Geen komende afspraken.</li>');
  }
  function zetAgenda(d) {
    agenda = d.items;
    $("feed-url").value = d.feed;
    $("feed-abonneer").href = d.feed.replace(/^https?:/, "webcal:");
    renderAgenda();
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
  $("ag-annuleer").addEventListener("click", sluitForm);
  $("form-agenda").addEventListener("submit", async (e) => {
    e.preventDefault();
    const item = Object.fromEntries(VELDEN.map((v) => [v, $("ag-" + v).value]));
    if (await agendaActie({ actie: "opslaan", item })) sluitForm();
  });
  $("agenda-lijst").addEventListener("click", (e) => {
    const wijzig = e.target.closest("[data-wijzig]");
    const weg = e.target.closest("[data-weg]");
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

  renderKpi();
  laadKpi("documenten", documenten);
  laadKpi("btw", btw);
  laadKpi("opvang", opvang);
  laadKpi("lasten", lasten);
  probeer(async () => { todos = (await verzoek("/api/todo")).items; renderTodo(); });
  laadAgenda();
})();
