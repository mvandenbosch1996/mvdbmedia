// Browser-test van /admin/boekhouding/ zonder login: pagina's, scripts en CSP komen van schijf,
// /api/boekhouding wordt door de echte validatie (functions/_lib/boekhouding.js) in het geheugen beantwoord.
//   node scripts/ui-boekhouding.mjs [screenshotmap]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const V = await import(pathToFileURL(path.join(ROOT, 'functions/_lib/boekhouding.js')).href);
const { default: B } = await import(pathToFileURL(path.join(ROOT, 'admin/js/belasting.js')).href);
const SHOTS = process.argv[2] ? path.resolve(process.argv[2]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const JAAR = Math.max(2026, new Date().getFullYear());
const CSP = fs.readFileSync(path.join(ROOT, '_headers'), 'utf8').split(/\r?\n/).find((l) => /^\s*Content-Security-Policy:/.test(l)).replace(/^\s*Content-Security-Policy:\s*/, '').replace(/;?\s*upgrade-insecure-requests/, '');

const BON = '/api/bon?id=0b6f1c2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b';
const boek = V.leegBoek(JAAR);
const d = (m, dag) => `${JAAR}-${String(m).padStart(2, '0')}-${String(dag).padStart(2, '0')}`;
const seed = (actie, item) => V.pasToe(boek, actie, { item });
seed('omzet.opslaan', { datum: d(2, 3), omschrijving: 'Website Vellinga', klant: 'Vellinga BV', netto: 1250.5, tarief: 21, bedrijf: 'MVDBmedia' });
seed('omzet.opslaan', { datum: d(7, 10), omschrijving: 'Drone-opnames', klant: 'Kampr klant', netto: 300, tarief: 0, bedrijf: 'Kampr' });
seed('omzet.opslaan', { datum: d(8, 1), omschrijving: 'Factuur 7 (btw verlegd)', klant: 'DE GmbH', netto: 800, tarief: 0, bedrijf: 'MVDBmedia', factuur_url: BON });
seed('kosten.opslaan', { datum: d(7, 12), omschrijving: 'Adobe', netto: 50, btw: 0, verlegd: true, verlegdRegio: 'non_eu', bedrijf: 'MVDBmedia' });
seed('kosten.opslaan', { datum: d(7, 20), omschrijving: 'Laptop', netto: 1000, btw: 210, bedrijf: 'MVDBmedia', factuur_url: BON });
seed('kosten.opslaan', { datum: d(9, 2), omschrijving: 'Verzekering', netto: 80, btw: 0, bedrijf: 'Kampr' });
seed('kosten.opslaan', { datum: d(4, 2), omschrijving: '=SOM(A1)', netto: 10, btw: 2.1, bedrijf: 'Kampr' });
boek.aangiften[1] = { ingediend: true, voldaan: true, datum: d(4, 20), omzetNetto: 1250.5, btwOmzet: 262.61, voorbelasting: 0, kostenNetto: 0, notitie: '' };

// Vorig boekjaar met een niet-ingediend Q4, voor de melding en de knop naar dat jaar.
const vorig = V.leegBoek(JAAR - 1);
V.pasToe(vorig, 'omzet.opslaan', { item: { datum: `${JAAR - 1}-11-10`, omschrijving: 'Opdracht vorig jaar', klant: 'Testklant', netto: 1000, tarief: 21, bedrijf: 'MVDBmedia' } });
for (const q of [1, 2, 3]) vorig.aangiften[q] = { ingediend: true, voldaan: true, datum: '', omzetNetto: 0, btwOmzet: 0, voorbelasting: 0, kostenNetto: 0, notitie: '' };
const HEEFT_VORIG = JAAR - 1 >= 2026;
// De percentages en het jaartal op het tabblad Inkomstenbelasting horen bij het gekozen boekjaar.
async function controleerTarieven(page, jaar) {
  const { params: p, exact, tariefjaar } = B.parameters(jaar);
  const pct = (n) => (n * 100).toLocaleString('nl-NL', { maximumFractionDigits: 2 }) + '%';
  const t = await page.$eval('#paneel-ib', (e) => e.textContent);
  for (const s of [`MKB-winstvrijstelling ${pct(p.mkbVrijstelling)}`, `Bijdrage Zvw ${pct(p.zvw.perc)}`, `bedragen ${tariefjaar}`, `(${pct(p.schijven[0].tarief)} in de eerste schijf)`]) is(`tarieven ${jaar}: "${s}"`, t.includes(s));
  gelijk(`waarschuwing alleen zonder eigen tarieven (${jaar})`, await page.$eval('#ib-waarschuwing', (e) => e.hidden), exact);
}
const boekVan = (jaar) => (Number(jaar) === JAAR - 1 ? vorig : boek);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const failures = [];
const is = (naam, ok, extra = '') => { if (!ok) { failures.push(naam); console.log(`  ✗ ${naam} ${extra}`); } };
const gelijk = (naam, a, b) => is(naam, a === b, `(was ${JSON.stringify(a)}, verwacht ${JSON.stringify(b)})`);

const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
async function nieuwePagina(breedte, zoek = '') {
  const page = await browser.newPage();
  await page.setViewport({ width: breedte, height: 1000 });
  const problemen = [];
  await page.evaluateOnNewDocument(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  page.on('pageerror', (e) => problemen.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problemen.push('console: ' + m.text().slice(0, 200)); });
  await page.setRequestInterception(true);
  page.on('request', async (req) => {
    const u = new URL(req.url());
    const respond = (status, body, type = 'application/json') => req.respond({ status, contentType: type, body, headers: { 'Content-Security-Policy': CSP } });
    if (u.pathname === '/api/boekhouding') {
      if (req.method() === 'GET') return respond(200, JSON.stringify({ boek: boekVan(u.searchParams.get('jaar')) }));
      const body = JSON.parse(req.postData() || '{}');
      const res = V.pasToe(boekVan(body.jaar), String(body.actie || ''), body);
      return res.ok ? respond(200, JSON.stringify({ boek: res.boek, info: res.info })) : respond(res.status || 400, JSON.stringify({ error: res.error }));
    }
    if (u.pathname === '/api/bon' && req.method() === 'POST') return respond(200, JSON.stringify({ url: BON }));
    if (u.pathname.startsWith('/api/')) return respond(404, '{}');
    let p = u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname;
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) return respond(404, 'nee', 'text/plain');
    req.respond({ status: 200, contentType: MIME[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file), headers: { 'Content-Security-Policy': CSP } });
  });
  await page.goto('http://test.local/admin/boekhouding/' + zoek, { waitUntil: 'networkidle0' });
  try { await page.waitForSelector('#kwartalen .kw', { timeout: 6000 }); } catch (e) { console.log('RENDER FOUT', problemen, await page.evaluate(() => window.__csp)); throw e; }
  return { page, problemen };
}
const tekst = (page, sel) => page.$eval(sel, (e) => e.textContent.replace(/\s+/g, ' ').trim());
const aantalRijen = (page, id) => page.$$eval(`#${id} tr`, (r) => r.length);
const kies = async (page, bedrijf) => { await page.click(`#bedrijf-filter [data-bedrijf="${bedrijf}"]`); };
// Eerst naar het midden scrollen: onderin het scherm ligt op de telefoon het menu over de pagina.
const klikOp = async (page, sel) => { await page.$eval(sel, (e) => e.scrollIntoView({ block: 'center', behavior: 'instant' })); await page.click(sel); };
const shot = async (page, naam) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, naam + '.png'), fullPage: true }); };

