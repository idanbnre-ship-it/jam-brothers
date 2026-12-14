// The two big moments of a jam:
//   jamShow() – after "התחל ג׳אם": intro, stage lights, the screen fades, 3, 2, 1, "מ-ת-ח-י-ל-י-ם!" + confetti (tap to skip).
//   wrapped(id) – after closing a jam: the evening in colorful cards with running numbers,
//                 savable as an image to send to the group.
// Neither blocks anything: the screen underneath is already updated while they play.
import * as db from './db.js';
import { esc, fmtDate } from './ui.js';

const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Old entry point (e.g. starting a planned jam from "עוד"): the same show, without fading a screen. */
export function countdown() { return jamShow({}); }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The "let's go" moment after starting a jam:
 *   intro (high five, or song covers flying from the chip into the queue)
 *   → stage lights start moving, slowly, from where the background beams rest (1s before the screen is empty)
 *   → the brothers fade out, then the rest of the screen
 *   → 3, 2, 1 → "מ-ת-ח-י-ל-י-ם!" (spelled, then joined) + a confetti burst from the middle of the screen
 * Resolves when the caller should draw the live jam screen; then call showIn(view).
 * The lights then glide back to rest and fade into the static background by themselves. Tap to skip.
 *   opts: { view, from: element the covers fly from, count, sub: line under "מתחילים!" }
 */
export function jamShow({ view = null, from = null, count = 8, sub = '' } = {}) {
  if (reduce()) return Promise.resolve();
  return new Promise((resolve) => {
    const o = document.createElement('div');
    o.className = 'jshow'; // not "show": #toast uses that class
    o.setAttribute('role', 'status');
    o.innerHTML = `<span class="show-beam a"></span><span class="show-beam b"></span><span class="show-beam c"></span>
      <canvas class="show-conf"></canvas><div class="show-cd"><b class="show-num" aria-live="assertive"></b><b class="show-word" aria-label="מתחילים!"></b><small class="show-sub"></small></div><div class="cd-skip">הקישו לדילוג</div>`;
    document.body.appendChild(o);
    const num = o.querySelector('.show-num'), subEl = o.querySelector('.show-sub'), beams = [...o.querySelectorAll('.show-beam')];
    const start = view?.querySelector('.jam-start');
    const timers = [];
    let over = false, raf = 0;
    const at = (ms, f) => timers.push(setTimeout(() => !over && f(), ms));
    const finish = () => {
      if (over) return; over = true;
      timers.forEach(clearTimeout);
      o.classList.add('done'); // stop catching taps, hide the skip hint
      o.querySelectorAll('.show-fly, .show-stack').forEach((x) => x.remove());
      o.querySelector('.show-cd').classList.add('out');
      // freeze each beam where it is, then glide back to its resting angle and fade into the background
      beams.forEach((x) => { x.style.transform = getComputedStyle(x).transform; x.classList.add('settle'); });
      void o.offsetWidth; o.classList.remove('lit');
      beams.forEach((x) => { x.style.transform = ''; x.style.opacity = '0'; });
      setTimeout(() => { cancelAnimationFrame(raf); o.remove(); }, 2200);
      resolve();
    };
    o.addEventListener('click', finish);
    const show = (txt, yl) => { num.className = 'show-num'; void num.offsetWidth; num.textContent = txt; num.classList.add('pop'); if (yl) num.classList.add('yl'); };

    let t = 0;
    if (from) { flyCovers(o, from, count); t = 1150; }
    else if (start) { start.classList.add('hf'); navigator.vibrate?.([0, 180, 30]); t = 650; } // the hop and the notes, then fade
    const fadeEnd = t + 950;
    at(Math.max(0, fadeEnd - 1000), () => o.classList.add('lit'));
    if (view) {
      at(t, () => view.classList.add('show-f1'));
      // from the start screen everything fades out together; with flying covers, the rest follows the brothers
      at(from ? t + 450 : t, () => { view.classList.add('show-f2'); o.querySelectorAll('.show-fly').forEach((x) => { x.style.opacity = '0'; }); o.querySelector('.show-stack')?.classList.add('out'); });
    }
    t = fadeEnd + 250;
    at(t, () => { show('3'); navigator.vibrate?.(10); });
    at(t += 750, () => { show('2'); navigator.vibrate?.(10); });
    at(t += 750, () => { show('1'); navigator.vibrate?.(10); });
    // "מ-ת-ח-י-ל-י-ם!": letters rise in from the right with dashes between, then the dashes close up and the word grows
    const word = o.querySelector('.show-word');
    at(t += 750, () => {
      num.className = 'show-num'; num.textContent = '';
      const L = [...'מתחילים!'];
      word.innerHTML = L.map((c, i) => `<span style="animation-delay:${i * 110}ms">${c}</span>` + (i < L.length - 2 ? `<span class="d" style="animation-delay:${i * 110 + 55}ms">-</span>` : '')).join('');
      word.classList.add('go');
    });
    at(t += 780, () => { word.classList.add('join'); navigator.vibrate?.(10); });
    at(t += 450, () => { word.classList.add('beat'); if (sub) { subEl.textContent = sub; subEl.classList.add('on'); } navigator.vibrate?.([20, 40, 60]); raf = confetti(o.querySelector('.show-conf')); });
    at(t + 1000, finish);
  });
}

