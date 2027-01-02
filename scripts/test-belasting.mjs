// Rekentests voor admin/js/belasting.js en de validatie in functions/_lib/boekhouding.js.
//   node scripts/test-belasting.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const B = createRequire(import.meta.url)(path.join(ROOT, 'admin/js/belasting.js'));
const V = await import(pathToFileURL(path.join(ROOT, 'functions/_lib/boekhouding.js')).href);
const T = createRequire(import.meta.url)(path.join(ROOT, 'admin/js/boek-tools.js'));

let fouten = 0;
const is = (naam, ok, extra = '') => { if (!ok) { fouten++; console.log(`  ✗ ${naam} ${extra}`); } };
const gelijk = (naam, a, b) => is(naam, a === b, `(was ${JSON.stringify(a)}, verwacht ${JSON.stringify(b)})`);

// ---- kwartalen & deadlines
gelijk('Q van 15 juni', B.kwartaalVan('2026-06-15'), 2);
gelijk('Q van 1 jan', B.kwartaalVan('2026-01-01'), 1);
gelijk('Q van 31 dec', B.kwartaalVan('2026-12-31'), 4);
gelijk('deadline Q1', B.deadline(2026, 1), '2026-04-30');
gelijk('deadline Q2', B.deadline(2026, 2), '2026-07-31');
gelijk('deadline Q3', B.deadline(2026, 3), '2026-10-31');
gelijk('deadline Q4', B.deadline(2026, 4), '2027-01-31');

// ---- btw per kwartaal, incl. voorbelasting van vóór de start
const data = {
  omzet: [
    { kwartaal: 2, netto: 1000, tarief: 21 },
    { kwartaal: 2, netto: 200, tarief: 9 },
    { kwartaal: 2, netto: 300, tarief: 0 },
    { kwartaal: 3, netto: 0.1, tarief: 21 },
  ],
  kosten: [
    { kwartaal: 2, netto: 400, btw: 84, voorStart: true },
    { kwartaal: 2, netto: 100, btw: 21, voorStart: false },
    { kwartaal: 3, netto: 1000, btw: 210, voorStart: false },
  ],
  aangiften: {},
};
let k2 = B.berekenKwartaal(data, 2);
gelijk('Q2 omzet netto', k2.berekend.omzetNetto, 1500);
gelijk('Q2 btw omzet', k2.berekend.btwOmzet, 228);
gelijk('Q2 voorbelasting', k2.berekend.voorbelasting, 105);
gelijk('Q2 waarvan vóór start', k2.berekend.voorbelastingVoorStart, 84);
gelijk('Q2 saldo te betalen', k2.saldo, 123);
gelijk('Q3 saldo te ontvangen', B.berekenKwartaal(data, 3).saldo, -209.98);
gelijk('Q2 status open', k2.status, 'open');

// ---- btw verlegd: 21% erbij in 5a én 5b, saldo ongewijzigd; bestaande records zonder kenmerk blijven regulier
{
  const vd = {
    omzet: [{ kwartaal: 3, netto: 1000, tarief: 21 }],
    kosten: [
      { kwartaal: 3, netto: 123.99, btw: 0, verlegd: true },
      { kwartaal: 3, netto: 50, btw: 0, verlegd: true },
      { kwartaal: 3, netto: 200, btw: 0 },
      { kwartaal: 3, netto: 100, btw: 21 },
    ],
    aangiften: {},
  };
  const zonder = { omzet: vd.omzet, kosten: vd.kosten.filter((k) => !k.verlegd), aangiften: {} };
  const k3 = B.berekenKwartaal(vd, 3);
  gelijk('oude verlegd-records (zonder regio) tellen als EU/4b', k3.verlegd.eu.netto, 173.99);
  gelijk('oude verlegd-records: niets in 4a', k3.verlegd.nonEu.aantal, 0);
  gelijk('verlegd hele euro\'s (afgekapt)', k3.verlegd.eu.nettoHeleEuros, 173);
  gelijk('verlegde btw 21%', k3.verlegd.btw, 36.54);
  gelijk('verlegd aantal', k3.verlegd.aantal, 2);
  gelijk('5a = omzetbtw + verlegd', k3.berekend.btwOmzet, B.rond(210 + 36.54));
  gelijk('5b = bon-voorbelasting + verlegd', k3.berekend.voorbelasting, B.rond(21 + 36.54));
  gelijk('saldo ongewijzigd door verlegging', k3.saldo, B.berekenKwartaal(zonder, 3).saldo);
  gelijk('0%-record zonder kenmerk blijft regulier', B.berekenKwartaal({ omzet: [], kosten: [{ kwartaal: 3, netto: 40, btw: 0 }], aangiften: {} }, 3).verlegd.aantal, 0);
  gelijk('kosten tellen volledig mee in winst', k3.berekend.kostenNetto, 473.99);
}

