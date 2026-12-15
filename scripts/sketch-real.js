// Capture the REAL latest home screen for sketches (artifacts), so a mock never shows something the app doesn't have.
// usage: scripts/serve-local.sh && node scripts/sketch-real.js <outdir>      (needs playwright; serves http://localhost:8872/stage/)
// writes <outdir>/real.json = { css, body }: the app's own styles.css + stage.css scoped to a shadow root (:root/html -> :host,
// body -> .jb-body), the rendered home screen markup (top bar, hero, sections, tab bar) with sample songs, and `icons`:
// every icon of the app's own set as ready SVG markup ({ 'sparkles': '<svg…>', … }), so a sketch never draws its own icons.
// In the artifact: fetch('real.json'), put `body` inside <div class="jb-body" data-tab="home"> in a shadow root that adopts `css`,
// then change only the part being proposed. Re-run it after every deploy, never reuse an old real.json.
const { chromium } = require('playwright'); const fs = require('fs');
const OUT = process.argv[2]; if (!OUT) { console.error('usage: node scripts/sketch-real.js <outdir>'); process.exit(1); }
const BASE = 'http://localhost:8872/stage/';
const covers = [['ת','#7c4ddb','#c2417a'],['ה','#2b2b2b','#8a8a8a'],['E','#1d3b2a','#d9b85c'],['R','#8a2a2a','#e0b090'],['F','#2a4d8a','#e09a5a'],['W','#3a5a3a','#b0b890'],['H','#243049','#9fb4d4'],['Y','#5a3a22','#e0c9a0'],['L','#333333','#aaaaaa'],['א','#7a4a1a','#f0c070']];
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 620 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.route('**/itunes.apple.com/**', (r) => r.abort());
  const p = await ctx.newPage(); await p.addInitScript(() => sessionStorage.setItem('jb-welcome', '1'));
  await p.goto(BASE + '?nosplash'); await p.waitForTimeout(1500);
  await p.evaluate(async (covers) => { const db = await import('./js/db.js');
    const T = [['תמיד אהבה','עברי לידר'],['הימים שלנו','היהודים'],['Englishman In NY','Sting'],['Riptide','Vance Joy'],['Fast Car','Tracy Chapman'],['Wonderwall','Oasis'],['Hallelujah','Jeff Buckley'],['Yesterday','The Beatles'],['Let It Be','The Beatles'],['אהבה ראשונה','אריק איינשטיין']];
    const art = (i) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${covers[i][1]}"/><stop offset="1" stop-color="${covers[i][2]}"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><text x="50" y="66" font-size="46" font-family="Rubik,Arial" font-weight="800" fill="rgba(255,255,255,.85)" text-anchor="middle">${covers[i][0]}</text></svg>`);
    for (let i = 0; i < 10; i++) await db.put('songs', { id: 'T' + i, title: T[i][0], artist: T[i][1], rating: 5, sheet: 'x', artwork: art(i) });
    const plays = [5,4,4,3,3,3,2,2,2,1], entries = [];
    plays.forEach((n, i) => { for (let k = 0; k < n; k++) entries.push({ songId: 'T' + i, at: new Date().toISOString() }); });
    for (let s = 0; s < 3; s++) await db.put('sessions', { id: 'S' + s, date: '2026-12-0' + (s + 1), location: '', notes: '', entries: entries.filter((_, i) => i % 3 === s), createdAt: new Date().toISOString() });
    await db.kvSet('names', { me: 'עידן', partner: 'אסף' });
    await db.kvSet('homePicks', ['T0','T1','T2','T3','T4','T5','T6','T7']); }, covers);
  await p.reload(); await p.waitForTimeout(3000);
  let body = await p.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('script,#splash,#modal-root,#toast,.pk-host').forEach((n) => n.remove()); return c.innerHTML; });
  body = body.replace(/\s(src|href)="(?!data:|#)[^"]*"/g, ' ');
  let css = (await Promise.all(['styles.css', 'stage.css'].map((f) => fetch(BASE + f).then((r) => r.text())))).join('\n');
  css = css.replace(/:root/g, ':host').replace(/(?<![\w-])html(?![\w-])/g, ':host').replace(/(?<![\w.#-])body(?![\w-])/g, '.jb-body')
    .replace(/@import[^;]+;/g, '').replace(/@font-face\s*\{[^}]*\}/g, '');
  const icons = await p.evaluate(async () => { const { ic } = await import('./js/icons.js'); const H = (await import('./js/vendor/huge-static.js')).default; return Object.fromEntries(Object.keys(H).map((k) => [k, ic(k)])); });
  fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(OUT + '/real.json', JSON.stringify({ css, body, icons }));
  console.log('wrote', OUT + '/real.json', css.length, body.length); await b.close();
})();