/** After drawing the live screen: bring the content back in, gently. */
export function showIn(view) {
  if (!view) return;
  view.classList.remove('show-f1', 'show-f2');
  if (reduce()) return;
  view.classList.add('show-in');
  setTimeout(() => view.classList.remove('show-in'), 700);
}

function flyCovers(o, from, count) {
  const r = from.getBoundingClientRect(), n = Math.max(1, Math.min(count, 8));
  const cols = ['#7c3aed', '#c2417a', '#f59e0b', '#0ea5e9', '#22c55e', '#ff7a66', '#a78bfa', '#eab308'];
  const tx = innerWidth / 2 - 22, ty = innerHeight * .38 - 22, x0 = r.left + r.width / 2 - 22, y0 = r.top - 8;
  for (let i = 0; i < n; i++) {
    const f = document.createElement('span');
    f.className = 'show-fly';
    f.style.cssText = `left:${x0}px;top:${y0}px;background:linear-gradient(135deg,${cols[i]},#1a1030)`;
    o.appendChild(f);
    setTimeout(() => { f.style.transform = `translate(${tx - x0 + (i - n / 2) * 2}px, ${ty - y0 - i * 2}px) rotate(${(i - n / 2) * 4}deg)`; }, 40 + i * 70);
  }
  const st = document.createElement('span');
  st.className = 'show-stack';
  st.style.cssText = `left:${innerWidth / 2 + 4}px;top:${innerHeight * .38 - 52}px`;
  st.textContent = count;
  o.appendChild(st);
  setTimeout(() => st.classList.add('on'), 650);
}

/** The jam-opening confetti on its own: a full-screen canvas over everything, gone after the burst. */
export function burst() {
  if (reduce()) return;
  const cv = document.createElement('canvas');
  cv.className = 'show-conf burst-conf';
  document.body.appendChild(cv);
  confetti(cv);
  setTimeout(() => cv.remove(), 2300);
}

/** A burst from the middle of the screen, in every direction, then gravity. Returns the rAF id. */
function confetti(cv) {
  const d = Math.min(2, devicePixelRatio || 1), w = innerWidth, h = innerHeight;
  cv.width = w * d; cv.height = h * d;
  const c = cv.getContext('2d'); c.scale(d, d);
  const cols = ['#f59e0b', '#ff7a66', '#a78bfa', '#fde68a', '#ffffff'], cx = w / 2, cy = h / 2;
  const P = Array.from({ length: 160 }, () => { const a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 12;
    return { x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, w: 5 + Math.random() * 6, h: 3 + Math.random() * 4, r: Math.random() * 6, vr: (Math.random() - .5) * .5, c: cols[(Math.random() * cols.length) | 0] }; });
  const t0 = performance.now();
  let id = 0;
  const tick = (t) => {
    const k = (t - t0) / 2000;
    c.clearRect(0, 0, w, h);
    for (const p of P) { p.vx *= .955; p.vy = p.vy * .955 + .18; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      c.save(); c.globalAlpha = Math.max(0, 1 - k * k); c.translate(p.x, p.y); c.rotate(p.r); c.fillStyle = p.c; c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); c.restore(); }
    if (k < 1) id = requestAnimationFrame(tick); else c.clearRect(0, 0, w, h);
  };
  id = requestAnimationFrame(tick);
  return id;
}

/* ---------- wrapped ---------- */
const weekKey = (iso) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - d.getDay()); return d.toISOString().slice(0, 10); };

