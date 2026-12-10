// Layers check (see CLAUDE.md "Layers"): opens every full-screen search in the app, scrolls its results and the page
// under it, and fails if any point of the screen belongs to something other than the overlay (or the toast).
// Run: serve the repo (python3 -m http.server 8080), then  node tests/layers.js [http://localhost:8080/]
const { chromium, devices } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:8080/';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 13'] });
  await ctx.route('**/itunes.apple.com/**', (r) => { const cb = new URL(r.request().url()).searchParams.get('callback');
    const res = Array.from({ length: 8 }, (_, i) => ({ trackName: 'שיר ' + i, artistName: 'אמן' }));
    r.fulfill({ status: 200, contentType: 'text/javascript', body: `${cb}(${JSON.stringify({ results: res })})` }); });
  await ctx.route('**/lrclib.net/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE); await p.waitForTimeout(1500);
  await p.evaluate(async () => { const db = await import('./js/db.js'); for (let i = 1; i <= 25; i++) await db.put('songs', { id: 'L' + i, title: 'שיר בדיקה ' + i, artist: 'אמן', sheet: 'x' }); });
  let bad = 0;
  for (const route of ['#/songs', '#/songs?tab=pl', '#/jam', '#/mashup']) {
    await p.goto(BASE + route); await p.waitForTimeout(4500);
    const inputs = await p.$$('.search input');
    for (let k = 0; k < inputs.length; k++) {
      await p.evaluate(() => scrollTo(0, 400));
      const ok = await p.evaluate((k) => { const i = document.querySelectorAll('.search input')[k]; if (!i) return false; i.focus({ preventScroll: true }); return true; }, k);
      if (!ok) continue;
      await p.waitForTimeout(300);
      if (!(await p.$('.search.full'))) continue;
      await p.keyboard.type('שיר'); await p.waitForTimeout(1200);
      for (const step of ['open', 'results scrolled', 'page scrolled']) {
        if (step === 'results scrolled') await p.evaluate(() => { const r = document.querySelector('.search.full .search-results'); if (r) r.scrollTop = 9999; });
        if (step === 'page scrolled') await p.evaluate(() => scrollTo(0, 1200));
        await p.waitForTimeout(250);
        const r = await p.evaluate(() => {
          const s = document.querySelector('.search.full'); const out = [];
          if (typeof s.showPopover === 'function' && !s.matches(':popover-open')) out.push('not in the top layer');
          for (let y = 10; y < innerHeight; y += 30) for (const x of [30, innerWidth / 2, innerWidth - 30]) {
            const e = document.elementFromPoint(x, y); if (e && !e.closest('.search.full, #toast')) out.push(`${Math.round(x)},${y}: ${(e.className || e.tagName).toString().slice(0, 30)}`); }
          return out;
        });
        if (r.length) { bad++; console.log(`✗ ${route} search ${k} (${step}):`, r.slice(0, 4).join(' | ')); }
        else console.log(`✓ ${route} search ${k} (${step})`);
      }
      await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    }
  }
  // pinned to the bottom: under <body>, follows --vvfix, and stays on the bottom while the page scrolls
  await p.goto(BASE + '#/songs'); await p.waitForTimeout(3000);
  const pin = await p.evaluate(async () => {
    const out = [], sel = ['.tabbar', '.scroll-shade', '.rec-strip', '#toast'];
    document.documentElement.style.setProperty('--vvfix', '7px');
    for (const q of sel) { const e = document.querySelector(q); if (!e) continue;
      if (e.parentElement !== document.body) out.push(`${q} is not directly under <body>`);
      if (getComputedStyle(e).position !== 'fixed') out.push(`${q} is not position: fixed`);
      if (!/7px/.test(getComputedStyle(e).translate)) out.push(`${q} does not follow --vvfix`); }
    document.documentElement.style.setProperty('--vvfix', '0px');
    const bar = document.querySelector('.tabbar');
    for (const y of [0, 800, 2000, 0]) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120));
      const d = Math.round(innerHeight - bar.getBoundingClientRect().bottom); if (Math.abs(d) > 1) out.push(`tab bar ${d}px above the bottom at scroll ${y}`); }
    return out;
  });
  if (pin.length) { bad++; console.log('✗ pinned to bottom:', pin.join(' | ')); } else console.log('✓ pinned to bottom (tab bar, toast, strips)');
  if (errs.length) { bad++; console.log('page errors:', errs); }
  await b.close();
  process.exit(bad ? 1 : 0);
})();
