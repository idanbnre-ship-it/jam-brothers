// The two big moments of a jam:
//   countdown() – after "התחל ג׳אם": 3, 2, 1, stage lights, "יאללה!" (~2.3s, tap to skip).
//   wrapped(id) – after closing a jam: the evening in colorful cards with running numbers,
//                 savable as an image to send to the group.
// Neither blocks anything: the screen underneath is already updated while they play.
import * as db from './db.js';
import { esc, fmtDate } from './ui.js';

const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function countdown() {
  if (reduce()) return Promise.resolve();
  return new Promise((resolve) => {
    const o = document.createElement('div');
    o.className = 'cd';
    o.setAttribute('role', 'status');
    o.innerHTML = `<span class="cd-beam l"></span><span class="cd-beam r"></span><div class="cd-num" aria-live="assertive"></div><div class="cd-skip">הקישו לדילוג</div>`;
    document.body.appendChild(o);
    const num = o.querySelector('.cd-num');
    const steps = ['3', '2', '1', 'יאללה!'];
    let i = 0, t = 0, over = false;
    const end = () => {
      if (over) return; over = true; clearTimeout(t);
      o.classList.add('out');
      setTimeout(() => { o.remove(); resolve(); }, 260);
    };
    const step = () => {
      if (i >= steps.length) { t = setTimeout(end, 650); return; }
      num.textContent = steps[i];
      num.classList.toggle('go', i === steps.length - 1);
      if (i === steps.length - 1) { o.classList.add('lit'); navigator.vibrate?.([20, 40, 60]); } else navigator.vibrate?.(10);
      num.classList.remove('pop'); void num.offsetWidth; num.classList.add('pop');
      i++;
      t = setTimeout(step, i === steps.length ? 700 : 520);
    };
    o.addEventListener('click', end);
    requestAnimationFrame(step);
  });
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
  const mins = start ? Math.max(0, Math.round((Date.now() - new Date(start)) / 60000)) : 0;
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