// ---- verlegd gesplitst: 4a (buiten EU) en 4b (EU), samen in 5a én 5b, saldo ongewijzigd
{
  const gem = {
    omzet: [{ kwartaal: 3, netto: 1000, tarief: 21 }],
    kosten: [
      { kwartaal: 3, netto: 18.5, btw: 0, verlegd: true, verlegdRegio: 'non_eu' },
      { kwartaal: 3, netto: 18.5, btw: 0, verlegd: true, verlegdRegio: 'non_eu' },
      { kwartaal: 3, netto: 90.99, btw: 0, verlegd: true, verlegdRegio: 'non_eu' },
      { kwartaal: 3, netto: 200, btw: 0, verlegd: true, verlegdRegio: 'eu' },
      { kwartaal: 3, netto: 50, btw: 0, verlegd: true },
      { kwartaal: 3, netto: 75, btw: 0 },
      { kwartaal: 3, netto: 100, btw: 21 },
    ],
    aangiften: {},
  };
  const q = B.berekenKwartaal(gem, 3);
  gelijk('4a netto', q.verlegd.nonEu.netto, 127.99);
  gelijk('4a hele euro\'s', q.verlegd.nonEu.nettoHeleEuros, 127);
  gelijk('4a btw (3,89 + 3,89 + 19,11)', q.verlegd.nonEu.btw, 26.89);
  gelijk('4a aantal', q.verlegd.nonEu.aantal, 3);
  gelijk('4b netto (eu + oud record)', q.verlegd.eu.netto, 250);
  gelijk('4b hele euro\'s', q.verlegd.eu.nettoHeleEuros, 250);
  gelijk('4b btw', q.verlegd.eu.btw, 52.5);
  gelijk('verlegd totaal = 4a + 4b', q.verlegd.btw, B.rond(26.89 + 52.5));
  gelijk('5a = omzetbtw + 4a + 4b', q.berekend.btwOmzet, B.rond(210 + 26.89 + 52.5));
  gelijk('5b = bon-btw + 4a + 4b', q.berekend.voorbelasting, B.rond(21 + 26.89 + 52.5));
  gelijk('saldo = alleen omzetbtw − bon-btw', q.saldo, 189);
  gelijk('terug te vragen = alleen reguliere voorbelasting (excl. verlegd)', q.berekend.voorbelastingBon, 21);
  gelijk('verlegd per saldo 0', q.verlegd.perSaldo, 0);
  gelijk('5b = terug te vragen + verlegd', q.berekend.voorbelasting, B.rond(q.berekend.voorbelastingBon + q.verlegd.btw));
  gelijk('5a = omzetbtw + verlegd', q.berekend.btwOmzet, B.rond(q.berekend.btwOmzetEigen + q.verlegd.btw));
  gelijk('verlegdRegio eu default', B.verlegdRegio({ verlegd: true }), 'eu');
  gelijk('verlegdRegio non_eu', B.verlegdRegio({ verlegd: true, verlegdRegio: 'non_eu' }), 'non_eu');
  gelijk('verlegdRegio regulier', B.verlegdRegio({ btw: 0 }), null);
  gelijk('verlegdRegio negeert regio zonder verlegd-vlag', B.verlegdRegio({ verlegdRegio: 'non_eu' }), null);
}

// ---- reeds ingediend: aangegeven bedragen gaan voor, afwijking wordt getoond
data.aangiften[2] = { ingediend: true, voldaan: false, btwOmzet: 200, voorbelasting: 100, omzetNetto: 1400, kostenNetto: 450 };
k2 = B.berekenKwartaal(data, 2);
gelijk('Q2 ingediend → aangegeven saldo', k2.saldo, 100);
gelijk('Q2 afwijking', k2.afwijking, 23);
gelijk('Q2 status ingediend', k2.status, 'ingediend');
gelijk('Q2 jaaromzet uit administratie', k2.jaarOmzet, 1500);
data.aangiften[2].voldaan = true;
gelijk('Q2 status voldaan', B.berekenKwartaal(data, 2).status, 'voldaan');

// ---- kwartaal zonder administratie maar wel aangifte (bijv. Q1 al gedaan, niets ingevoerd)
const alleenAangifte = { omzet: [], kosten: [], aangiften: { 1: { ingediend: true, btwOmzet: 50, voorbelasting: 10, omzetNetto: 240, kostenNetto: 40 } } };
const q1 = B.berekenKwartaal(alleenAangifte, 1);
gelijk('Q1 bron aangifte', q1.bron, 'aangifte');
gelijk('Q1 jaaromzet uit aangifte', q1.jaarOmzet, 240);
const jaar = B.berekenJaar(alleenAangifte);
gelijk('jaar winst uit aangifte', jaar.winst, 200);
gelijk('jaar nog te betalen', jaar.btwNogTeBetalen, 40);

// ---- floating point: 0,1 + 0,2 mag niet naar 0,30000000000000004
const fp = B.berekenKwartaal({ omzet: [{ kwartaal: 1, netto: 0.1, tarief: 0 }, { kwartaal: 1, netto: 0.2, tarief: 0 }], kosten: [], aangiften: {} }, 1);
gelijk('geen float-ruis', fp.berekend.omzetNetto, 0.3);

// ---- inkomstenbelasting 2026
const ib = (winst, o) => B.berekenInkomstenbelasting(winst, { urencriterium: true, starter: false, extraWinst: 0, ...o }, 2026);
let r = ib(30000);
gelijk('ZA', r.zelfstandigenaftrek, 1200);
gelijk('winst na aftrek', r.winstNaAftrek, 28800);
gelijk('MKB 12,7%', r.mkbVrijstelling, 3657.6);
gelijk('belastbaar', r.belastbaar, 25142);
gelijk('bruto IB schijf 1', r.bruto, B.rond(25142 * 0.3575));
gelijk('AHK vol', r.algemeneHeffingskorting, 3115);
gelijk('AK 28.800', r.arbeidskorting, B.rond(5300 + 0.0195 * (28800 - 25845)));
is('IB = bruto − AHK − AK', Math.abs(r.inkomstenbelasting - (r.bruto - r.algemeneHeffingskorting - r.arbeidskorting)) < 0.02);
gelijk('Zvw 4,85% over belastbaar', r.zvw, B.rond(25142 * 0.0485));

r = ib(30000, { starter: true });
gelijk('startersaftrek erbij', r.startersaftrek, 2123);
is('starter betaalt minder', r.inkomstenbelasting < ib(30000).inkomstenbelasting);

r = ib(30000, { urencriterium: false, starter: true });
gelijk('zonder urencriterium geen ZA', r.zelfstandigenaftrek, 0);
gelijk('zonder urencriterium geen SA', r.startersaftrek, 0);