/** consecutive weeks (Sun–Sat) with at least one jam, ending at the given date's week */
export function streakWeeks(dates, upTo) {
  const weeks = new Set(dates.filter(Boolean).map(weekKey));
  let n = 0;
  const d = new Date(weekKey(upTo) + 'T12:00:00');
  while (weeks.has(d.toISOString().slice(0, 10))) { n++; d.setDate(d.getDate() - 7); }
  return n;
}

async function stats(id) {
  const ses = await db.get('sessions', id);
  if (!ses) return null;
  const [all, songs, media] = await Promise.all([db.getAll('sessions'), db.getAll('songs'), db.getAll('media')]);
  const byId = new Map(songs.map((s) => [s.id, s]));
  const earlier = new Set(all.filter((x) => x.id !== id && (x.date || '') <= (ses.date || '')).flatMap((x) => (x.entries || []).map((e) => e.songId)));
  const ids = (ses.entries || []).map((e) => e.songId);
  const fresh = [...new Set(ids)].filter((s) => !earlier.has(s)).length;
  const ats = (ses.entries || []).map((e) => e.at).filter(Boolean).sort();
  const start = ses.startedAt || ats[0];
  // a past jam ends at its end time (or its last song), not now
  const today = new Date().toISOString().slice(0, 10);
  const end = ses.endedAt || ((ses.date || today) < today ? ats[ats.length - 1] : null) || new Date().toISOString();
  const mins = start ? Math.max(0, Math.round((new Date(end) - new Date(start)) / 60000)) : 0;
  const recs = media.filter((m) => m.sessionId === id && m.type === 'audio').length;
  const tonight = ids.map((s) => byId.get(s)).filter(Boolean);
  const star = tonight.slice().sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0))[0];
  return {
    date: ses.date, songs: ids.length, mins, fresh, recs,
    streak: streakWeeks(all.map((x) => x.date), ses.date || new Date().toISOString().slice(0, 10)),
    star: star ? { title: star.title, artist: star.artist } : null,
  };
}

const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : String(m));
const durLabel = (m) => (m >= 60 ? 'שעות ניגון' : 'דקות ניגון');

function cards(s) {
  return [
    { n: s.songs, l: s.songs === 1 ? 'שיר הערב' : 'שירים הערב', c: 'c1' },
    { n: s.mins, l: durLabel(s.mins), c: 'c2', fmt: dur },
    { n: s.streak, l: s.streak === 1 ? 'שבוע ראשון ברצף' : 'שבועות ברצף', c: 'c3', fire: s.streak > 1 },
    { n: s.fresh, l: s.fresh === 1 ? 'שיר חדש לרפרטואר' : 'שירים חדשים לרפרטואר', c: 'c4' },
    ...(s.recs ? [{ n: s.recs, l: s.recs === 1 ? 'הקלטה' : 'הקלטות', c: 'c5' }] : []),
  ];
}

/** a small summary strip for a saved jam's page; a tap opens the full summary */
export async function summaryStrip(id) {
  const s = await stats(id);
  if (!s || !s.songs) return '';
  const short = { c1: s.songs === 1 ? 'שיר' : 'שירים', c2: s.mins >= 60 ? 'שעות' : 'דקות', c3: 'ברצף 🔥', c4: s.fresh === 1 ? 'חדש' : 'חדשים', c5: s.recs === 1 ? 'הקלטה' : 'הקלטות' };
  const cs = cards(s).filter((c) => c.n > 0 && c.c !== 'c3').map((c) => ({ ...c, l: short[c.c] }));
  return `<button type="button" class="ses-sum" data-wrapped aria-label="לסיכום המלא">
    <span class="ss-hd"><b>✨ סיכום הערב</b>${s.star ? `<small>השיר של הערב: <bdi>${esc(s.star.title)}</bdi></small>` : ''}</span>
    <span class="ss-row">${cs.map((c) => `<span class="ss-t ${c.c}"><b>${(c.fmt || String)(c.n)}</b><small>${esc(c.l)}</small></span>`).join('')}</span></button>`;
}