// ===== desktop =====
{
  const { page, problemen } = await nieuwePagina(1440);
  await shot(page, 'dashboard-1440');

  // 0. menu en stijl
  gelijk('menu: boekhouding is de huidige pagina', await page.$eval('.hoofdnav [aria-current=page]', (e) => e.getAttribute('href')), '/admin/boekhouding/');
  gelijk('geen inline stijl of script', await page.$$eval('script:not([src]), style, [style], [onclick]', (e) => e.length), 0);
  gelijk('desktop: geen horizontale overflow', await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
  for (const b of [1440, 1370, 1120]) {
    await page.setViewport({ width: b, height: 1000 });
    const over = await page.$eval('#winst-overzicht .scroll', (e) => e.scrollWidth - e.clientWidth);
    is(`winst per onderneming past bij ${b}px`, over <= 0, `(${over}px afgekapt)`);
  }
  await page.setViewport({ width: 1440, height: 1000 });
  gelijk('lange lijsten worden niet afgekapt', await page.$eval('#paneel-kosten .scroll', (e) => getComputedStyle(e).maxHeight), 'none');

  // 2. btw-reservering
  const res = await tekst(page, '#reservering');
  is('reservering zichtbaar met titel', res.includes(`BTW-reservering ${JAAR}`), res);
  is('reservering: Q1 voldaan', /Q1\s*Voldaan/.test(res), res);
  is('reservering: Q4 geen cijfers', /Q4\s*Geen cijfers/.test(res), res);
  await kies(page, 'Kampr');
  is('reservering deelfilter: indicatie + beide bedrijven samen', /Indicatie/.test(await tekst(page, '#reservering')) && /beide bedrijven samen/.test(await tekst(page, '#reservering')));
  await kies(page, 'alles');

  // 1. zoeken & filteren (kosten)
  await page.click('#tab-kosten');
  gelijk('kosten: alle regels', await aantalRijen(page, 'tbody-kosten'), 4);
  gelijk('kosten: teller zonder filter', await tekst(page, '#teller-kosten'), '4 regels');
  await page.type('#zoek-kosten', 'lap');
  gelijk('kosten: zoek "lap"', await aantalRijen(page, 'tbody-kosten'), 1);
  gelijk('kosten: teller met filter', await tekst(page, '#teller-kosten'), '1 van 4 regels');
  is('kosten: focus blijft in zoekveld', await page.evaluate(() => document.activeElement.id) === 'zoek-kosten');
  is('kosten: totaalregel gefilterd', (await tekst(page, '#tfoot-kosten')).includes('(gefilterd)'));
  await page.click('#reset-kosten');
  gelijk('kosten: reset', await aantalRijen(page, 'tbody-kosten'), 4);
  await page.type('#zoek-kosten', '210,00');
  gelijk('kosten: zoek bedrag', await aantalRijen(page, 'tbody-kosten'), 1);
  await page.click('#reset-kosten');
  await page.select('#type-kosten', 'verlegd');
  gelijk('kosten: type verlegd', await aantalRijen(page, 'tbody-kosten'), 1);
  await page.select('#type-kosten', 'nul');
  gelijk('kosten: type 0%', await aantalRijen(page, 'tbody-kosten'), 1);
  await page.click('#reset-kosten');
  gelijk('kosten: zonder-bijlage teller', await tekst(page, '#zbn-kosten'), '3');
  await page.click('#zb-kosten');
  gelijk('kosten: zonder bijlage', await aantalRijen(page, 'tbody-kosten'), 3);
  await kies(page, 'Kampr');
  gelijk('kosten: zonder bijlage + Kampr', await aantalRijen(page, 'tbody-kosten'), 2);
  gelijk('kosten: teller volgt bedrijfsfilter', await tekst(page, '#zbn-kosten'), '2');
  await kies(page, 'alles');
  await shot(page, 'kosten-zonder-bijlage-1440');

  // 4. snelle bijlage
  const [fc] = await Promise.all([page.waitForFileChooser(), page.click('#tbody-kosten [data-actie="bijlage"]')]);
  const pdf = path.join(process.env.TEMP || '.', 'ui-test-bon.pdf');
  fs.writeFileSync(pdf, '%PDF-1.4\n%test\n');
  await fc.accept([pdf]);
  await page.waitForFunction(() => document.querySelector('#teller-kosten').textContent.startsWith('2 van'), { timeout: 5000 });
  gelijk('na upload één regel minder zonder bijlage', await tekst(page, '#zbn-kosten'), '2');
  is('bijlage opgeslagen in boek', boek.kosten.filter((k) => k.factuur_url).length === 2);
  await page.click('#reset-kosten');

  // 3. vergelijking
  const kop = await tekst(page, '#vergelijk-kosten h3');
  is('kwartaalkop loopt over de hele tabel', await page.$eval('#vergelijk-kosten tr.kw-kop th', (e) => e.offsetWidth >= e.closest('table').offsetWidth - 2));
  is('vergelijking standaard kwartaal', kop.startsWith('Kwartaalvergelijking'), kop);
  gelijk('vergelijking standaard per onderneming: 4 koppen + 12 rijen', await page.$$eval('#vergelijk-kosten tbody tr', (r) => r.length), 16);
  is('winstblok zichtbaar met 3 rijen', (await page.$$eval('#winst-overzicht tbody tr', (r) => r.length)) === 3);
  is('btw: subregel incl. btw aanwezig', (await page.$$eval('#vergelijk-kosten .sub', (e) => e.length)) > 0);
  await page.click('#paneel-kosten [data-filter="3"]');
  gelijk('Q3-filter: alleen Q3 in kwartaalvergelijking (1 kop + 3 rijen)', await page.$$eval('#vergelijk-kosten tbody tr', (r) => r.length), 4);
  gelijk('Q3-filter: geen jaartotaal', await page.$$eval('#vergelijk-kosten tfoot', (r) => r.length), 0);
  is('Q3-filter: kop = Q3', (await tekst(page, '#vergelijk-kosten tr.kw-kop')) === 'Q3');
  await page.click('#vergelijk-kosten [data-heeljaar="kosten"]');
  gelijk('Toon heel jaar: 16 rijen + jaartotaal', await page.$$eval('#vergelijk-kosten tbody tr', (r) => r.length) + ':' + await page.$$eval('#vergelijk-kosten tfoot', (r) => r.length), '16:1');
  await page.click('#vergelijk-kosten [data-heeljaar="kosten"]');
  gelijk('Alleen Q3: terug naar 4 rijen', await page.$$eval('#vergelijk-kosten tbody tr', (r) => r.length), 4);
  await page.click('#paneel-kosten [data-filter="0"]');
  gelijk('Alle: weer Q1-Q4 + jaar', await page.$$eval('#vergelijk-kosten tbody tr', (r) => r.length), 16);
  await page.click('#vergelijk-kosten [data-splits="uit"]');
  gelijk('vergelijking kwartaal: 4 rijen', await page.$$eval('#vergelijk-kosten tbody tr', (r) => r.length), 4);
  await page.click('#vergelijk-kosten [data-periode="maand"]');
  gelijk('vergelijking maand: 12 rijen', await page.$$eval('#vergelijk-kosten tbody tr', (r) => r.length), 12);
  is('toggle behoudt focus', await page.evaluate(() => document.activeElement.dataset.periode) === 'maand' && await page.evaluate(() => document.activeElement.closest('.vergelijk').id) === 'vergelijk-kosten');
  await page.click('#paneel-kosten [data-filter="3"]');
  gelijk('vergelijking maand + Q3-filter: 3 rijen', await page.$$eval('#vergelijk-kosten tbody tr', (r) => r.length), 3);
  await page.click('#tab-omzet');
  gelijk('omzettab deelt de periode-keuze', await page.$$eval('#vergelijk-omzet tbody tr', (r) => r.length), 12);
  await page.click('#paneel-omzet [data-filter="0"]');
  await page.click('#vergelijk-omzet [data-periode="kwartaal"]');
  await kies(page, 'Kampr');
  is('vergelijking deelfilter: omzet = 300', (await tekst(page, '#vergelijk-omzet tfoot')).includes('300,00'), await tekst(page, '#vergelijk-omzet tfoot'));
  is('vergelijking deelfilter: noot over aangifte', (await tekst(page, '#vergelijk-omzet')).includes('beide bedrijven samen'));
  await kies(page, 'alles');
  await shot(page, 'omzet-vergelijking-1440');

  // omzet zoeken + zonder bijlage
  await page.type('#zoek-omzet', '1.250,50');
  gelijk('omzet: zoek bedrag NL', await aantalRijen(page, 'tbody-omzet'), 1);
  await page.click('#reset-omzet');
  gelijk('omzet: zonder-bijlage teller (2 handmatig)', await tekst(page, '#zbn-omzet'), '2');
  await page.select('#type-omzet', 'verlegd');
  gelijk('omzet: type verlegd', await aantalRijen(page, 'tbody-omzet'), 1);
  await page.click('#reset-omzet');

  // 6. checklist
  await page.click('#tab-btw');
  is('checklist aanwezig in Q2-kaart', await page.$('.kw [data-check="bonnen"][data-kw="2"]') !== null);
  await page.click('.kw [data-check="bonnen"][data-kw="2"]');
  await page.waitForFunction(() => document.querySelector('.kw[aria-label="Kwartaal 2"] .check-kop').textContent.includes('1/4'));
  gelijk('checklist opgeslagen per jaar/kwartaal', boek.checklist[2]?.bonnen, true);
  is('checklist-voortgang 1/4', (await tekst(page, '.kw[aria-label="Kwartaal 2"] .check-kop')).includes('1/4'), await tekst(page, '.kw[aria-label="Kwartaal 2"] .check-kop'));
  await page.click('.kw [data-check="bonnen"][data-kw="2"]');
  await page.waitForFunction(() => document.querySelector('.kw[aria-label="Kwartaal 2"] .check-kop').textContent.includes('0/4'));
  is('checklist uitvinken verwijdert kwartaal', !boek.checklist[2]);
  await kies(page, 'Kampr');
  is('checklist deelfilter: geen vinkjes + uitleg', (await page.$('.kw [data-check]')) === null && (await tekst(page, '.kw .checklist')).includes('beide handelsnamen'));
  await kies(page, 'alles');

  await page.click('#tab-ib');
  await controleerTarieven(page, JAAR);
  await shot(page, 'ib-1440');
  await page.click('#tab-btw');

  // 5. export
  await page.evaluate(() => {
    window.__blobs = [];
    const orig = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b) => { window.__blobs.push(b); return orig(b); };
    HTMLAnchorElement.prototype.click = function () { window.__download = this.download; };
    window.print = () => { window.__print = document.getElementById('print-root').innerHTML; window.__printTitle = document.title; window.__printClass = document.body.className; };
  });
  await page.select('#export-periode', '3');
  is('export-scope toont periode', (await tekst(page, '#export-scope')).includes('Q3'), await tekst(page, '#export-scope'));
  await page.click('[data-actie="export-csv"]');
  const csv = await page.evaluate(async () => await window.__blobs[0].text());
  const bom = await page.evaluate(async () => Array.from(new Uint8Array(await window.__blobs[0].slice(0, 3).arrayBuffer())));
  is('csv UTF-8 BOM voor Excel', bom.join(',') === '239,187,191', bom.join(','));
  is('csv bevat Q3-omzet met NL-komma', csv.includes('800,00') && csv.includes('300,00'));
  is('csv bevat geen Q1-omzet', !csv.includes('1250,50'));
  gelijk('csv bestandsnaam', await page.evaluate(() => window.__download), `boekhouding-${JAAR}-Q3-alles.csv`);
  await page.waitForFunction(() => document.querySelector('[data-check="geexporteerd"][data-kw="3"]')?.checked, { timeout: 5000 });
  gelijk('export van kwartaal vinkt checklist af', boek.checklist[3]?.geexporteerd, true);
  await page.click('[data-actie="export-pdf"]');
  const prn = await page.evaluate(() => window.__print);
  is('print-overzicht bevat btw-samenvatting en tabellen', /Btw-samenvatting/.test(prn) && /<h2>Omzet<\/h2>/.test(prn) && /<h2>Kosten<\/h2>/.test(prn));
  is('print-overzicht Q3 bevat geen Q2-regels', !prn.includes('=SOM(A1)') && prn.includes('Verzekering'));
  is('print-modus actief tijdens afdrukken', (await page.evaluate(() => window.__printClass)).includes('printen'));
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  gelijk('print-root opgeruimd na afdrukken', await page.$eval('#print-root', (e) => e.innerHTML), '');
  await kies(page, 'Kampr');
  await page.select('#export-periode', '0');
  await page.click('[data-actie="export-pdf"]');
  const prnK = await page.evaluate(() => window.__print);
  is('print deelfilter: noot en alleen Kampr', prnK.includes('beide bedrijven samen') && prnK.includes('Verzekering') && !prnK.includes('Laptop'));
  is('print: tekst geëscaped, geen markup-injectie', prnK.includes('=SOM(A1)') && !/<script/i.test(prnK));
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await kies(page, 'alles');

  const csp = await page.evaluate(() => window.__csp);
  is('geen CSP-violations (desktop)', csp.length === 0, JSON.stringify(csp));
  is('geen JS/console-fouten (desktop)', problemen.length === 0, problemen.join(' | '));
  await page.close();
}

