// Browser-test van de beheerpagina's met echte routing en CSP. Gebruikt alleen lokale testdata.
//   npx wrangler@4 pages dev . --port 8788 --kv FACTUREN --binding SESSION_SECRET=test-geheim   (andere terminal)
//   node scripts/ui-admin.mjs [baseUrl] [screenshotmap]
// UI_BREEDTE=390 draait alleen die breedte; tegelijk draaien kan met per breedte een eigen server en opslag.
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer';
import { signSession } from '../functions/_lib/auth.js';

const BASE = (process.argv[2] || 'http://127.0.0.1:8788').replace(/\/$/, '');
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE)) throw new Error('Alleen tegen een lokale server: dit schrijft testdata.');
const SHOTS = process.argv[3] ? path.resolve(process.argv[3]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const token = await signSession({ exp: Date.now() + 600_000 }, process.env.SESSION_SECRET || 'test-geheim');

const failures = [];
const is = (naam, ok, extra = '') => { if (!ok) { failures.push(naam); console.log(`  ✗ ${naam} ${extra}`); } };
const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

async function open(route, breedte) {
  if (process.env.UI_LOG) console.log('  →', route, breedte);
  const page = await browser.newPage();
  await page.setViewport({ width: breedte, height: 900 });
  await page.setCookie({ name: '__session', value: token, url: BASE });
  const problemen = [];
  await page.evaluateOnNewDocument(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  page.on('pageerror', (e) => problemen.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problemen.push('console: ' + m.text() + ' ' + (m.location().url || '')); });
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE + route, { waitUntil: 'networkidle0' });
  return { page, problemen };
}
async function controleer({ page, problemen }, naam) {
  const info = await page.evaluate(() => ({
    csp: window.__csp,
    over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    inline: document.querySelectorAll('script:not([src]), style, [style], [onclick]').length,
  }));
  is(`${naam}: geen horizontale overflow`, info.over <= 0, `(${info.over}px)`);
  is(`${naam}: geen CSP-violations`, !info.csp.length, info.csp.join(' | '));
  is(`${naam}: geen console-fouten`, !problemen.length, problemen.join(' | '));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, naam + '.png'), fullPage: true });
  return info;
}
const wacht = (page, fn, ...args) => page.waitForFunction(fn, { timeout: 8000 }, ...args);
const bevat = (page, sel, tekst) => wacht(page, (s, t) => document.querySelector(s)?.textContent.includes(t) || document.querySelector(s)?.value?.includes(t), sel, tekst);
const zet = (page, sel, waarde) => page.$eval(sel, (e, v) => { e.value = v; }, waarde);

// Testdocumenten via de echte API.
const api = (pad, opties) => fetch(BASE + pad, { ...opties, headers: { Cookie: `__session=${token}`, 'Content-Type': 'application/json' } });
for (const doc of [
  { nummer: '2026-901', type: 'factuur', datum: '2026-12-01', klant: { bedrijf: 'Testklant met een behoorlijk lange bedrijfsnaam BV' }, regels: [{ aantal: 1, stukprijs: 1000 }] },
  { nummer: 'OFF-2026-902', type: 'offerte', datum: '2026-11-20', klant: { bedrijf: 'Café De Zwaan', contact: 'J. Jansen' }, regels: [{ omschrijving: 'Dronevideo', aantal: 2, stukprijs: 150 }], korting: { type: 'percentage', waarde: 10, omschrijving: 'Actie' }, btwTarief: 21 },
]) is('testdocument opgeslagen', (await api('/api/document', { method: 'POST', body: JSON.stringify({ overwrite: true, doc }) })).ok);

// Klik via het element zelf, midden in beeld: zo kan het vaste menu onderin geen klik onderscheppen.
const klikOp = (page, sel) => page.$eval(sel, (e) => { e.scrollIntoView({ block: 'center' }); }).then(() => page.click(sel));

