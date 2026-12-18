// 📊 Home statistics: three colourful numbers (like the jam summary), a pie that builds itself with a menu that changes
// what it shows (Israeli vs foreign / by artist / by style), and the most played artist and song.
import { esc, songArt } from './ui.js';
import { artistPic } from './artists.js';
import { genreFor } from './store.js';
import { K } from './config.js';
import { ic } from './icons.js';
const foldOpen = () => { try { return localStorage.getItem(K('homeFold:stats')) !== '0'; } catch { return true; } };

const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const C = 2 * Math.PI * 44;
const PAL = ['var(--accent)', 'var(--accent2)', 'var(--coral)', 'var(--good)', 'var(--s-dim)'];
const MODES = [['lang', 'ישראלי מול לועזי'], ['artist', 'לפי אמנים'], ['style', 'לפי סגנון']];
const MODE_KEY = K('statsMode');
const GENRE_HE = { Pop: 'פופ', Rock: 'רוק', 'Hip-Hop/Rap': 'היפ הופ', Electronic: 'אלקטרוני', Dance: 'דאנס', Jazz: 'ג׳אז', Classical: 'קלאסי', Country: 'קאנטרי', 'R&B/Soul': 'סול ו־R&B', Alternative: 'אלטרנטיבי', 'Singer/Songwriter': 'זמר־יוצר', Reggae: 'רגאיי', Latin: 'לטיני', Folk: 'פולק', Blues: 'בלוז', Metal: 'מטאל', Soundtrack: 'פס קול', World: 'עולמי', 'Hard Rock': 'הארד רוק', 'Indie Pop': 'אינדי פופ' };

function data(st) {
  const played = st.rows.filter((r) => r.plays);
  const mins = st.sessions.map((s) => (s.startedAt && s.endedAt ? Math.round((new Date(s.endedAt) - new Date(s.startedAt)) / 60000) : 0)).filter((m) => m > 0 && m < 24 * 60);
  const byArtist = new Map();
  for (const r of played) { const a = (r.song.artist || '').trim(); if (a) byArtist.set(a, (byArtist.get(a) || 0) + r.plays); }
  return {
    played, plays: played.reduce((a, r) => a + r.plays, 0), longest: mins.length ? Math.max(...mins) : 0, byArtist,
    topArtist: [...byArtist].sort((a, b) => b[1] - a[1])[0],
    topSong: played.slice().sort((a, b) => b.plays - a.plays || (b.song.rating || 0) - (a.song.rating || 0))[0],
  };
}

/** the pie's slices for one mode: [{ label, value }] (value = times played) */
function slices(mode, d) {
  const top = (map, n) => { const all = [...map].sort((a, b) => b[1] - a[1]); const rest = all.slice(n).reduce((a, [, v]) => a + v, 0);
    return [...all.slice(0, n).map(([label, value]) => ({ label, value })), ...(rest ? [{ label: 'אחרים', value: rest }] : [])]; };
  if (mode === 'artist') return top(d.byArtist, 4);
  if (mode === 'style') {
    const g = new Map(); let none = 0;
    for (const r of d.played) { if (r.song.genre) g.set(GENRE_HE[r.song.genre] || r.song.genre, (g.get(GENRE_HE[r.song.genre] || r.song.genre) || 0) + r.plays); else none += r.plays; }
    return [...top(g, 4), ...(none ? [{ label: 'לא ידוע', value: none }] : [])];
  }
  const he = d.played.filter((r) => r.song.lang === 'he').reduce((a, r) => a + r.plays, 0);
  return [{ label: 'ישראלי', value: he }, { label: 'לועזי', value: d.plays - he }].filter((x) => x.value);
}

function pieHTML(sl) {
  const total = sl.reduce((a, x) => a + x.value, 0) || 1; let off = 0;
  const circles = sl.map((x, i) => { const len = Math.max(0, x.value / total * C - (sl.length > 1 ? 3 : 0)), o = off; off += x.value / total * C;
    return `<circle data-i="${i}" cx="66" cy="66" r="44" stroke="${PAL[i % PAL.length]}" data-len="${len}" stroke-dasharray="0 ${C}" stroke-dashoffset="${-o}" style="transition-delay:${i * .2}s"/>`; }).join('');
  return `<div class="st-pie"><svg viewBox="0 0 132 132" aria-hidden="true">${circles}</svg><div class="st-pie-c"><b>${total}</b><small>ניגונים</small></div></div>
    <div class="st-lg">${sl.map((x, i) => `<button type="button" class="st-li" data-i="${i}"><i style="background:${PAL[i % PAL.length]}"></i><span>${esc(x.label)}</span><b>${Math.round(x.value / total * 100)}%</b></button>`).join('')}</div>`;
}

