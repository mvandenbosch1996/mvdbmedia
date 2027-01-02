// Tests voor dagopvang, vaste lasten, to-do, agenda en de ICS-feed: echte API-handlers, KV in het geheugen.
//   node scripts/test-admin.mjs
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
// De functions zijn ES-modules in een CommonJS-package; Node detecteert dat zelf.
const { signSession } = await imp('functions/_lib/auth.js');
const api = {};
for (const n of ['dagopvang', 'vastelasten', 'todo', 'agenda', 'agenda.ics']) api[n] = await imp(`functions/api/${n}.js`);
const D = await imp('functions/_lib/dagopvang.js');
const L = await imp('functions/_lib/lijsten.js');
const ICS = await imp('functions/_lib/ics.js');

let fouten = 0;
const is = (naam, ok, extra = '') => { if (!ok) { fouten++; console.log(`  ✗ ${naam} ${extra}`); } };
const gelijk = (naam, a, b) => is(naam, JSON.stringify(a) === JSON.stringify(b), `(was ${JSON.stringify(a)}, verwacht ${JSON.stringify(b)})`);

const kv = new Map();
const env = {
  SESSION_SECRET: 'test-geheim',
  FACTUREN: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); } },
};
const cookie = `__session=${await signSession({ exp: Date.now() + 60_000 }, env.SESSION_SECRET)}`;
const roep = async (naam, { url = `/api/${naam}`, body, ingelogd = true, headers = {} } = {}) => {
  const request = new Request('https://test.local' + url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(ingelogd ? { Cookie: cookie } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const res = await api[naam][body === undefined ? 'onRequestGet' : 'onRequestPost']({ request, env });
  const tekst = await res.text();
  let data = tekst;
  try { data = JSON.parse(tekst); } catch {}
  return { status: res.status, data, res };
};

// ---------- toegang en invoer ----------
for (const n of ['dagopvang', 'vastelasten', 'todo', 'agenda']) {
  gelijk(`${n}: GET zonder sessie`, (await roep(n, { ingelogd: false })).status, 401);
  gelijk(`${n}: POST zonder sessie`, (await roep(n, { ingelogd: false, body: {} })).status, 401);
  gelijk(`${n}: cross-site POST`, (await roep(n, { body: {}, headers: { Origin: 'https://kwaad.example' } })).status, 403);
  gelijk(`${n}: kapotte JSON`, (await roep(n, { body: '{' })).status, 400);
  gelijk(`${n}: te groot`, (await roep(n, { body: 'x'.repeat(30_000) })).status, 413);
  gelijk(`${n}: onbekende actie`, (await roep(n, { body: { actie: 'nee' } })).status, 400);
}
kv.set('todo', '{kapot');
gelijk('beschadigde opslag geeft 500', (await roep('todo', { body: { actie: 'toevoegen', tekst: 'a' } })).status, 500);
gelijk('beschadigde opslag wordt niet overschreven', kv.get('todo'), '{kapot');
kv.delete('todo');

// ---------- dagopvang ----------
const nu = new Date('2026-12-25T12:00:00Z'); // vrijdag
const d = D.leegDagopvang(nu);
const doe = (actie, body, doel = d, wanneer = nu) => D.pasDagopvangToe(doel, actie, body, wanneer);
const post = (id, doel = d, wanneer = nu) => D.betaalposten(doel, wanneer).find((p) => p.id === id);
gelijk('standaard di t/m vr', d.instellingen.weekdagen, [2, 3, 4, 5]);
gelijk('standaardtarieven', D.tariefVoor(d, '2026-12'), { vast: 11, flex: 12.5 });
d.instellingen.startdatum = '2026-11-01';
const vorm = { opvang: 'Sophie', weekdagen: [2, 3, 4, 5], startdatum: '2026-11-01', tariefVast: '11,00', tariefFlex: '12,50', vanaf: '2026-11', brengtijd: '08:00', haaltijd: '17:30', ziekBetaald: true };
const inst = (o) => doe('instellingen.opslaan', { instellingen: { ...vorm, ...o } });
is('instellingen opslaan', inst({}).ok);
for (const [naam, o] of [['negatief tarief', { tariefVast: -1 }], ['ongeldige weekdag', { weekdagen: [8] }], ['haaltijd vóór brengtijd', { haaltijd: '07:00' }]]) {
  is(`${naam} geweigerd`, !inst(o).ok);
}

// periodes laten vaste dagen vervallen
gelijk('kerst telt zonder periode als vaste dag', D.dagStatus(d, '2026-12-25').soort, 'vast');
is('periode opslaan', doe('periode.opslaan', { periode: { naam: 'Kerstvakantie', van: '2026-12-21', tot: '2027-01-03' } }).ok);
is('omgekeerde periode geweigerd', !doe('periode.opslaan', { periode: { naam: 'x', van: '2027-02-02', tot: '2027-02-01' } }).ok);
const kerst = D.dagStatus(d, '2026-12-25');
gelijk('vaste dag vervalt in vakantie', [kerst.soort, kerst.periode, kerst.telt], ['vervallen', 'Kerstvakantie', null]);
gelijk('vast boeken in vakantie geweigerd', doe('dag.zet', { datum: '2026-12-22', status: 'vast' }).status, 400);
is('flexibel boeken in vakantie mag', doe('dag.zet', { datum: '2026-12-22', status: 'flex' }).ok);
gelijk('flexdag telt tegen flextarief', D.dagStatus(d, '2026-12-22').telt, 'flex');
doe('dag.zet', { datum: '2026-12-22', status: 'vervallen' });
is('terug naar standaard ruimt uitzondering op', !('2026-12-22' in d.uitzonderingen));

// meerdere dagen in één keer
is('selectie flexibel boeken', doe('dagen.zet', { datums: ['2026-12-21', '2026-12-22'], status: 'flex' }).ok);
gelijk('twee flexdagen', ['2026-12-21', '2026-12-22'].map((x) => D.dagStatus(d, x).telt), ['flex', 'flex']);
doe('dagen.zet', { datums: ['2026-12-21', '2026-12-22'], status: 'standaard' });
is('standaard herstelt', !Object.keys(d.uitzonderingen).length);
gelijk('vast slaat vakantiedagen over', (doe('dagen.zet', { datums: ['2026-12-18', '2026-12-22'], status: 'vast' }), D.dagStatus(d, '2026-12-22').soort), 'vervallen');
gelijk('alleen vakantiedagen als vast geweigerd', doe('dagen.zet', { datums: ['2026-12-22'], status: 'vast' }).status, 400);
gelijk('te grote selectie geweigerd', doe('dagen.zet', { datums: Array(63).fill('2026-12-01'), status: 'flex' }).status, 400);

// posten: vast per kwartaal vooruit, flex per maand achteraf
gelijk('Q4 vaste dagen: nov + dec zonder kerstvakantie', [post('V:2026-Q4').dagen, post('V:2026-Q4').bedrag], [28, 308]);
gelijk('Q4 te laat na betaaltermijn', post('V:2026-Q4').status, 'te_laat');
gelijk('Q1 vooruit open, vóór 1 januari', [post('V:2027-Q1').status, post('V:2027-Q1').later, post('V:2027-Q1').vervaldatum], ['open', false, '2027-01-01']);
gelijk('Q1 is op 1 januari te laat', post('V:2027-Q1', d, new Date('2027-01-01T12:00:00Z')).status, 'te_laat');
gelijk('latere kwartalen zichtbaar maar niet openstaand', [post('V:2027-Q2').later, post('V:2027-Q3').later, post('V:2027-Q4')], [true, true, undefined]);
gelijk('vervallen vakantiedagen geteld', D.kwartaalTelling(d, '2026-Q4').vervallen, 7);
doe('dag.zet', { datum: '2026-11-02', status: 'flex' });
doe('dag.zet', { datum: '2026-12-07', status: 'flex' });
gelijk('flex november achteraf', [post('F:2026-11').bedrag, post('F:2026-11').vervaldatum], [12.5, '2026-12-07']);
gelijk('lopende maand: zichtbaar, nog niet te betalen', [post('F:2026-12').later, post('F:2026-12').status], [true, 'open']);
gelijk('lopende maand niet af te rekenen', doe('betaling.zet', { post: 'F:2026-12', betaald: true }).status, 400);

// ziek/afwezig
is('ziek melden', doe('dag.ziek', { datum: '2026-11-03', ziek: true }).ok);
gelijk('ziek telt standaard wel mee', post('V:2026-Q4').bedrag, 308);
is('ziek: geen opvangdag', !D.isOpvangdag(d, '2026-11-03'));
inst({ ziekBetaald: false });
gelijk('ziek niet in rekening als dat zo is ingesteld', post('V:2026-Q4').bedrag, 297);
doe('dag.ziek', { datum: '2026-11-03', ziek: false });
is('herstel ruimt op', !('2026-11-03' in d.uitzonderingen));
inst({});
is('ziek op flexdag mag', doe('dag.ziek', { datum: '2026-11-02', ziek: true }).ok);
gelijk('ziek op onbezette dag geweigerd', doe('dag.ziek', { datum: '2026-11-09', ziek: true }).status, 400);
doe('dag.ziek', { datum: '2026-11-02', ziek: false });

// betalen
is('betaling vastleggen', doe('betaling.zet', { post: 'V:2026-Q4', betaald: true, datum: '2026-12-20', methode: 'Tikkie', notitie: 'kwartaal' }).ok);
gelijk('dubbel betalen geweigerd', doe('betaling.zet', { post: 'V:2026-Q4', betaald: true }).status, 400);
gelijk('onbekende post geweigerd', doe('betaling.zet', { post: 'V:2030-Q1', betaald: true }).status, 404);
gelijk('toekomstige betaaldatum geweigerd', doe('betaling.zet', { post: 'F:2026-11', betaald: true, datum: '2027-01-01' }).status, 400);
gelijk('onbekende methode geweigerd', doe('betaling.zet', { post: 'F:2026-11', betaald: true, methode: 'Bitcoin' }).status, 400);
gelijk('datum, methode en notitie bewaard', post('V:2026-Q4').betaling, { datum: '2026-12-20', bedrag: 308, dagen: 28, methode: 'Tikkie', notitie: 'kwartaal' });
inst({ tariefVast: 15, vanaf: '2026-11' });
gelijk('betaald bedrag blijft na tariefwijziging', [post('V:2026-Q4').bedrag, post('V:2026-Q4').planning], [308, 420]);
const o = D.openstaand(D.betaalposten(d, nu));
gelijk('totaal openstaand en eerstvolgende', [o.eerstvolgende.id, o.bedrag], ['F:2026-11', (post('F:2026-11').bedrag * 100 + post('V:2027-Q1').bedrag * 100) / 100]);
is('terugzetten op open', doe('betaling.zet', { post: 'V:2026-Q4', betaald: false }).ok && post('V:2026-Q4').status === 'te_laat');

// tarief per ingangsmaand; eerste wijziging laat de maanden ervoor met rust
const t = D.leegDagopvang(nu);
t.instellingen.startdatum = '2026-11-01';
doe('instellingen.opslaan', { instellingen: { ...vorm, tariefVast: 13, vanaf: '2027-01' } }, t);
gelijk('tarief per ingangsmaand', [D.tariefVoor(t, '2026-12').vast, D.tariefVoor(t, '2027-02').vast], [11, 13]);

// oude opslagvorm
const oud = D.normaliseer({
  instellingen: { opvang: 'Sophie', weekdagen: [1, 2, 3, 4], startdatum: '2026-11-01', tarieven: [{ vanaf: '2026-11', bedrag: 22.5 }] },
  periodes: [], uitzonderingen: { '2026-12-24': false, '2026-12-25': true },
  betalingen: { '2026-11': { datum: '2026-11-28', bedrag: 405, dagen: 18 } },
}, nu);
gelijk('oud: tarief wordt vast tarief', D.tariefVoor(oud, '2026-12'), { vast: 22.5, flex: 12.5 });
gelijk('oud: uitzonderingen omgezet', oud.uitzonderingen, { '2026-12-24': 'vervallen', '2026-12-25': 'flex' });
gelijk('oud: eigen weekdagen behouden', oud.instellingen.weekdagen, [1, 2, 3, 4]);
gelijk('oud: betaalde maand blijft en telt niet dubbel', [post('2026-11', oud).bedrag, post('V:2026-Q4', oud).dagen], [405, 18]);

// feestdagen
const f27 = Object.fromEntries(D.feestdagen(2027).map((x) => [x.naam, x.van]));
gelijk('feestdagen 2027', [f27['1e paasdag'], f27.Hemelvaartsdag, f27['2e pinksterdag'], f27.Koningsdag], ['2027-03-28', '2027-05-06', '2027-05-17', '2027-04-27']);
doe('periode.feestdagen', { jaar: 2027 });
const n = d.periodes.length;
doe('periode.feestdagen', { jaar: 2027 });
gelijk('feestdagen niet dubbel', d.periodes.length, n);
is('periode verwijderen', doe('periode.verwijder', { id: d.periodes.at(-1).id }).ok && d.periodes.length === n - 1);

const via = (await roep('dagopvang', { url: '/api/dagopvang?maand=2027-03' })).data;
gelijk('dagopvang via API', [via.maand.maand, via.instellingen.weekdagen], ['2027-03', [2, 3, 4, 5]]);
await roep('dagopvang', { body: { actie: 'periode.opslaan', periode: { naam: 'Zomer', van: '2027-07-01' } } });
is('eigen sleutel "dagopvang", niets in boek-*', kv.has('dagopvang') && ![...kv.keys()].some((k) => k.startsWith('boek-')));
const opvang = ICS.agendaBronnen({ agenda: L.leegLijst(), todo: L.leegLijst(), dagopvang: d }, nu).filter((e) => e.soort === 'opvang');
is('agenda: opvang met breng- en haaltijd, niet op vervallen dagen', opvang.length > 0 && opvang.every((e) => e.begin === '08:00' && e.eind === '17:30') && !opvang.some((e) => e.datum === '2026-12-29'));

// ---------- vaste lasten ----------
for (const item of [{ naam: 'Huur', bedrag: '900,00', frequentie: 'maand', incasso: '2026-01-01' }, { naam: 'Verzekering', bedrag: 120, frequentie: 'jaar' }, { naam: 'Oud', bedrag: 50, frequentie: 'maand', einddatum: '2020-01-01' }]) {
  gelijk(`vaste last ${item.naam}`, (await roep('vastelasten', { body: { actie: 'opslaan', item } })).status, 200);
}
const vl = (await roep('vastelasten')).data;
gelijk('totaal per maand / jaar, gestopte post telt niet', [vl.totaal.lasten.perMaand, vl.totaal.lasten.perJaar, vl.totaal.lasten.aantal], [910, 10920, 2]);
gelijk('zonder type is het een vaste last', [vl.items.map((x) => x.type), vl.totaal.inkomsten.perMaand, vl.totaal.over.perMaand], [['last', 'last', 'last'], 0, -910]);
const inkomst = (item) => roep('vastelasten', { body: { actie: 'opslaan', item: { type: 'inkomst', frequentie: 'maand', ...item } } });
await inkomst({ naam: 'Salaris', bedrag: '2500,50' });
let met = (await inkomst({ naam: 'Vakantiegeld', bedrag: 1200, frequentie: 'jaar' })).data;
await inkomst({ naam: 'Oude toeslag', bedrag: 99, einddatum: '2020-01-01' });
gelijk('inkomsten per maand / jaar', [met.totaal.inkomsten.perMaand, met.totaal.inkomsten.perJaar, met.totaal.inkomsten.aantal], [2600.5, 31206, 2]);
gelijk('over per maand en jaarsaldo', [met.totaal.over.perMaand, met.totaal.over.perJaar], [1690.5, 20286]);
gelijk('inkomsten tellen niet bij de lasten', met.totaal.lasten.perMaand, 910);
const salaris = met.items.find((x) => x.naam === 'Salaris');
met = (await roep('vastelasten', { body: { actie: 'opslaan', item: { id: salaris.id, naam: 'Loon', bedrag: 2500.5, frequentie: 'maand' } } })).data;
gelijk('wijzigen zonder type behoudt inkomst', met.items.find((x) => x.id === salaris.id).type, 'inkomst');
gelijk('onbekend type', (await inkomst({ naam: 'x', bedrag: 1, type: 'bonus' })).status, 400);
const volgende = (incasso, frequentie, op, einddatum = '') => L.volgendeIncasso({ incasso, frequentie, einddatum }, new Date(`${op}T12:00:00Z`));
gelijk('incasso in de toekomst blijft staan', volgende('2027-03-15', 'jaar', '2026-12-25'), '2027-03-15');
gelijk('incasso vandaag telt nog', volgende('2026-11-25', 'maand', '2026-12-25'), '2026-12-25');
gelijk('kwartaal schuift door', volgende('2026-02-10', 'kwartaal', '2026-12-25'), '2027-02-10');
gelijk('31e valt op maandeinde en komt daarna terug', [volgende('2027-01-31', 'maand', '2027-02-01'), volgende('2027-01-31', 'maand', '2027-03-01')], ['2027-02-28', '2027-03-31']);
gelijk('geen incasso na einddatum', volgende('2026-01-01', 'maand', '2026-12-25', '2026-12-31'), '');
gelijk('ongeldige incassodatum', (await roep('vastelasten', { body: { actie: 'opslaan', item: { naam: 'x', bedrag: 1, frequentie: 'maand', incasso: '2027-02-30' } } })).status, 400);
gelijk('onbekende frequentie', (await roep('vastelasten', { body: { actie: 'opslaan', item: { naam: 'x', bedrag: 1, frequentie: 'toString' } } })).status, 400);
is('eigen sleutel, niets in boek-*', kv.has('prive-vastelasten') && ![...kv.keys()].some((k) => k.startsWith('boek-')));

// ---------- to-do ----------
let todo = (await roep('todo', { body: { actie: 'toevoegen', tekst: 'Offerte nabellen', deadline: '2099-01-02' } })).data.items;
gelijk('to-do toegevoegd', todo.length, 1);
gelijk('zet zonder id maakt niets aan', (await roep('todo', { body: { actie: 'zet', klaar: true } })).status, 404);
todo = (await roep('todo', { body: { actie: 'zet', id: todo[0].id, klaar: true } })).data.items;
is('afgevinkt, tekst behouden', todo[0].klaar && todo[0].tekst === 'Offerte nabellen');
gelijk('wis afgeronde', (await roep('todo', { body: { actie: 'wis-klaar' } })).data.items.length, 0);

// ---------- agenda en ICS ----------
is('eindtijd vóór begintijd geweigerd', !L.pasAgendaToe(L.leegLijst(), 'opslaan', { item: { titel: 'x', datum: '2027-01-01', begin: '10:00', eind: '09:00' } }).ok);
const morgen = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const ag = await roep('agenda', { body: { actie: 'opslaan', item: { titel: 'Shoot, Sneek; "test"\\', datum: morgen, begin: '23:30', notitie: 'é'.repeat(100) } } });
gelijk('afspraak opgeslagen', ag.status, 200);
const token = new URL(ag.data.feed).searchParams.get('token');
is('token is 64 hex', /^[0-9a-f]{64}$/.test(token));
const feed = await roep('agenda.ics', { url: `/api/agenda.ics?token=${token}`, ingelogd: false });
gelijk('feed met token zonder sessie', feed.status, 200);
is('feed content-type', feed.res.headers.get('content-type').startsWith('text/calendar'));
is('CRLF en regels ≤ 75 bytes', !/[^\r]\n/.test(feed.data) && feed.data.split('\r\n').every((r) => Buffer.byteLength(r) <= 75));
const plat = feed.data.replace(/\r\n /g, '');
is('tekst ge-escaped', plat.includes('SUMMARY:Shoot\\, Sneek\\; "test"\\\\'));
is('eind na middernacht valt op volgende dag', /DTEND;TZID=Europe\/Amsterdam:\d{8}T003000/.test(plat));
is('tijdzone meegeleverd', plat.includes('BEGIN:VTIMEZONE'));
is('geen bedragen in de feed', !/€|382|427/.test(plat));
gelijk('feed zonder token', (await roep('agenda.ics', { url: '/api/agenda.ics', ingelogd: false })).status, 401);
gelijk('feed met fout token', (await roep('agenda.ics', { url: `/api/agenda.ics?token=${'0'.repeat(64)}`, ingelogd: false })).status, 401);
const een = ag.data.items.find((e) => e.soort === 'afspraak');
const los = await roep('agenda', { url: `/api/agenda?download=${een.id}` });
is('losse download: 1 event als bijlage', los.data.split('BEGIN:VEVENT').length === 2 && los.res.headers.get('content-disposition').startsWith('attachment'));
gelijk('download zonder sessie', (await roep('agenda', { url: `/api/agenda?download=${een.id}`, ingelogd: false })).status, 401);
await roep('agenda', { body: { actie: 'token.vernieuwen' } });
gelijk('oud token werkt niet meer', (await roep('agenda.ics', { url: `/api/agenda.ics?token=${token}`, ingelogd: false })).status, 401);
const btw = ICS.agendaBronnen({ agenda: L.leegLijst(), todo: L.leegLijst(), dagopvang: d }, nu).filter((e) => e.soort === 'btw').map((e) => e.datum);
gelijk('btw-deadlines rond kerst 2026', btw, ['2027-01-31', '2027-04-30']);

// ---------- dashboard-blokken ----------
const { createRequire } = await import('node:module');
const DB = createRequire(import.meta.url)('../admin/js/dashboard-data.js');
const boek = (jaar, velden = {}) => ({ jaar, omzet: [], kosten: [], aangiften: {}, instellingen: { startdatum: jaar === 2026 ? '2026-06-15' : `${jaar}-01-01` }, ...velden });
const omz = (datum, netto) => ({ datum, netto, tarief: 21, kwartaal: Math.ceil(Number(datum.slice(5, 7)) / 3) });
const b26 = boek(2026, { omzet: [omz('2026-08-01', 1000), omz('2026-11-01', 2000)], kosten: [{ datum: '2026-06-20', netto: 100, btw: 21, kwartaal: 2 }], aangiften: { 2: { voldaan: true }, 3: { ingediend: true } } });
gelijk('januari zonder boekingen toont vorig jaar', DB.standaardJaar({ 2026: b26, 2027: boek(2027) }, '2027-01-02'), 2026);
gelijk('eerste boeking schakelt naar het lopende jaar', DB.standaardJaar({ 2026: b26, 2027: boek(2027, { omzet: [omz('2027-01-05', 1)] }) }, '2027-01-06'), 2027);
gelijk('helemaal leeg toont het lopende jaar', DB.standaardJaar({ 2026: boek(2026), 2027: boek(2027) }, '2027-01-02'), 2027);
const pot = DB.btwPot({ 2026: b26, 2027: boek(2027) }, '2027-01-02');
gelijk('potje telt open en ingediend-onbetaald, niet voldaan', [pot.teBetalen, pot.terug], [630, 0]);
gelijk('alleen Q4 moet nog aangegeven', pot.kwartalen.filter((k) => k.moet).map((k) => [k.jaar, k.kwartaal]), [[2026, 4]]);
is('kwartaal van voor de start telt niet', !pot.kwartalen.some((k) => k.kwartaal === 1));
gelijk('btwActie: aangeven, betalen of niets', [{ moet: true }, { status: 'ingediend', openstaand: true, saldo: 5 }, { status: 'ingediend', openstaand: true, saldo: -5 }, { status: 'voldaan', openstaand: false, saldo: 5 }, { status: 'open', openstaand: true, saldo: 5 }].map(DB.btwActie), ['aangeven', 'betalen', '', '', '']);
gelijk('laatste dag van het kwartaal is nog niet afgelopen', DB.btwPot({ 2026: b26 }, '2026-12-31').kwartalen.at(-1).moet, false);
gelijk('ook zonder omzet moet de aangifte weg', DB.btwPot({ 2026: boek(2026) }, '2026-10-01').kwartalen.map((k) => [k.kwartaal, k.moet]), [[2, true], [3, true]]);
const punten = DB.aandacht({
  pot, docs: [{ type: 'offerte', datum: '2026-12-10', t: 5 }, { type: 'offerte', datum: '2026-12-01', omgezet_naar: '1', t: 9 }, { type: 'factuur', datum: '2026-12-02', t: 7 }], totaalVan: (x) => x.t,
  opvang: { bedrag: 50, aantal: 1, eerstvolgende: { status: 'te_laat', vervaldatum: '2027-01-01', type: 'vast', periode: '2027-Q1' } },
  todos: [{ tekst: 'a', deadline: '2026-12-30' }, { tekst: 'b', deadline: '2026-12-29', klaar: true }, { tekst: 'c', deadline: '2027-01-02' }, { tekst: 'd' }],
}, '2027-01-02');
gelijk('aandacht: te laat eerst, offertes onderaan', punten.map((p) => [p.soort, p.laat]), [['btw-betalen', true], ['taken', true], ['opvang', true], ['aangifte', false], ['offertes', false]]);
gelijk('aandacht: omgezette offerte telt niet mee', [punten.at(-1).aantal, punten.at(-1).bedrag], [1, 5]);
gelijk('aandacht: niets open is leeg', DB.aandacht({ pot: { kwartalen: [] }, docs: [], todos: [], opvang: { eerstvolgende: null }, totaalVan: () => 0 }, '2027-01-02'), []);
const plan = DB.planning(
  [{ id: 'o1', soort: 'opvang', datum: '2027-01-08' }, { id: 'o2', soort: 'opvang', datum: '2027-01-09' }, { id: 'a0', soort: 'afspraak', datum: '2027-01-01' }, { id: 'a1', soort: 'afspraak', datum: '2027-01-08' }, { id: 'a2', soort: 'afspraak', datum: '2027-03-01' }],
  [{ id: 'h', type: 'last', naam: 'Huur', bedrag: 900, volgende: '2027-01-04' }, { id: 's', type: 'inkomst', naam: 'Salaris', bedrag: 1, volgende: '2027-01-25' }, { id: 'x', type: 'last', naam: 'Zonder datum', bedrag: 1, volgende: '' }], '2027-01-02');
gelijk('week loopt zeven dagen', [plan.dagen[0], plan.dagen.at(-1), plan.dagen.length], ['2027-01-02', '2027-01-08', 7]);
gelijk('week per dag op volgorde, met afschrijving', plan.week.map((g) => [g.datum, g.items.map((e) => e.id)]), [['2027-01-04', ['last-h']], ['2027-01-08', ['o1', 'a1']]]);
gelijk('later zonder opvang', plan.later.map((g) => g.items.map((e) => e.id)), [['a2']]);

// ---------- zoeken in facturen ----------
const { default: FD } = await imp('admin/js/facturen-data.js');
const documenten = [
  { nummer: '2026-031', type: 'factuur', datum: '2026-12-18', referentie: 'Project Haven', klant: { bedrijf: 'Café De Zwaan', contact: 'J. Jansen', postcodePlaats: '8601 AA Sneek' }, regels: [{ omschrijving: 'Website Business-pakket' }], t: 1208.79 },
  { nummer: 'OFF-2026-014', type: 'offerte', datum: '2026-11-03', klant: { contact: 'P. Pietersen' }, regels: [{ omschrijving: 'Drone' }], t: 350 },
  { nummer: 'OFF-2026-013', type: 'offerte', datum: '2026-10-01', omgezet_naar: '2026-031', klant: {}, t: 1208.79 },
  { nummer: 'kaal', type: 'factuur' },
];
const vind = (tekst, soort) => FD.zoek(documenten, { tekst, soort, totaalVan: (d) => d.t }).map((d) => d.nummer);
gelijk('zoeken: leeg geeft alles, in dezelfde volgorde', vind('  '), documenten.map((d) => d.nummer));
gelijk('zoeken: soort', vind('', 'offerte'), ['OFF-2026-014', 'OFF-2026-013']);
gelijk('zoeken: accenten en hoofdletters', vind('CAFE zwaan'), ['2026-031']);
for (const t of ['1.208,79', '1208,79', '1208.79', '€ 1.208,79']) gelijk('zoeken: bedrag ' + t, vind(t), ['2026-031', 'OFF-2026-013']);
for (const t of ['18-12-2026', '18 december', 'december 2026', '2026-12-18', 'haven', 'sneek business', 'jansen']) gelijk('zoeken: ' + t, vind(t), ['2026-031']);
gelijk('zoeken: factuurnummer vindt ook de omgezette offerte', vind('2026-031'), ['2026-031', 'OFF-2026-013']);
gelijk('zoeken: open offerte', vind('open'), ['OFF-2026-014']);
gelijk('zoeken: elk woord moet kloppen', vind('zwaan drone'), []);
gelijk('zoeken: tekst en soort samen', vind('2026-031', 'factuur'), ['2026-031']);

console.log(fouten ? `\n${fouten} test(s) mislukt` : '✓ beheer-tests (dagopvang, vaste lasten, to-do, agenda, dashboard, facturen): geen fouten');
process.exit(fouten ? 1 : 0);