for (const breedte of process.env.UI_BREEDTE ? [Number(process.env.UI_BREEDTE)] : [1440, 390]) {
  // Vaste lasten en inkomsten
  let p = await open('/admin/vaste-lasten/', breedte);
  await p.page.type('#vl-naam', `Huur ${breedte}`);
  await p.page.type('#vl-bedrag', '900');
  await zet(p.page, '#vl-incasso', '2099-03-15');
  await klikOp(p.page, '#form-last [type=submit]');
  await bevat(p.page, '#tbody-last', `Huur ${breedte}`);
  await bevat(p.page, '#tbody-last', '2099');
  await p.page.select('#vl-type', 'inkomst');
  await bevat(p.page, '#vl-titel', 'Inkomst toevoegen');
  await bevat(p.page, '#vl-incasso-label', 'Ontvangstdatum');
  await p.page.type('#vl-naam', `Salaris ${breedte}`);
  await p.page.type('#vl-bedrag', '2500');
  await klikOp(p.page, '#form-last [type=submit]');
  await bevat(p.page, '#tbody-inkomst', `Salaris ${breedte}`);
  is('type blijft staan na opslaan', await p.page.$eval('#vl-type', (e) => e.value) === 'inkomst');
  is('inkomst staat niet bij de lasten', !(await p.page.$eval('#tbody-last', (e) => e.textContent)).includes('Salaris'));
  await bevat(p.page, '#kpi', 'Over per maand');
  await bevat(p.page, '#overzicht', 'Binnenkomt');
  await p.page.$eval('#tbody-last [data-wijzig]', (e) => e.click());
  await bevat(p.page, '#vl-titel', 'Vaste last wijzigen');
  await p.page.$eval('#vl-annuleer', (e) => e.click());
  if (breedte === 390) is('kerncijfers in twee kolommen', await p.page.$$eval('#kpi .kpi', (k) => k[0].offsetTop === k[1].offsetTop));
  await controleer(p, `vaste-lasten-${breedte}`);
  await p.page.close();

  // Dagopvang
  p = await open('/admin/dagopvang/', breedte);
  await p.page.waitForSelector('.dag');
  const klik = (sel) => klikOp(p.page, sel);
  await klik('#tab-profiel');
  await zet(p.page, '#in-start', '2026-10-01');
  await klik('#form-instellingen [type=submit]');
  await p.page.waitForNetworkIdle();
  // Kalender: een dag selecteren en de status wijzigen.
  await klik('#tab-kalender');
  const datum = await p.page.$eval('.dag[data-soort=vast]', (e) => e.dataset.datum);
  for (const [zetten, soort] of [['flex', 'flex'], ['vervallen', 'vervallen'], ['standaard', 'vast']]) {
    await klik(`[data-datum="${datum}"]`);
    await klik(`[data-zet="${zetten}"]`);
    await wacht(p.page, (d, s) => document.querySelector(`[data-datum="${d}"]`).dataset.soort === s, datum, soort);
  }
  // Aaneengesloten: eerste en laatste dag.
  await klik(`[data-datum="${datum.slice(0, 8)}07"]`);
  await klik(`[data-datum="${datum.slice(0, 8)}10"]`);
  is('reeks geselecteerd', await p.page.$$eval('.dag[aria-pressed=true]', (l) => l.length) === 4);
  await controleer(p, `dagopvang-kalender-${breedte}`);
  await klik('[data-zet=wis]');
  // Periode toevoegen laat vaste dagen vervallen.
  await klik('#tab-profiel');
  await p.page.type('#pe-naam', `Vakantie met een lange naam ${breedte}`);
  await zet(p.page, '#pe-van', datum);
  await klik('#form-periode [type=submit]');
  await wacht(p.page, (d) => document.querySelector(`[data-datum="${d}"]`).dataset.soort === 'vervallen', datum);
  await controleer(p, `dagopvang-profiel-${breedte}`);
  // Overzicht: uitklappen en ziek melden.
  await klik('#tab-overzicht');
  const rijen = () => p.page.$$eval('#komend li', (l) => l.length);
  const kort = await rijen();
  is('aankomende dagen beperkt', kort <= 6, String(kort));
  await klik('#meer');
  is('uitklappen toont meer', await rijen() > kort);
  await klik('#meer');
  is('inklappen', await rijen() === kort);
  await klik('[data-ziek][data-waarde=true]');
  await bevat(p.page, '#komend', 'Herstel');
  await klik('[data-ziek][data-waarde=false]');
  await wacht(p.page, () => !document.querySelector('#komend').textContent.includes('Herstel'));
  await controleer(p, `dagopvang-overzicht-${breedte}`);
  // Betalen met datum, methode en notitie; daarna weer openzetten.
  await klik('#tab-betalen');
  await klik('#posten-vast [data-post][data-betaald=true]');
  await p.page.type('#bt-notitie', 'Een vrij lange notitie bij deze betaling om de breedte te testen');
  await controleer(p, `dagopvang-dialoog-${breedte}`);
  await p.page.click('#form-betaling [type=submit]');
  await bevat(p.page, '#posten-vast', 'Betaald op');
  await controleer(p, `dagopvang-betalen-${breedte}`);
  await klik('[data-post][data-betaald=false]');
  await wacht(p.page, () => !document.querySelector('#posten-vast').textContent.includes('Betaald op'));
  await klik('#tab-profiel');
  await klik('#periodes [data-weg]');
  await wacht(p.page, (d) => document.querySelector(`[data-datum="${d}"]`).dataset.soort === 'vast', datum);
  await klik('#tab-kalender');
  await klik('#volgende');
  await wacht(p.page, (d) => document.querySelector('.dag').dataset.datum.slice(0, 7) !== d.slice(0, 7), datum);
  await p.page.close();

  // Dashboard
  p = await open('/admin/', breedte);
  await wacht(p.page, () => !/Laden|Even kijken/.test(document.querySelector('#main').textContent));
  const dash = await p.page.evaluate(() => ({
    menu: [...document.querySelectorAll('.hoofdnav a')].map((a) => a.getAttribute('href')),
    actief: document.querySelector('.hoofdnav [aria-current=page]')?.textContent,
    menuOnder: document.querySelector('.hoofdnav').getBoundingClientRect().bottom === innerHeight,
    grafiek: document.querySelectorAll('#grafiek .vak').length, maanden: document.querySelectorAll('#maanden tr').length,
    dagen: document.querySelectorAll('#weekstrook div').length, docs: document.querySelector('#docs').textContent, jaren: document.querySelectorAll('#jaren button').length,
  }));
  is('menu heeft alle vijf onderdelen', dash.menu.join() === '/admin/,/admin/facturen/,/admin/boekhouding/,/admin/dagopvang/,/admin/vaste-lasten/', dash.menu.join());
  is('menu: dashboard actief', dash.actief === 'Dashboard', dash.actief);
  is('menu op de telefoon onderin', dash.menuOnder === (breedte === 390));
  is('grafiek en maandtabel: twaalf maanden', dash.grafiek === 12 && dash.maanden === 12);
  is('weekstrook: zeven dagen', dash.dagen === 7);
  is('laatste documenten gevuld', dash.docs.includes('2026-901'));
  await klikOp(p.page, '#jaren button:first-child');
  await bevat(p.page, '#kpi', 'Omzet 2026');
  is('snelknop bon opent het bonformulier', await p.page.$('#snel a[href="/admin/boekhouding/?nieuw=kosten"]') !== null);
  is('omzet en winst linken naar het getoonde boekjaar', await p.page.$$eval('#kpi a[href^="/admin/boekhouding/"]', (a) => a.length === 2 && a.every((x) => /\?jaar=\d{4}$/.test(x.href))));
  is('snelknop factuur begint leeg', await p.page.$('#snel a[href="/admin/factuur/?nieuw=1"]') !== null);
  await klikOp(p.page, '[data-snel=taak]');
  is('snelknop taak zet de cursor klaar', await p.page.evaluate(() => document.activeElement.id) === 'todo-tekst');
  await p.page.type('#todo-tekst', `Offerte nabellen ${breedte}`);
  await zet(p.page, '#todo-datum', '2027-01-15');
  await klikOp(p.page, '#form-todo [type=submit]');
  await bevat(p.page, '#todo-lijst', `Offerte nabellen ${breedte}`);
  await klikOp(p.page, '[data-snel=afspraak]');
  await p.page.type('#ag-titel', `Fotoshoot bouwplaats ${breedte}`);
  await zet(p.page, '#ag-datum', '2027-01-08');
  await zet(p.page, '#ag-begin', '10:00');
  await klikOp(p.page, '#form-agenda [type=submit]');
  await bevat(p.page, '#agenda-lijst', `Fotoshoot bouwplaats ${breedte}`);
  await wacht(p.page, () => !document.querySelector('#kpi').textContent.includes('Laden'));
  is('dashboard: alle kerncijfers geladen', !(await p.page.$eval('#kpi', (e) => e.textContent)).includes('Kon niet'));
  is('dashboard: webcal-link', (await p.page.$eval('#feed-abonneer', (e) => e.href)).startsWith('webcal:'));
  const feed = await p.page.$eval('#feed-url', (e) => e.value);
  const res = await fetch(feed);
  is('feed zonder cookie bereikbaar', res.status === 200 && (await res.text()).includes('Fotoshoot bouwplaats'));
  await controleer(p, `dashboard-${breedte}`);
  await p.page.close();

  // Een bron die uitvalt mag de rest niet meenemen en nooit als "alles is bij" gemeld worden.
  p = await open('/admin/login/', breedte);
  await p.page.setRequestInterception(true);
  p.page.on('request', (r) => (r.url().includes('/api/boekhouding') ? r.respond({ status: 500, contentType: 'application/json', body: '{"error":"test"}' }) : r.continue()));
  await p.page.goto(BASE + '/admin/', { waitUntil: 'networkidle0' });
  await bevat(p.page, '#aandacht', 'Niet alles kon laden');
  await bevat(p.page, '#aandacht', 'btw');
  await bevat(p.page, '#kpi', 'Kon niet laden');
  await bevat(p.page, '#docs', '2026-901');
  await p.page.close();

  // Facturen + oude bladwijzer
  p = await open('/admin/overzicht/', breedte);
  is('overzicht stuurt door naar facturen', new URL(p.page.url()).pathname === '/admin/facturen/', p.page.url());
  await bevat(p.page, '#tbody', '2026-901');
  const info = await controleer(p, `facturen-${breedte}`);
  is('facturen: geen inline stijl of script', info.inline === 0, String(info.inline));
  const nummers = () => p.page.$$eval('#tbody tr td:first-child a', (l) => l.map((a) => a.textContent));
  const zoekNaar = async (tekst) => { await p.page.$eval('#zoek', (e) => { e.value = ''; }); await p.page.type('#zoek', tekst); return (await nummers()).join(); };
  const totaal = (await nummers()).length;
  is('zoeken op klant zonder accent', await zoekNaar('cafe zwaan') === 'OFF-2026-902');
  is('zoeken toont het aantal', (await p.page.$eval('#aantal', (e) => e.textContent)) === `1 van ${totaal} documenten`);
  is('zoeken op bedrag incl. btw', await zoekNaar('326,70') === 'OFF-2026-902');
  is('zoeken op dienst', await zoekNaar('dronevideo') === 'OFF-2026-902');
  await zoekNaar('bestaat niet <b>');
  await bevat(p.page, '#leeg', 'Niets gevonden voor "bestaat niet <b>"');
  await controleer(p, `facturen-niets-${breedte}`);
  await klikOp(p.page, '#wis');
  is('toon alles zet de lijst terug', (await nummers()).length === totaal && await p.page.$eval('#leeg', (e) => e.hidden));
  await klikOp(p.page, '[data-filter=offerte]');
  is('filter werkt samen met zoeken', await zoekNaar('2026-901') === '');
  await p.page.close();

  // Factuurformulier: invullen, regels, korting, PDF en archief; daarna offerte openen en omzetten.
  p = await open('/admin/factuur/', breedte);
  const tekst = (sel) => p.page.$eval(sel, (e) => e.textContent.replace(/\u00a0/g, ' '));
  const nummer = `2026-9${breedte}`;
  await p.page.type('#k-bedrijf', 'Testbedrijf <b>& Zoon');
  await p.page.type('#k-email', 'test@example.nl');
  await p.page.type('#f-nummer', nummer);
  await p.page.$$eval('.dienstkaart', (k) => k.find((x) => x.textContent.includes('Business')).click());
  await klikOp(p.page, '#regel-toevoegen');
  await p.page.type('.regel:nth-child(2) .r-oms', 'Extra uren voor het aanpassen van de website en de foto\'s');
  await p.page.$eval('.regel:nth-child(2) .r-prijs', (e) => { e.value = ''; });
  await p.page.type('.regel:nth-child(2) .r-prijs', '101');
  await klikOp(p.page, '[name=korting-type][value=percentage]');
  is('kortingvelden verschijnen', await p.page.$eval('#korting-velden', (e) => e.offsetHeight > 0));
  await p.page.$eval('#korting-waarde', (e) => { e.value = ''; });
  await p.page.type('#korting-waarde', '10');
  is('voorbeeld rekent mee', (await tekst('#preview .groot')).includes('€ 1.197,90'), await tekst('#preview .groot'));
  is('voorbeeld toont invoer als tekst', (await tekst('#preview')).includes('Testbedrijf <b>& Zoon') && !(await p.page.$('#preview b')));
  await p.page.evaluate(() => scrollTo(0, 0));
  const form = await controleer(p, `factuur-${breedte}`);
  is('factuur: geen inline stijl of script', form.inline === 0, String(form.inline));
  is('factuur: elk veld heeft een label', await p.page.$$eval('#main input, #main select', (l) => l.every((e) => e.labels.length)));
  is('factuur: regelvelden zijn breed genoeg', await p.page.$$eval('.regel', (l) => l.every((r) => r.querySelector('.r-oms').offsetWidth >= 180 && r.querySelector('.r-prijs').offsetWidth >= 90)));
  is('factuur: niets valt buiten zijn kaart', await p.page.$$eval('.form-kol .kaart, .preview', (l) => l.every((k) => [...k.querySelectorAll('*')].every((e) => !e.offsetWidth || e.getBoundingClientRect().right <= k.getBoundingClientRect().right + 1))));
  await p.page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  is('pdf-knop blijft in beeld bij scrollen', await p.page.$eval('#pdf-knop', (e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e; }));
  await p.page.click('#pdf-knop');
  await p.page.waitForNetworkIdle();
  const { doc } = await (await api('/api/document?nummer=' + nummer)).json();
  is('factuur staat in het archief', doc?.klant.bedrijf === 'Testbedrijf <b>& Zoon' && doc.regels.length === 2 && doc.korting.type === 'percentage', JSON.stringify(doc));
  await bevat(p.page, '#klant-select', 'Testbedrijf');
  await klikOp(p.page, '.regel:nth-child(2) .verwijder');
  is('regel verwijderen', await p.page.$$eval('.regel', (l) => l.length) === 1);
  await p.page.reload({ waitUntil: 'networkidle0' });
  is('concept blijft staan na herladen', await p.page.$eval('#k-bedrijf', (e) => e.value) === 'Testbedrijf <b>& Zoon');

  await p.page.goto(BASE + '/admin/factuur?doc=OFF-2026-902', { waitUntil: 'networkidle0' });
  await bevat(p.page, '#f-nummer', 'OFF-2026-902');
  is('offerte opent in offertestand', await tekst('#topbar-type') === 'Offerte' && await tekst('#label-datum') === 'Offertedatum' && await p.page.$eval('#toggle-offerte', (e) => e.getAttribute('aria-pressed')) === 'true');
  is('offerte: korting overgenomen', await p.page.$eval('#korting-waarde', (e) => e.value) === '10' && (await tekst('#preview .groot')).includes('€ 326,70'));
  await p.page.evaluate(() => scrollTo(0, 0));
  await controleer(p, `offerte-${breedte}`);
  await p.page.click('#omzet-knop');
  await wacht(p.page, () => document.querySelector('#topbar-type').textContent === 'Factuur' && document.querySelector('#f-ref').value === 'offerte OFF-2026-902');
  await p.page.waitForNetworkIdle();
  const nieuwNr = await p.page.$eval('#f-nummer', (e) => e.value);
  is('offerte is gekoppeld aan de nieuwe factuur', /^\d{4}-\d+$/.test(nieuwNr) && (await (await api('/api/document?nummer=OFF-2026-902')).json()).doc.omgezet_naar === nieuwNr, nieuwNr);
  is('omzetknop weg bij een factuur', await p.page.$eval('#omzet-knop', (e) => e.hidden));

  // Leeg beginnen: een onaf concept wordt bewaard en is terug te zetten; een gearchiveerd document niet.
  const veld = (sel) => p.page.$eval(sel, (e) => e.value);
  const meldingWeg = () => p.page.$eval('#vorig-concept', (e) => e.hidden);
  const regels = () => p.page.$$eval('.regel', (l) => l.length);
  await p.page.evaluate(() => scrollTo(0, 0));
  await p.page.click('#leeg-knop');
  is('leeg: nummer, klant, regels en korting weg', [await veld('#k-bedrijf'), await veld('#f-nummer'), await veld('#f-ref'), await regels(), await p.page.$eval('#korting-velden', (e) => e.hidden)].join('|') === '|||0|true');
  await bevat(p.page, '#vorig-naam', nieuwNr);
  await controleer(p, `factuur-leeg-${breedte}`);
  await p.page.reload({ waitUntil: 'networkidle0' });
  is('leeg: melding blijft na herladen', !(await meldingWeg()) && await veld('#f-nummer') === '');
  await p.page.click('#vorig-terug');
  is('terugzetten geeft het hele concept terug', [await veld('#f-nummer'), await veld('#k-bedrijf'), await veld('#f-ref'), await veld('#korting-waarde'), await regels(), await meldingWeg()].join('|') === `${nieuwNr}|Café De Zwaan|offerte OFF-2026-902|10|1|true`);
  await p.page.click('#pdf-knop');
  await p.page.waitForNetworkIdle();
  await p.page.click('.balkacties a');
  await wacht(p.page, () => location.search === '' && document.querySelector('#f-nummer')?.value === '' && !document.querySelector('.regel'));
  is('nieuw document: gearchiveerde factuur wordt niet als concept bewaard', await meldingWeg());
  await p.page.type('#k-bedrijf', 'Half af BV');
  await p.page.reload({ waitUntil: 'networkidle0' });
  is('verversen na nieuw document wist niets', await veld('#k-bedrijf') === 'Half af BV');
  await p.page.click('.balkacties a');
  await bevat(p.page, '#vorig-naam', 'Half af BV');
  await p.page.click('#toggle-offerte');
  await p.page.type('#k-bedrijf', 'Tweede BV');
  await p.page.click('#vorig-terug');
  is('terugzetten ruilt met ander onaf werk', await veld('#k-bedrijf') === 'Half af BV' && await tekst('#vorig-naam') === 'Tweede BV' && await tekst('#topbar-type') === 'Factuur');
  await p.page.click('#vorig-terug');
  is('en weer terug, als offerte', await veld('#k-bedrijf') === 'Tweede BV' && await tekst('#topbar-type') === 'Offerte');
  await p.page.click('#vorig-weg');
  is('weggooien verwijdert alleen het bewaarde concept', await meldingWeg() && await veld('#k-bedrijf') === 'Tweede BV');
  await p.page.click('#leeg-knop');
  is('leeg beginnen blijft in de offertestand', await tekst('#topbar-type') === 'Offerte' && await veld('#k-bedrijf') === '');
  is('factuurformulier: geen fouten', !p.problemen.length, p.problemen.join(' | '));
  await p.page.close();

  // Boekhouding: uitgebreid getest in ui-boekhouding.mjs
  p = await open('/admin/boekhouding/', breedte);
  await controleer(p, `boekhouding-${breedte}`);
  await p.page.close();
}

await browser.close();
console.log(failures.length ? `\n${failures.length} UI-test(s) mislukt` : '✓ beheer UI-tests: geen fouten');
process.exit(failures.length ? 1 : 0);