r = ib(1000);
gelijk('ZA begrensd op winst', r.zelfstandigenaftrek, 1000);
gelijk('geen negatieve belasting', r.inkomstenbelasting, 0);

r = ib(-500);
gelijk('verlies → belastbaar 0', r.belastbaar, 0);
gelijk('verlies → IB 0', r.inkomstenbelasting, 0);

r = ib(0, { extraWinst: 10000 });
gelijk('extra prognosewinst telt mee', r.winst, 10000);

r = ib(120000, { urencriterium: false });
is('3 schijven bij hoge winst', r.schijven.length === 3 && r.schijven[2].inkomen > 0);
gelijk('AK nul bij hoge winst', B.arbeidskorting(140000, B.PARAMS[2026]), 0);
gelijk('Zvw maximum', r.zvw, B.rond(79409 * 0.0485));
gelijk('AHK afgebouwd tot 0', B.algemeneHeffingskorting(90000, B.PARAMS[2026]), 0);

// ---- inkomstenbelasting 2027 (met de hand nagerekend)
const ib27 = (winst, o) => B.berekenInkomstenbelasting(winst, { urencriterium: true, starter: true, extraWinst: 0, ...o }, 2027);
r = ib27(30000);
gelijk('2027: aftrek 900 + 10', [r.zelfstandigenaftrek, r.startersaftrek, r.winstNaAftrek].join(), '900,10,29090');
gelijk('2027: MKB en belastbaar', [r.mkbVrijstelling, r.belastbaar].join(), '3694.43,25396');
gelijk('2027: bruto', r.bruto, 9101.93);
gelijk('2027: kortingen', [r.algemeneHeffingskorting, r.arbeidskorting].join(), '3164,5441.59');
gelijk('2027: IB, Zvw en totaal', [r.inkomstenbelasting, r.zvw, r.totaal].join(), '496.34,1274.88,1771.22');
r = ib27(150000, { urencriterium: false });
gelijk('2027: schijfgrenzen', r.schijven.map((s) => s.tot).join(), '39337,80819,Infinity');
gelijk('2027: Zvw maximum', r.zvw, 4143.66);
gelijk('2027: heffingskortingen op nul', [r.algemeneHeffingskorting, B.arbeidskorting(136741, B.PARAMS[2027])].join(), '0,0');
gelijk('2026 blijft op de eigen tarieven', ib(30000, { starter: true }).totaal, 1129.52);
for (const [jaar, p] of Object.entries(B.PARAMS)) {
  const ak = p.arbeidskorting;
  is(`${jaar}: arbeidskorting sluit per stap aan`, ak.every((s, i) => Math.abs(s.basis + s.perc * (s.tot - s.vanaf) - (ak[i + 1]?.basis ?? 0)) < 1 && (!i || s.vanaf === ak[i - 1].tot)));
  is(`${jaar}: algemene heffingskorting is nul bij de hoogste schijf`, B.algemeneHeffingskorting(p.schijven[1].tot, p) < 5);
}
const pj = (j) => { const x = B.parameters(j); return [x.tariefjaar, x.exact].join(); };
gelijk('tariefjaar: bekend jaar zelf, anders het dichtstbijzijnde', [2025, 2026, 2027, 2030].map(pj).join(' '), '2026,false 2026,true 2027,true 2027,false');

// ---- validatie (server)
const ok = V.schoonOmzet({ datum: '2026-07-01', omschrijving: ' Website ', netto: '1.250,50', tarief: '21' }, 2026);
is('omzet geldig', ok.ok === true, JSON.stringify(ok));
gelijk('komma-bedrag', ok.item?.netto, 1250.5);
gelijk('kwartaal uit datum', ok.item?.kwartaal, 3);
gelijk('omschrijving getrimd', ok.item?.omschrijving, 'Website');
is('btw 12% geweigerd', V.schoonOmzet({ datum: '2026-07-01', omschrijving: 'x', netto: 1, tarief: 12 }, 2026).ok === false);
is('datum ander jaar geweigerd', V.schoonOmzet({ datum: '2025-07-01', omschrijving: 'x', netto: 1, tarief: 21 }, 2026).ok === false);
is('onmogelijke datum geweigerd', V.schoonOmzet({ datum: '2026-02-30', omschrijving: 'x', netto: 1, tarief: 21 }, 2026).ok === false);
is('absurd bedrag geweigerd', V.schoonOmzet({ datum: '2026-07-01', omschrijving: 'x', netto: 1e12, tarief: 21 }, 2026).ok === false);
is('NaN geweigerd', V.schoonOmzet({ datum: '2026-07-01', omschrijving: 'x', netto: 'abc', tarief: 21 }, 2026).ok === false);
is('lege omschrijving geweigerd', V.schoonOmzet({ datum: '2026-07-01', omschrijving: '  ', netto: 1, tarief: 21 }, 2026).ok === false);

const kv = V.schoonKosten({ datum: '2026-06-01', omschrijving: 'Camera', netto: 1000, btw: 210, voorStart: true, kwartaal: 2 }, 2026);
is('voorstart-kost geldig', kv.ok === true, JSON.stringify(kv));
gelijk('voorstart kwartaal expliciet', kv.item?.kwartaal, 2);
const kv2 = V.schoonKosten({ datum: '2025-12-20', omschrijving: 'Domein', netto: 10, btw: 2.1, voorStart: true, kwartaal: 2 }, 2026);
is('voorstart in vorig jaar toegestaan', kv2.ok === true, JSON.stringify(kv2));
is('gewone kost vorig jaar geweigerd', V.schoonKosten({ datum: '2025-12-20', omschrijving: 'x', netto: 10, btw: 2.1, voorStart: false }, 2026).ok === false);
const kn = V.schoonKosten({ datum: '2026-08-15', omschrijving: 'x', netto: 100, btw: 21, voorStart: false, kwartaal: 1 }, 2026);
gelijk('gewone kost: kwartaal volgt datum, niet de client', kn.item?.kwartaal, 3);
is('btw hoger dan 21% geweigerd', V.schoonKosten({ datum: '2026-08-15', omschrijving: 'x', netto: 100, btw: 30, voorStart: false }, 2026).ok === false);
is('negatieve btw geweigerd', V.schoonKosten({ datum: '2026-08-15', omschrijving: 'x', netto: 100, btw: -1, voorStart: false }, 2026).ok === false);

