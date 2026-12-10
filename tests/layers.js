// Layers check (see CLAUDE.md "Layers"): opens every full-screen search in the app, scrolls its results and the page
// under it, and fails if any point of the screen belongs to something other than the overlay (or the toast).
// Also checks the frame: the screen itself never scrolls and the tab bar always ends at the bottom.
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
      await p.evaluate(() => document.getElementById('scroller').scrollTo(0, 400));
      const ok = await p.evaluate((k) => { const i = document.querySelectorAll('.search input')[k]; if (!i) return false; i.focus({ preventScroll: true }); return true; }, k);
      if (!ok) continue;
      await p.waitForTimeout(300);
      if (!(await p.$('.search.full'))) continue;
      await p.keyboard.type('שיר'); await p.waitForTimeout(1200);
      for (const step of ['open', 'results scrolled', 'page scrolled']) {
        if (step === 'results scrolled') await p.evaluate(() => { const r = document.querySelector('.search.full .search-results'); if (r) r.scrollTop = 9999; });
        if (step === 'page scrolled') await p.evaluate(() => document.getElementById('scroller').scrollTo(0, 1200));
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
  // the frame: the screen never scrolls; the tab bar is a row of the frame (not fixed) and always ends at the bottom
  for (const route of ['#/', '#/songs', '#/jam', '#/mashup', '#/more']) {
    await p.goto(BASE + route); await p.waitForTimeout(2500);
    const r = await p.evaluate(async () => {
      const out = [], sc = document.getElementById('scroller'), bar = document.querySelector('.tabbar');
      if (!sc || !sc.contains(document.getElementById('view')) || !sc.contains(document.querySelector('.topbar'))) out.push('top bar and screen are not inside #scroller');
      if (getComputedStyle(bar).position === 'fixed') out.push('tab bar is position: fixed');
      if (bar.parentElement !== document.body) out.push('tab bar is not directly under <body>');
      for (const y of [0, 600, 5000, 0]) {
        sc.scrollTo(0, y); window.scrollTo(0, y); await new Promise((z) => setTimeout(z, 150));
        if (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop) out.push(`the screen itself scrolled (${window.scrollY}px)`);
        const d = Math.round(innerHeight - bar.getBoundingClientRect().bottom); if (Math.abs(d) > 1) out.push(`tab bar ${d}px off the bottom`);
      }
      return [...new Set(out)];
    });
    if (r.length) { bad++; console.log(`✗ frame ${route}:`, r.join(' | ')); } else console.log(`✓ frame ${route}`);
  }
  if (errs.length) { bad++; console.log('page errors:', errs); }
  await b.close();
  process.exit(bad ? 1 : 0);
})();