// ===== knop naar het vorige jaar, met openstaande btw =====
if (HEEFT_VORIG) {
  const { page, problemen } = await nieuwePagina(1440);
  const jaarNu = () => page.$eval('#jaar-select', (e) => Number(e.value));
  gelijk('opent op het lopende jaar', await jaarNu(), JAAR);
  await page.waitForSelector('#vorig-jaar:not([hidden])', { timeout: 5000 });
  is('melding noemt Q4 van vorig jaar', (await tekst(page, '#vorig-jaar')).includes(`btw open in ${JAAR - 1}`) && (await tekst(page, '#vorig-jaar')).includes('Q4 aangeven'), await tekst(page, '#vorig-jaar'));
  await shot(page, 'vorigjaar-1440');
  await page.click('#vorig-jaar [data-openjaar]');
  await page.waitForFunction(() => document.querySelector('#tbody-omzet').textContent.includes('Opdracht vorig jaar'), { timeout: 5000 });
  gelijk('knop opent vorig jaar', await jaarNu(), JAAR - 1);
  gelijk('adres onthoudt het jaar', new URL(page.url()).search, `?jaar=${JAAR - 1}`);
  is('melding weg in het vorige jaar zelf', await page.$eval('#vorig-jaar', (e) => e.hidden));
  await controleerTarieven(page, JAAR - 1);
  await page.click('.kw [data-status="ingediend"][data-kw="4"]');
  await page.waitForFunction(() => document.querySelector('.kw[aria-label="Kwartaal 4"] .badge').textContent === 'Ingediend', { timeout: 5000 });
  gelijk('status opgeslagen in het vorige jaar', [vorig.aangiften[4]?.ingediend, boek.aangiften[4]?.ingediend].join(), 'true,');
  await page.select('#jaar-select', String(JAAR));
  await page.waitForFunction(() => document.querySelector('#vorig-jaar').textContent.includes('Q4 betalen'), { timeout: 5000 });
  await page.select('#jaar-select', String(JAAR - 1));
  await page.waitForSelector('.kw [data-status="voldaan"][data-kw="4"]');
  await page.click('.kw [data-status="voldaan"][data-kw="4"]');
  await page.waitForFunction(() => document.querySelector('.kw[aria-label="Kwartaal 4"] .badge')?.textContent === 'Voldaan', { timeout: 5000 });
  await page.select('#jaar-select', String(JAAR));
  await page.waitForFunction(() => document.querySelector('#tbody-omzet').textContent.includes('Vellinga'), { timeout: 5000 });
  is('geen melding meer als alles voldaan is', await page.$eval('#vorig-jaar', (e) => e.hidden));
  is('geen JS/console-fouten (vorig jaar)', problemen.length === 0, problemen.join(' | '));
  await page.close();

  const direct = await nieuwePagina(1440, `?jaar=${JAAR - 1}`);
  is('?jaar= opent dat boekjaar', (await tekst(direct.page, '#tbody-omzet')).includes('Opdracht vorig jaar'));
  await direct.page.close();
  const fout = await nieuwePagina(1440, '?jaar=1999');
  gelijk('onbekend jaar valt terug op het lopende jaar', await fout.page.$eval('#jaar-select', (e) => Number(e.value)), JAAR);
  await fout.page.close();
}