const vl = V.schoonKosten({ datum: '2026-08-26', omschrijving: 'Claude', netto: 18.5, btw: 0, voorStart: false, verlegd: true }, 2026);
is('verlegde kost geldig', vl.ok === true, JSON.stringify(vl));
gelijk('verlegd kenmerk opgeslagen', vl.item?.verlegd, true);
gelijk('verlegd zonder regio → eu (oude client)', vl.item?.verlegdRegio, 'eu');
const vn = V.schoonKosten({ datum: '2026-08-26', omschrijving: 'Claude', netto: 18.5, btw: 0, verlegd: true, verlegdRegio: 'non_eu' }, 2026);
gelijk('regio non_eu opgeslagen', vn.item?.verlegdRegio, 'non_eu');
is('ongeldige regio geweigerd', V.schoonKosten({ datum: '2026-08-26', omschrijving: 'Claude', netto: 18.5, btw: 0, verlegd: true, verlegdRegio: 'mars' }, 2026).ok === false);
is('regulier record krijgt geen regio', !('verlegdRegio' in V.schoonKosten({ datum: '2026-08-26', omschrijving: 'Stripe', netto: 40, btw: 0, verlegdRegio: 'non_eu' }, 2026).item));
is('verlegd met betaalde btw geweigerd', V.schoonKosten({ datum: '2026-08-26', omschrijving: 'Claude', netto: 100, btw: 21, verlegd: true }, 2026).ok === false);
is('bestaand 0%-record zonder kenmerk blijft regulier', !('verlegd' in V.schoonKosten({ datum: '2026-08-26', omschrijving: 'Stripe', netto: 40, btw: 0 }, 2026).item));
{
  const boek = V.leegBoek(2026);
  boek.kosten.push({ id: 'oud', datum: '2026-09-21', omschrijving: 'Claude', netto: 18.5, btw: 0, voorStart: false, kwartaal: 3 });
  const res = V.pasToe(boek, 'kosten.opslaan', { item: { id: 'oud', datum: '2026-09-21', omschrijving: 'Claude', netto: 18.5, btw: 0, voorStart: false, verlegd: true } });
  is('bestaande kost omzetten naar verlegd', res.ok && res.boek.kosten.length === 1 && res.boek.kosten[0].verlegd === true && res.boek.kosten[0].kwartaal === 3, JSON.stringify(res));
}

// ---- bijlage (factuur_url) bij kosten
{
  const URL1 = '/api/bon?id=0b6f1c2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b';
  const basisKost = { datum: '2026-09-21', omschrijving: 'Claude', netto: 18.5, btw: 0, voorStart: false };
  is('record zonder bijlage krijgt geen factuur_url', !('factuur_url' in V.schoonKosten(basisKost, 2026).item));
  gelijk('geldige bijlage-url bewaard', V.schoonKosten({ ...basisKost, factuur_url: URL1 }, 2026).item?.factuur_url, URL1);
  is('externe url als bijlage geweigerd', V.schoonKosten({ ...basisKost, factuur_url: 'https://evil.example/x.pdf' }, 2026).ok === false);
  is('javascript-url als bijlage geweigerd', V.schoonKosten({ ...basisKost, factuur_url: 'javascript:alert(1)' }, 2026).ok === false);
  is('pad-traversal als bijlage geweigerd', V.schoonKosten({ ...basisKost, factuur_url: '/api/bon?id=../../boek-2026' }, 2026).ok === false);

  const boek = V.leegBoek(2026);
  boek.kosten.push({ id: 'k1', ...basisKost, kwartaal: 3, factuur_url: URL1 });
  let res = V.pasToe(boek, 'kosten.opslaan', { item: { id: 'k1', ...basisKost, omschrijving: 'Claude (bewerkt)' } });
  gelijk('bewerken zonder factuur_url behoudt bijlage', res.boek.kosten[0].factuur_url, URL1);
  res = V.pasToe(boek, 'kosten.opslaan', { item: { id: 'k1', ...basisKost, factuur_url: '' } });
  is('factuur_url "" verwijdert bijlage', res.ok && !('factuur_url' in res.boek.kosten[0]));
  res = V.pasToe(boek, 'kosten.opslaan', { item: { ...basisKost, factuur_url: '' } });
  is('nieuwe kost met lege bijlage heeft geen veld', res.ok && !('factuur_url' in res.boek.kosten[1]));
  gelijk('bonIdUitUrl geldig', V.bonIdUitUrl(URL1), '0b6f1c2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b');
  gelijk('bonIdUitUrl ongeldig', V.bonIdUitUrl('/api/bon?id=x'), null);
}

const ag = V.schoonAangifte({ ingediend: false, voldaan: true, btwOmzet: '12,50', voorbelasting: 3 });
is('aangifte geldig', ag.ok === true, JSON.stringify(ag));
gelijk('voldaan impliceert ingediend', ag.aangifte?.ingediend, true);
gelijk('btwOmzet komma', ag.aangifte?.btwOmzet, 12.5);
gelijk('leeg bedrag blijft null', ag.aangifte?.omzetNetto, null);
is('aangifte ongeldig bedrag', V.schoonAangifte({ btwOmzet: 'x' }).ok === false);