export function statsHTML(st) {
  const d = data(st);
  if (!d.plays) return '';
  const n = (c, v, l) => `<div class="wr-card ${c}"><b data-n="${v}">${reduce() ? v : 0}</b><span>${l}</span></div>`;
  const mode = (() => { try { return localStorage.getItem(MODE_KEY); } catch { return null; } })();
  const cur = MODES.some(([k]) => k === mode) ? mode : 'lang';
  const ts = d.topSong?.song;
  return `<section class="tp-strip home-top home-fold home-stats${foldOpen() ? '' : ' closed'}" data-stats data-smode="${cur}"><div class="tp-hd"><b>הסטטיסטיקה שלכם</b><button type="button" class="tl-chv" data-fold="stats" aria-expanded="${foldOpen()}" aria-label="קיפול האזור">${ic('arrow-down-01')}</button></div>
    <div class="tl-body"><div>
    <div class="st-nums">${n('c1', st.songs.length, 'שירים במאגר')}${n('c2', st.sessions.length, st.sessions.length === 1 ? 'ג׳אם נוגן' : 'ג׳אמים נוגנו')}${d.longest ? n('c3', d.longest, 'דקות בג׳אם הכי ארוך') : n('c3', d.plays, 'ניגונים בסך הכל')}</div>
    <div class="st-card"><div class="st-top"><b>מה ניגנו</b><span class="sm-dd" data-st-dd><button type="button" class="btn small" data-dd aria-haspopup="menu"><span data-st-label>${MODES.find(([k]) => k === cur)[1]}</span> <i class="sm-car">▾</i></button>
      <span class="sm-menu end" role="menu">${MODES.map(([k, l]) => `<button type="button" role="menuitemradio" aria-checked="${k === cur}" data-mode="${k}"><i class="sm-ck"></i>${l}</button>`).join('')}</span></span></div>
      <div class="st-body" data-st-body></div></div>
    <div class="st-two">
      <div class="st-tile"><span class="st-av" data-st-av="${esc(d.topArtist?.[0] || '')}">${esc([...(d.topArtist?.[0] || '?')][0])}</span><small>הזמר הכי מנוגן</small><b>${esc(d.topArtist?.[0] || '–')}</b><em>${d.topArtist?.[1] || 0} ניגונים</em></div>
      <button type="button" class="st-tile" data-song="${ts.id}">${songArt(ts, 'lg')}<small>השיר הכי מנוגן</small><b>${esc(ts.title)}</b><em>${d.topSong.plays} ניגונים</em></button>
    </div>
    </div></div></section>`;
}

/** wires the section: numbers and pie run when it scrolls into view, the menu changes the pie, tapping a slice shows its count */
export function mountStats(sec, st) {
  if (!sec) return () => {};
  const d = data(st), body = sec.querySelector('[data-st-body]'), label = sec.querySelector('[data-st-label]');
  let mode = sec.dataset.smode, sl = [], seen = false, gen = 0;
  const grow = () => body.querySelectorAll('.st-pie circle').forEach((c) => { c.style.strokeDasharray = `${c.dataset.len} ${C}`; });
  const draw = (animate = true) => {
    body.innerHTML = pieHTML(sl);
    if (!animate || reduce()) { body.querySelectorAll('.st-pie circle').forEach((c) => { c.style.transition = 'none'; }); grow(); } else requestAnimationFrame(() => requestAnimationFrame(grow));
  };
  const show = async () => {
    const my = ++gen; sl = slices(mode, d);
    if (mode === 'style') { // styles come from a lookup, once per song; the pie fills in when they arrive
      const need = d.played.filter((r) => !r.song.genre).map((r) => r.song).slice(0, 24);
      if (need.length) {
        body.innerHTML = '<p class="st-msg">מזהה סגנונות…</p>';
        for (let i = 0; i < need.length; i += 3) { await Promise.all(need.slice(i, i + 3).map(async (s) => { const g = await genreFor(s); if (g) s.genre = g; })); if (my !== gen) return; }
        sl = slices(mode, d);
      }
      if (!sl.some((x) => x.label !== 'לא ידוע')) { body.innerHTML = '<p class="st-msg">לא הצלחנו לזהות סגנונות כרגע. נסו שוב כשיש חיבור.</p>'; return; }
    }
    if (my === gen) draw(true);
  };
  let ready = false; // the section came into view; the run waits while it is folded
  const run = () => {
    if (seen || sec.classList.contains('closed')) return; seen = true; sec.classList.add('in');
    sec.querySelectorAll('.st-nums b').forEach((b, i) => {
      const to = +b.dataset.n; if (reduce()) { b.textContent = to; return; }
      const t0 = performance.now() + 250 + i * 160;
      const tick = (t) => { const p = Math.min(1, Math.max(0, (t - t0) / 800)); b.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    show();
  };
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); ready = true; run(); } }, { threshold: 0.35 });
  io.observe(sec);
  sec.addEventListener('fold-open', () => { if (ready) run(); });
  // photo of the artist, when one is found (the letter stays otherwise)
  const av = sec.querySelector('[data-st-av]');
  if (av?.dataset.stAv) artistPic(av.dataset.stAv).then((url) => { if (!url || !av.isConnected) return; const img = new Image(); img.alt = ''; img.onload = () => { if (av.isConnected) av.replaceChildren(img); }; img.src = url; });
  const dd = sec.querySelector('[data-st-dd]');
  const onDoc = (e) => { if (!dd.contains(e.target)) dd.classList.remove('open'); };
  document.addEventListener('click', onDoc);
  sec.addEventListener('click', (e) => {
    if (e.target.closest('[data-dd]')) { dd.classList.toggle('open'); return; }
    const m = e.target.closest(".sm-menu [data-mode]");
    if (m) {
      mode = m.dataset.mode; dd.classList.remove('open');
      dd.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-checked', b === m));
      label.textContent = m.textContent; try { localStorage.setItem(MODE_KEY, mode); } catch { /* */ }
      show(); return;
    }
    const x = e.target.closest('.st-li, .st-pie circle'); // a tap on a slice (or its row) shows its count in the middle
    if (x && sl[+x.dataset.i]) { const c = body.querySelector('.st-pie-c'), i = +x.dataset.i, on = c.dataset.i === String(i);
      body.querySelectorAll('.st-li').forEach((b) => b.classList.toggle('on', !on && +b.dataset.i === i));
      c.dataset.i = on ? '' : i; c.innerHTML = on ? `<b>${sl.reduce((a, y) => a + y.value, 0)}</b><small>ניגונים</small>` : `<b>${sl[i].value}</b><small>${esc(sl[i].label)}</small>`; }
  });
  return () => { io.disconnect(); document.removeEventListener('click', onDoc); };
}