// ===== snelknop Bon vanaf het dashboard =====
{
  const { page } = await nieuwePagina(390, '?nieuw=kosten');
  await page.waitForSelector('#form-kosten:not([hidden])', { timeout: 5000 });
  is('bonformulier open op het tabblad Kosten', await page.$eval('#paneel-kosten', (e) => !e.hidden) && await page.evaluate(() => document.activeElement.id) === 'ko-omschrijving');
  await shot(page, 'bon-390');
  const voor = boek.kosten.length;
  await page.type('#ko-omschrijving', 'Testbon');
  await page.type('#ko-netto', '100');
  gelijk('btw automatisch ingevuld', await page.$eval('#ko-btw', (e) => e.value), '21.00');
  await klikOp(page, '#ko-opslaan');
  await page.waitForFunction(() => document.querySelector('#tbody-kosten').textContent.includes('Testbon'), { timeout: 5000 });
  gelijk('bon opgeslagen', boek.kosten.length, voor + 1);
  gelijk('verversen opent het formulier niet opnieuw', new URL(page.url()).searchParams.get('nieuw'), null);
  await page.close();
}

// ===== afdruk: licht, zonder menu =====
{
  const { page } = await nieuwePagina(1440);
  await page.evaluate(() => { window.print = () => {}; });
  await page.click('[data-actie="export-pdf"]');
  await page.emulateMediaType('print');
  const druk = await page.evaluate(() => ({
    menu: getComputedStyle(document.getElementById('zijbalk')).display, marge: getComputedStyle(document.body).paddingLeft,
    achter: getComputedStyle(document.documentElement).backgroundColor, inkt: getComputedStyle(document.body).color,
  }));
  gelijk('afdruk: geen menu, geen menumarge, wit met donkere tekst', JSON.stringify(druk), JSON.stringify({ menu: 'none', marge: '0px', achter: 'rgb(255, 255, 255)', inkt: 'rgb(17, 17, 17)' }));
  if (SHOTS) await page.pdf({ path: path.join(SHOTS, 'afdruk.pdf'), format: 'A4', printBackground: true });
  await shot(page, 'afdruk');
  await page.close();
}