const inst = V.schoonInstellingen({ startdatum: '2026-06-15', urencriterium: 1, starter: 'ja', extraWinst: '500' }, 2026);
is('instellingen geldig', inst.ok === true, JSON.stringify(inst));
gelijk('extraWinst', inst.instellingen?.extraWinst, 500);
is('startdatum ongeldig', V.schoonInstellingen({ startdatum: 'morgen' }, 2026).ok === false);

// ---- bedrijf (MVDBmedia / Kampr)
{
  const o = V.schoonOmzet({ datum: '2026-07-01', omschrijving: 'x', netto: 100, tarief: 21 }, 2026);
  gelijk('omzet zonder bedrijf: nog leeg in schoon (default in pasToe)', o.item?.bedrijf, undefined);
  is('ongeldig bedrijf omzet geweigerd', V.schoonOmzet({ datum: '2026-07-01', omschrijving: 'x', netto: 100, tarief: 21, bedrijf: 'Foo' }, 2026).ok === false);
  is('ongeldig bedrijf kosten geweigerd', V.schoonKosten({ datum: '2026-07-01', omschrijving: 'x', netto: 100, btw: 21, bedrijf: 'kampr' }, 2026).ok === false);
  const boek = V.leegBoek(2026);
  let res = V.pasToe(boek, 'omzet.opslaan', { item: { datum: '2026-07-01', omschrijving: 'a', netto: 100, tarief: 21 } });
  gelijk('nieuwe omzet default MVDBmedia', res.boek.omzet[0].bedrijf, 'MVDBmedia');
  res = V.pasToe(boek, 'kosten.opslaan', { item: { datum: '2026-07-02', omschrijving: 'k', netto: 50, btw: 10.5, bedrijf: 'Kampr' } });
  gelijk('kosten Kampr opgeslagen', res.boek.kosten[0].bedrijf, 'Kampr');
  const kid = res.boek.kosten[0].id;
  res = V.pasToe(boek, 'kosten.opslaan', { item: { id: kid, datum: '2026-07-02', omschrijving: 'k2', netto: 50, btw: 10.5 } });
  gelijk('bewerken zonder bedrijf behoudt Kampr', res.boek.kosten[0].bedrijf, 'Kampr');
  res = V.pasToe(boek, 'omzet.importeer', { items: [{ bron: 'factuur:1', datum: '2026-07-03', omschrijving: 'f', netto: 10, tarief: 21 }] });
  gelijk('import default MVDBmedia', res.boek.omzet[1].bedrijf, 'MVDBmedia');
  const oud = V.normaliseerBedrijven([{ id: 'x' }, { id: 'y', bedrijf: 'Kampr' }, { id: 'z', bedrijf: 'rommel' }]);
  gelijk('oud record → MVDBmedia', oud[0].bedrijf, 'MVDBmedia');
  gelijk('Kampr blijft Kampr', oud[1].bedrijf, 'Kampr');
  gelijk('onbekende waarde → MVDBmedia', oud[2].bedrijf, 'MVDBmedia');

  const d = {
    omzet: [
      { id: 1, datum: '2026-07-01', netto: 1000, tarief: 21, kwartaal: 3 },
      { id: 2, datum: '2026-07-02', netto: 500, tarief: 21, kwartaal: 3, bedrijf: 'Kampr' },
    ],
    kosten: [
      { id: 3, datum: '2026-07-03', netto: 100, btw: 21, kwartaal: 3, bedrijf: 'Kampr' },
      { id: 4, datum: '2026-07-04', netto: 40, btw: 8.4, kwartaal: 3 },
    ],
    aangiften: { 3: { ingediend: true, voldaan: false, btwOmzet: 999, voorbelasting: 1 } },
  };
  const tot = B.berekenJaar(d), mv = B.berekenJaar(B.filterBoek(d, 'MVDBmedia')), kp = B.berekenJaar(B.filterBoek(d, 'Kampr'));
  gelijk('filter alles = zelfde object', B.filterBoek(d, 'alles'), d);
  gelijk('MVDBmedia omzet', mv.omzetNetto, 1000);
  gelijk('Kampr omzet', kp.omzetNetto, 500);
  gelijk('Kampr kosten', kp.kostenNetto, 100);
  gelijk('Kampr winst', kp.winst, 400);
  gelijk('MVDBmedia btw-saldo (ongefilterde aangifte telt niet mee)', mv.btwSaldo, 210 - 8.4);
  gelijk('Kampr btw-saldo', kp.btwSaldo, 105 - 21);
  gelijk('deelwinsten tellen op tot totaal (zonder aangifte)', B.berekenJaar(B.filterBoek({ ...d, aangiften: {} }, 'alles')).winst, mv.winst + kp.winst);
}

