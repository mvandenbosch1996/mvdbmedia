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
const nu = new Date('2026-12-25T12:00:00Z');
const d = D.leegDagopvang(nu);
gelijk('standaard 4 dagen per week', d.instellingen.weekdagen, [1, 2, 3, 4]);
const inst = (o) => D.pasDagopvangToe(d, 'instellingen.opslaan', { instellingen: { opvang: 'Sophie', weekdagen: [1, 2, 3, 4], startdatum: '2026-11-01', dagtarief: '22,50', vanaf: '2026-11', ...o } }, nu);
is('instellingen opslaan', inst({}).ok);
is('negatief tarief geweigerd', !inst({ dagtarief: -1 }).ok);
is('ongeldige weekdag geweigerd', !inst({ weekdagen: [8] }).ok);
let m = D.maandOverzicht(d, '2026-12', nu);
gelijk('december 2026: ma-do', m.aantal, 19);
gelijk('maandkosten', m.kosten, 427.5);
D.pasDagopvangToe(d, 'dag.zet', { datum: '2026-12-24', opvang: false }, nu);
D.pasDagopvangToe(d, 'dag.zet', { datum: '2026-12-25', opvang: true }, nu);
D.pasDagopvangToe(d, 'dag.zet', { datum: '2026-12-31', opvang: false }, nu);
gelijk('uitzonderingen tellen mee', D.maandOverzicht(d, '2026-12', nu).aantal, 18);
D.pasDagopvangToe(d, 'dag.zet', { datum: '2026-12-31', opvang: true }, nu);
is('terug naar patroon ruimt uitzondering op', !('2026-12-31' in d.uitzonderingen));
gelijk('vóór startdatum geen dagen', D.maandOverzicht(d, '2026-10', nu).aantal, 0);
gelijk('openstaand: nov + dec', D.openstaand(d, nu).maanden, ['2026-11', '2026-12']);
is('betaling vastleggen', D.pasDagopvangToe(d, 'betaling.zet', { maand: '2026-11', betaald: true }, nu).ok);
inst({ dagtarief: 30, vanaf: '2026-11' });
gelijk('betaald bedrag blijft na tariefwijziging', d.betalingen['2026-11'].bedrag, 382.5);
inst({ dagtarief: 25, vanaf: '2027-01' });
gelijk('tarief per ingangsmaand', [D.tariefVoor(d, '2026-12'), D.tariefVoor(d, '2027-02')], [30, 25]);
gelijk('toekomstige maand is gepland', D.maandOverzicht(d, '2027-01', nu).status, 'gepland');
const kw = D.kwartaalOverzicht(d, '2026-12', nu);
gelijk('kwartaal = som van maanden', kw.kosten, kw.maanden.reduce((s, x) => s + x.kosten, 0));
gelijk('dagopvang via API', (await roep('dagopvang', { url: '/api/dagopvang?maand=2027-03' })).data.maand.maand, '2027-03');

// ---------- vaste lasten ----------
for (const item of [{ naam: 'Huur', bedrag: '900,00', frequentie: 'maand', dag: 1 }, { naam: 'Verzekering', bedrag: 120, frequentie: 'jaar' }, { naam: 'Oud', bedrag: 50, frequentie: 'maand', einddatum: '2020-01-01' }]) {
  gelijk(`vaste last ${item.naam}`, (await roep('vastelasten', { body: { actie: 'opslaan', item } })).status, 200);
}
const vl = (await roep('vastelasten')).data;
gelijk('totaal per maand / jaar, gestopte post telt niet', [vl.totaal.perMaand, vl.totaal.perJaar, vl.totaal.aantal], [910, 10920, 2]);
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

console.log(fouten ? `\n${fouten} test(s) mislukt` : '✓ beheer-tests (dagopvang, vaste lasten, to-do, agenda): geen fouten');
process.exit(fouten ? 1 : 0);
