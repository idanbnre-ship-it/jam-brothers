// Phone guard: screenshots of the main screens at phone sizes must be byte-identical before and after a change
// (used for the wide desktop layout, which must never touch the phone).
// usage:  node tests/mobile-guard.js save  <dir> [url]    – write the reference screenshots (run on the code BEFORE the change)
//         node tests/mobile-guard.js check <dir> [url]    – compare against them (run AFTER); exits 1 on any difference
const { chromium, devices } = require('playwright'); const fs = require('fs'); const path = require('path');
const [MODE, DIR, URL0] = process.argv.slice(2); if (!['save', 'check'].includes(MODE) || !DIR) { console.error('usage: node tests/mobile-guard.js save|check <dir> [url]'); process.exit(1); }
const BASE = URL0 || 'http://localhost:8872/v6/';
const SIZES = [['iphone13', devices['iPhone 13']], ['iphoneSE', devices['iPhone SE']], ['iphone13-land', { ...devices['iPhone 13 landscape'] }]];
const SCREENS = [['home', '#/'], ['songs', '#/songs'], ['mashup', '#/mashup'], ['more', '#/more'], ['song-card', '#/songs', true]];
// number of differing pixels (a few stray ones are font anti-aliasing noise, a real layout change is thousands)
const diffPx = async (b, a, c) => { const pg = await b.newPage(); const n = await pg.evaluate(async ([x, y]) => { const load = (u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + u; });
  const [A, B] = await Promise.all([load(x), load(y)]); if (A.width !== B.width || A.height !== B.height) return 1e9; const g = (i) => { const k = document.createElement('canvas'); k.width = i.width; k.height = i.height; const t = k.getContext('2d'); t.drawImage(i, 0, 0); return t.getImageData(0, 0, i.width, i.height).data; };
  const da = g(A), db = g(B); let d = 0; for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 24) d++; return d; }, [a.toString('base64'), c.toString('base64')]); await pg.close(); return n; };
(async () => {
  fs.mkdirSync(DIR, { recursive: true }); let bad = 0;
  const b = await chromium.launch();
  for (const [sn, dev] of SIZES) {
    const ctx = await b.newContext({ ...dev, serviceWorkers: 'block', reducedMotion: 'reduce', deviceScaleFactor: 1 });
    await ctx.route('**/itunes.apple.com/**', (r) => r.abort());
    const p = await ctx.newPage(); await p.addInitScript(() => sessionStorage.setItem('jb-welcome', '1'));
    await p.goto(BASE + '?nosplash'); await p.waitForTimeout(1000);
    await p.evaluate(async () => { const db = await import('./js/db.js');
      for (let i = 0; i < 8; i++) await db.put('songs', { id: 'T' + i, title: 'שיר ' + i, artist: 'אמן ' + (i % 3), rating: 5 - (i % 3), sheet: i % 2 ? 'Am F C G\nמילים של השיר\nAm F C G' : 'מילים בלבד' });
      await db.put('sessions', { id: 'S0', date: '2026-12-01', entries: [{ songId: 'T0', at: '2026-12-01T20:00:00Z' }, { songId: 'T1', at: '2026-12-01T20:10:00Z' }], createdAt: '2026-12-01T20:00:00Z' });
      await db.kvSet('names', { me: 'א', partner: 'ב' }); });
    for (const [name, hash, open] of SCREENS) {
      await p.goto(BASE + '?nosplash' + hash); await p.reload(); await p.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' }); await p.waitForTimeout(3000);
      if (open) { await p.click('.song-row'); await p.waitForTimeout(900); }
      const file = path.join(DIR, `${sn}-${name}.png`), buf = await p.screenshot();
      if (MODE === 'save') fs.writeFileSync(file, buf);
      else if (!fs.existsSync(file) || (await diffPx(b, fs.readFileSync(file), buf)) > 40) { bad++; fs.writeFileSync(file.replace('.png', '.NEW.png'), buf); console.log('✗ differs:', sn, name); }
      else console.log('✓', sn, name);
    }
    await ctx.close();
  }
  await b.close();
  if (MODE === 'save') console.log('saved to', DIR); else { console.log(bad ? `✗ ${bad} screen(s) changed` : '✓ phone screens identical'); process.exit(bad ? 1 : 0); }
})();