// ---- zoeken, bijlage en type-filters (boek-tools)
const URLB = '/api/bon?id=0b6f1c2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b';
const tb = {
  omzet: [
    { id: 'o1', datum: '2026-07-04', omschrijving: 'Website Vellinga', klant: 'Vellinga BV', netto: 1250.5, tarief: 21, kwartaal: 3, bedrijf: 'MVDBmedia', bron: 'factuur:2026-001' },
    { id: 'o2', datum: '2026-08-10', omschrijving: 'Drone-opnames', klant: 'Kampr', netto: 300, tarief: 0, kwartaal: 3, bedrijf: 'Kampr' },
    { id: 'o3', datum: '2026-02-01', omschrijving: 'Factuur 7 (btw verlegd)', klant: 'DE GmbH', netto: 800, tarief: 0, kwartaal: 1, bedrijf: 'MVDBmedia', factuur_url: URLB, bron: 'factuur:2026-007' },
  ],
  kosten: [
    { id: 'k1', datum: '2026-07-12', omschrijving: 'Adobe', netto: 50, btw: 0, verlegd: true, verlegdRegio: 'non_eu', kwartaal: 3, bedrijf: 'MVDBmedia' },
    { id: 'k2', datum: '2026-07-20', omschrijving: 'Laptop', netto: 1000, btw: 210, kwartaal: 3, bedrijf: 'MVDBmedia', factuur_url: URLB },
    { id: 'k3', datum: '2026-09-02', omschrijving: 'Verzekering', netto: 80, btw: 0, kwartaal: 3, bedrijf: 'Kampr' },
    { id: 'k4', datum: '2026-04-02', omschrijving: '=SOM(A1)', netto: 10, btw: 2.1, kwartaal: 2, bedrijf: 'Kampr' },
  ],
  aangiften: {},
};
const ids = (tabel, f) => T.filterRijen(tabel, tb[tabel], f).map((r) => r.id).join(',');
gelijk('zoek tekst (klant)', ids('omzet', { zoek: 'vellinga' }), 'o1');
gelijk('zoek bedrag NL-notatie', ids('omzet', { zoek: '1.250,50' }), 'o1');
gelijk('zoek bedrag met komma', ids('omzet', { zoek: '1250,5' }), 'o1');
gelijk('zoek btw-bedrag omzet (262,61)', ids('omzet', { zoek: '262,61' }), 'o1');
gelijk('zoek datum dd-mm-jjjj', ids('omzet', { zoek: '10-08-2026' }), 'o2');
gelijk('zoek maandnaam', ids('omzet', { zoek: 'augustus' }), 'o2');
gelijk('zoek meerdere termen (EN)', ids('kosten', { zoek: 'laptop 210' }), 'k2');
gelijk('zoek zonder treffers', ids('kosten', { zoek: 'bestaatniet' }), '');
gelijk('kosten: type btw', ids('kosten', { type: 'btw' }), 'k2,k4');
gelijk('kosten: type verlegd', ids('kosten', { type: 'verlegd' }), 'k1');
gelijk('kosten: type 0%', ids('kosten', { type: 'nul' }), 'k3');
gelijk('kosten: type bon', ids('kosten', { type: 'bon' }), 'k2');
gelijk('omzet: type btw', ids('omzet', { type: 'btw' }), 'o1');
gelijk('omzet: type 0%', ids('omzet', { type: 'nul' }), 'o2,o3');
gelijk('omzet: type verlegd', ids('omzet', { type: 'verlegd' }), 'o3');
gelijk('omzet: type factuur', ids('omzet', { type: 'factuur' }), 'o1,o3');
gelijk('omzet: type handmatig', ids('omzet', { type: 'handmatig' }), 'o2');
gelijk('omzet zonder bijlage (factuurbron telt als bijlage)', ids('omzet', { zonderBijlage: true }), 'o2');
gelijk('kosten zonder bijlage', ids('kosten', { zonderBijlage: true }), 'k1,k3,k4');
gelijk('filter combi: bedrijf + kwartaal + zonder bijlage', ids('kosten', { bedrijf: 'Kampr', kwartaal: 3, zonderBijlage: true }), 'k3');
gelijk('filter combi: bedrijf + type + zoek', ids('kosten', { bedrijf: 'MVDBmedia', type: 'btw', zoek: 'lap' }), 'k2');

// ---- btw-reservering
{
  const reservering = (boek, bedrijf = 'alles') => T.btwReservering(B.berekenJaar(B.filterBoek(boek, bedrijf)), boek.aangiften, 2026);
  let r = reservering(tb);
  const q3 = B.berekenKwartaal(tb, 3).saldo;
  gelijk('reservering Q3 saldo', r.kwartalen[2].saldo, q3);
  is('Q4 zonder cijfers is niet openstaand', r.kwartalen[3].heeftData === false && r.kwartalen[3].openstaand === false);
  gelijk('te betalen = som positieve open saldi', r.teBetalen, r.kwartalen.filter((k) => k.openstaand && k.saldo > 0).reduce((s, k) => s + k.saldo, 0));
  gelijk('volgende deadline = eerste openstaande te betalen kwartaal', r.volgendeDeadline, r.kwartalen.find((k) => k.openstaand && k.saldo > 0)?.deadline ?? null);
  const betaald = { ...tb, aangiften: { 1: { ingediend: true, voldaan: true }, 2: { ingediend: true, voldaan: true }, 3: { ingediend: true, voldaan: true } } };
  r = reservering(betaald);
  gelijk('alles voldaan: niets te reserveren', r.netto, 0);
  gelijk('voldaan kwartaal status', r.kwartalen[2].status, 'voldaan');
  const rk = reservering(tb, 'Kampr');
  gelijk('deelfilter Kampr: Q3 saldo alleen Kampr (btw 0 − 0)', rk.kwartalen[2].saldo, B.berekenKwartaal(B.filterBoek(tb, 'Kampr'), 3).saldo);
  const gedeeld = { ...tb, aangiften: { 3: { ingediend: true, voldaan: true } } };
  gelijk('deelfilter gebruikt aangiftestatus van beide samen', reservering(gedeeld, 'Kampr').kwartalen[2].openstaand, false);
}

