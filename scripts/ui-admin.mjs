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
{
  const res = await fetch(BASE + '/api/document', {
    method: 'POST', headers: { Cookie: `__session=${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ overwrite: true, doc: { nummer: '2026-901', type: 'factuur', datum: '2026-12-01', klant: { bedrijf: 'Testklant met een behoorlijk lange bedrijfsnaam BV' }, regels: [{ aantal: 1, stukprijs: 1000 }] } }),
  });
  is('testdocument opgeslagen', res.ok);
}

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
  await controleer(p, `facturen-${breedte}`);
  await p.page.close();

  // Bestaande pagina's: factuurformulier en boekhouding (uitgebreid getest in ui-boekhouding.mjs)
  for (const [route, naam] of [['/admin/factuur/', 'factuur'], ['/admin/boekhouding/', 'boekhouding']]) {
    p = await open(route, breedte);
    const info = await p.page.evaluate(() => ({ csp: window.__csp, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    is(`${naam}-${breedte}: geen CSP-violations`, !info.csp.length, info.csp.join(' | '));
    is(`${naam}-${breedte}: geen console-fouten`, !p.problemen.length, p.problemen.join(' | '));
    is(`${naam}-${breedte}: geen horizontale overflow`, info.over <= 0, `(${info.over}px)`);
    if (SHOTS) await p.page.screenshot({ path: path.join(SHOTS, `${naam}-${breedte}.png`) });
    await p.page.close();
  }
}

await browser.close();
console.log(failures.length ? `\n${failures.length} UI-test(s) mislukt` : '✓ beheer UI-tests: geen fouten');
process.exit(failures.length ? 1 : 0);