export async function wrapped(id) {
  const s = await stats(id);
  if (!s || !s.songs) return;
  const cs = cards(s);
  const o = document.createElement('div');
  o.className = 'wr';
  o.innerHTML = `<div class="wr-in">
    <div class="wr-head"><small>${esc(fmtDate(s.date))}</small><h2>איזה ערב!</h2></div>
    <div class="wr-grid">${cs.map((c, i) => `<div class="wr-card ${c.c}" style="--i:${i}"><b data-n="${c.n}">0</b><span>${esc(c.l)}${c.fire ? ' 🔥' : ''}</span></div>`).join('')}</div>
    ${s.star ? `<div class="wr-star" style="--i:${cs.length}"><small>השיר של הערב</small><b>${esc(s.star.title)}</b><span>${esc(s.star.artist || '')}</span></div>` : ''}
    <div class="wr-actions"><button class="btn primary big" data-wr-save>📤 שמירה כתמונה</button><button class="btn big" data-wr-close>סגירה</button></div>
  </div>`;
  document.body.appendChild(o);
  document.body.classList.add('wr-open');
  const close = () => { o.classList.add('out'); document.body.classList.remove('wr-open'); setTimeout(() => o.remove(), 250); };
  o.addEventListener('click', (e) => {
    if (e.target.closest('[data-wr-close]') || e.target === o) close();
    if (e.target.closest('[data-wr-save]')) saveImage(s, cs).catch((err) => console.warn(err));
  });
  window.addEventListener('hashchange', close, { once: true });
  // numbers run up as each card lands
  o.querySelectorAll('.wr-card b').forEach((b, i) => {
    const to = +b.dataset.n, fmt = cs[i].fmt || String;
    if (reduce()) { b.textContent = fmt(to); return; }
    const t0 = performance.now() + 250 + i * 160, len = 700;
    const tick = (t) => {
      const p = Math.min(1, Math.max(0, (t - t0) / len));
      b.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/** draws the summary on a canvas and shares it (Save to Photos / WhatsApp) or downloads it */
async function saveImage(s, cs) {
  const W = 1080, H = 1350, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  try { await document.fonts?.ready; } catch { /* */ }
  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#2a1650'); g.addColorStop(1, '#140c1f');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // stage light
  const r = x.createRadialGradient(W * 0.75, -100, 50, W * 0.75, -100, 900);
  r.addColorStop(0, 'rgba(245,158,11,.35)'); r.addColorStop(1, 'rgba(245,158,11,0)');
  x.fillStyle = r; x.fillRect(0, 0, W, H);
  x.direction = 'rtl'; x.textAlign = 'right';
  const F = (w, px) => `${w} ${px}px Rubik, system-ui, sans-serif`;
  x.fillStyle = '#b3a6d1'; x.font = F(500, 38); x.fillText('ג׳אם אחים · ' + fmtDate(s.date), W - 80, 130);
  x.fillStyle = '#fff'; x.font = F(800, 96); x.fillText('איזה ערב!', W - 80, 240);
  const cols = [['#f59e0b', '#1b1200'], ['#a78bfa', '#140c1f'], ['#ff5d8f', '#fff'], ['#34d399', '#06281d'], ['#38bdf8', '#06202d']];
  const cw = (W - 160 - 40) / 2, ch = 250;
  cs.slice(0, 4).forEach((cd, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const cx = W - 80 - cw - col * (cw + 40), cy = 320 + row * (ch + 40);
    x.fillStyle = cols[i][0];
    x.beginPath(); x.roundRect(cx, cy, cw, ch, 36); x.fill();
    x.fillStyle = cols[i][1];
    x.font = F(800, 120); x.fillText((cd.fmt || String)(cd.n), cx + cw - 40, cy + 145);
    x.font = F(600, 38); x.fillText(cd.l, cx + cw - 40, cy + 210);
  });
  if (s.star) {
    const y = 320 + 2 * (ch + 40) + 20;
    x.fillStyle = 'rgba(255,255,255,.08)'; x.beginPath(); x.roundRect(80, y, W - 160, 220, 36); x.fill();
    x.fillStyle = '#fbbf24'; x.font = F(600, 36); x.fillText('השיר של הערב', W - 120, y + 70);
    x.fillStyle = '#fff'; x.font = F(800, 64); x.fillText(s.star.title.slice(0, 26), W - 120, y + 145);
    x.fillStyle = '#b3a6d1'; x.font = F(500, 36); x.fillText((s.star.artist || '').slice(0, 40), W - 120, y + 195);
  }
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  const file = new File([blob], `jam-${s.date || 'tonight'}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'הג׳אם של הערב' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