// ---- kwartaal- en maandvergelijking
{
  const ow = T.omzetWinstPerBedrijf(tb);
  gelijk('winstoverzicht: 3 rijen Totaal/MVDBmedia/Kampr', ow.rijen.map((r) => r.label).join(','), 'Totaal,MVDBmedia,Kampr');
  gelijk('winstoverzicht: winst = omzet - kosten', ow.rijen.every((r) => Math.round((r.omzet - r.kosten) * 100) === Math.round(r.winst * 100)), true);
  const kp = T.kwartaalPerBedrijf(tb, 2026, 0);
  gelijk('kwartaalsplitsing: 4 kwartalen x 3 rijen', kp.groepen.length + 'x' + kp.groepen[0].rijen.length, '4x3');
  gelijk('kwartaalsplitsing: totalen = vergelijking totaal', kp.totalen[2].omzet, T.periodeVergelijking(tb, 2026, 'kwartaal', 0).totaal.omzet);
  const kq3 = T.kwartaalPerBedrijf(tb, 2026, 3);
  gelijk('kwartaalfilter Q3: alleen dat kwartaal', kq3.groepen.length + ':' + kq3.groepen[0].label, '1:Q3');
  gelijk('kwartaalfilter Q3: MVDBmedia, Kampr, Totaal', kq3.groepen[0].rijen.map((r) => r.naam).join(','), 'MVDBmedia,Kampr,Totaal');
  gelijk('kwartaalfilter Q3: geen jaartotaal', kq3.totalen.length + ':' + kq3.gefilterd, '0:true');
  gelijk('geen kwartaalfilter: 4 kwartalen + jaartotaal', kp.groepen.length + ':' + kp.totalen.length + ':' + kp.gefilterd, '4:3:false');
  const c = (n) => Math.round(n * 100);
  for (const g of kp.groepen) for (const r of g.rijen) {
    gelijk('incl. btw ' + g.label + ' ' + r.naam + ': omzet incl = excl + btw', c(r.omzetIncl), c(r.omzet) + c(r.omzetBtw));
    gelijk('incl. btw ' + g.label + ' ' + r.naam + ': kosten incl = excl + btw', c(r.kostenIncl), c(r.kosten) + c(r.kostenBtw));
    gelijk('incl. btw ' + g.label + ' ' + r.naam + ': btw-saldo = omzetbtw - voorbelasting', c(r.btwSaldo), c(r.omzetBtw) - c(r.kostenBtw));
  }
  for (const g of kp.groepen) {
    const [m, k, t] = g.rijen;
    for (const f of ['omzetBtw', 'kostenBtw', 'omzetIncl', 'kostenIncl', 'btwSaldo']) gelijk('MVDBmedia + Kampr = totaal (' + g.label + ' ' + f + ')', c(m[f]) + c(k[f]), c(t[f]));
  }
  // btw-saldo per kwartaal komt overeen met de btw-berekening (Q3 zonder aangifte)
  gelijk('btw-saldo Q3 totaal = berekenKwartaal(...).saldo', kp.groepen[2].rijen[2].btwSaldo, B.berekenKwartaal(tb, 3).berekend.saldo);
  gelijk('totaal incl. btw = som kwartalen', c(kp.totalen[2].omzetIncl), kp.groepen.reduce((a, g) => a + c(g.rijen[2].omzetIncl), 0));
  const vmB = T.periodeVergelijking(tb, 2026, 'maand', 0);
  gelijk('maand: omzet incl = excl + btw (totaal)', c(vmB.totaal.omzetIncl), c(vmB.totaal.omzet) + c(vmB.totaal.omzetBtw));
  gelijk('maand: btw-saldo totaal = kwartaal btw-saldo totaal', c(vmB.totaal.btwSaldo), c(T.periodeVergelijking(tb, 2026, 'kwartaal', 0).totaal.btwSaldo));
  const vk = T.periodeVergelijking(tb, 2026, 'kwartaal', 0);
  gelijk('kwartaalvergelijking: 4 rijen', vk.rijen.length, 4);
  gelijk('kwartaal Q3 omzet', vk.rijen[2].omzet, 1550.5);
  gelijk('kwartaal Q3 kosten', vk.rijen[2].kosten, 1130);
  gelijk('kwartaal totaal omzet', vk.totaal.omzet, 2350.5);
  gelijk('kwartaal totaal verschil', vk.totaal.verschil, 2350.5 - 1140);
  gelijk('marge Q3', Math.round(vk.rijen[2].marge * 1000) / 1000, Math.round(((1550.5 - 1130) / 1550.5) * 1000) / 1000);
  is('marge zonder omzet is null', vk.rijen[3].marge === null);
  const vm = T.periodeVergelijking(tb, 2026, 'maand', 0);
  gelijk('maandvergelijking: 12 rijen', vm.rijen.length, 12);
  gelijk('juli omzet', vm.rijen[6].omzet, 1250.5);
  gelijk('juli kosten', vm.rijen[6].kosten, 1050);
  gelijk('som maanden = totaal', vm.totaal.omzet, vk.totaal.omzet);
  gelijk('maandfilter Q3: 3 rijen', T.periodeVergelijking(tb, 2026, 'maand', 3).rijen.length, 3);
  gelijk('kwartaalfilter markeert actieve rij', T.periodeVergelijking(tb, 2026, 'kwartaal', 2).rijen.find((r) => r.actief)?.label, 'Q2');
  const vKampr = T.periodeVergelijking(B.filterBoek(tb, 'Kampr'), 2026, 'kwartaal', 0);
  gelijk('vergelijking deelfilter Kampr omzet', vKampr.totaal.omzet, 300);
  const voorStart = { omzet: [], kosten: [{ datum: '2026-05-20', netto: 100, btw: 21, voorStart: true, kwartaal: 2 }, { datum: '2025-12-01', netto: 50, btw: 10.5, voorStart: true, kwartaal: 2 }], aangiften: {} };
  gelijk('voorstart-kosten landen in eerste maand van hun kwartaal', T.periodeVergelijking(voorStart, 2026, 'maand', 0).rijen[3].kosten, 150);
}