// ===== mobiel =====
{
  const { page, problemen } = await nieuwePagina(390);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  gelijk('mobiel dashboard: geen horizontale overflow', await overflow(), 0);
  await shot(page, 'dashboard-390');
  for (const id of ['winst-overzicht', 'vergelijk-kosten']) {
    const k = await page.$eval('#' + id + ' .scroll', (e) => e.scrollWidth - e.clientWidth);
    is('mobiel ' + id + ': alle kolommen zichtbaar', k <= 0, '(' + k + 'px afgekapt)');
  }
  await klikOp(page, '#tab-kosten');
  gelijk('mobiel kosten: geen horizontale overflow', await overflow(), 0);
  await shot(page, 'kosten-390');
  is('mobiel kosten: omschrijving breekt niet per letter af', await page.$$eval('#tbody-kosten td[data-label=Omschrijving]', (c) => c.every((e) => e.offsetHeight < 90)));
  const ks = await page.$eval('#vergelijk-kosten .scroll', (e) => e.scrollWidth - e.clientWidth);
  is('mobiel vergelijking per onderneming: alle kolommen zichtbaar', ks <= 0, '(' + ks + 'px afgekapt)');
  await klikOp(page, '#paneel-kosten [data-filter="3"]');
  const kq = await page.$eval('#vergelijk-kosten .scroll', (e) => e.scrollWidth - e.clientWidth);
  is('mobiel Q3-filter per onderneming: alle kolommen zichtbaar', kq <= 0, '(' + kq + 'px afgekapt)');
  gelijk('mobiel Q3-filter: geen overflow', await overflow(), 0);
  await klikOp(page, '#paneel-kosten [data-filter="0"]');
  await klikOp(page, '#vergelijk-kosten [data-periode="maand"]');
  gelijk('mobiel vergelijking maand: geen overflow', await overflow(), 0);
  const afgekapt = await page.$eval('#vergelijk-kosten .scroll', (e) => e.scrollWidth - e.clientWidth);
  is('mobiel vergelijking: alle kolommen zichtbaar', afgekapt <= 0, `(${afgekapt}px afgekapt)`);
  await klikOp(page, '#tab-omzet');
  gelijk('mobiel omzet: geen horizontale overflow', await overflow(), 0);
  await shot(page, 'omzet-390');
  await klikOp(page, '#tab-btw');
  gelijk('mobiel btw+export+checklist: geen overflow', await overflow(), 0);
  await shot(page, 'btw-390');
  is('geen CSP-violations (mobiel)', (await page.evaluate(() => window.__csp)).length === 0);
  is('geen JS/console-fouten (mobiel)', problemen.length === 0, problemen.join(' | '));
  await page.close();
}

await browser.close();
console.log(failures.length ? `\n${failures.length} UI-test(s) mislukt` : '✓ boekhouding UI-tests: geen fouten');
process.exit(failures.length ? 1 : 0);