// ---- export: CSV
{
  const csv = T.bouwCsv(tb, { bedrijf: 'alles', kwartaal: 0 });
  const regels = csv.split('\r\n');
  gelijk('csv: kop + 3 omzet + 4 kosten + afsluitende regeleinde', regels.length, 1 + 3 + 4 + 1);
  is('csv: puntkomma als scheidingsteken', regels[0].startsWith('Soort;Datum;Kwartaal;Bedrijf;Omschrijving'));
  is('csv: Nederlandse decimale komma', csv.includes(';1250,50;21%;262,61;'), csv);
  is('csv: datum dd-mm-jjjj', csv.includes('04-07-2026'));
  is('csv: verlegd buiten EU met verlegde btw', csv.includes('Ja, buiten EU (4a);10,50;'));
  is('csv: formule-injectie geneutraliseerd', csv.includes(";'=SOM(A1);") && !csv.includes(';=SOM(A1);'));
  const q2 = T.bouwCsv(tb, { bedrijf: 'alles', kwartaal: 2 });
  gelijk('csv per kwartaal', q2.split('\r\n').length, 1 + 1 + 1);
  const kampr = T.bouwCsv(tb, { bedrijf: 'Kampr', kwartaal: 3 });
  is('csv met bedrijfsfilter bevat geen MVDBmedia-regels', !kampr.includes('MVDBmedia') && kampr.includes('Kampr'));
  gelijk('csvCel quote bij puntkomma', T.csvCel('a;b'), '"a;b"');
  gelijk('csvCel quote bij aanhalingsteken', T.csvCel('een "test"'), '"een ""test"""');
  gelijk('csvTekst negatief getal als tekst wordt geneutraliseerd', T.csvTekst('-1+1'), "'-1+1");
  gelijk('bestandsnaam kwartaal + bedrijf', T.exportBestandsnaam(2026, { bedrijf: 'Kampr', kwartaal: 3 }, 'csv'), 'boekhouding-2026-Q3-Kampr.csv');
  gelijk('bestandsnaam heel jaar', T.exportBestandsnaam(2026, { bedrijf: 'alles', kwartaal: 0 }, 'csv'), 'boekhouding-2026-jaar-alles.csv');
}

// ---- omzet-bijlage (factuur_url) en checklist (server)
{
  const o = { datum: '2026-07-01', omschrijving: 'a', netto: 100, tarief: 21 };
  gelijk('omzet met bijlage bewaard', V.schoonOmzet({ ...o, factuur_url: URLB }, 2026).item?.factuur_url, URLB);
  is('omzet met externe bijlage geweigerd', V.schoonOmzet({ ...o, factuur_url: 'https://evil.example/x.pdf' }, 2026).ok === false);
  is('omzet zonder bijlage heeft geen veld', !('factuur_url' in V.schoonOmzet(o, 2026).item));
  const boek = V.leegBoek(2026);
  let res = V.pasToe(boek, 'omzet.opslaan', { item: { ...o, factuur_url: URLB } });
  const oid = res.boek.omzet[0].id;
  res = V.pasToe(boek, 'omzet.opslaan', { item: { id: oid, ...o, omschrijving: 'b' } });
  gelijk('omzet bewerken zonder factuur_url behoudt bijlage', res.boek.omzet[0].factuur_url, URLB);
  res = V.pasToe(boek, 'omzet.opslaan', { item: { id: oid, ...o, factuur_url: '' } });
  is('omzet factuur_url "" verwijdert bijlage', res.ok && !('factuur_url' in res.boek.omzet[0]));

  const c = V.leegBoek(2026);
  gelijk('leeg boek heeft lege checklist', JSON.stringify(c.checklist), '{}');
  res = V.pasToe(c, 'checklist.zet', { kwartaal: 2, sleutel: 'bonnen', waarde: true });
  gelijk('checklist zetten', res.boek.checklist[2].bonnen, true);
  res = V.pasToe(c, 'checklist.zet', { kwartaal: 2, sleutel: 'geexporteerd', waarde: true });
  gelijk('checklist meerdere punten per kwartaal', Object.keys(res.boek.checklist[2]).join(','), 'bonnen,geexporteerd');
  res = V.pasToe(c, 'checklist.zet', { kwartaal: 2, sleutel: 'bonnen', waarde: false });
  gelijk('checklist uitvinken laat rest staan', Object.keys(res.boek.checklist[2]).join(','), 'geexporteerd');
  res = V.pasToe(c, 'checklist.zet', { kwartaal: 2, sleutel: 'geexporteerd', waarde: false });
  gelijk('lege kwartaalrij wordt opgeruimd', JSON.stringify(res.boek.checklist), '{}');
  is('checklist: ongeldig kwartaal', V.pasToe(c, 'checklist.zet', { kwartaal: 5, sleutel: 'bonnen', waarde: true }).ok === false);
  is('checklist: onbekende sleutel', V.pasToe(c, 'checklist.zet', { kwartaal: 1, sleutel: '__proto__', waarde: true }).ok === false);
  is('checklist: waarde moet boolean zijn', V.pasToe(c, 'checklist.zet', { kwartaal: 1, sleutel: 'bonnen', waarde: 'true' }).ok === false);
  gelijk('normaliseerChecklist negeert rommel', JSON.stringify(V.normaliseerChecklist({ 1: { bonnen: true, x: true, bijlagen: 'ja' }, 9: { bonnen: true }, 2: 'x' })), '{"1":{"bonnen":true}}');
  gelijk('normaliseerChecklist op niet-object', JSON.stringify(V.normaliseerChecklist('x')), '{}');
}

console.log(fouten ? `\n${fouten} test(s) mislukt` : '✓ belasting- en validatietests: geen fouten');
process.exit(fouten ? 1 : 0);
