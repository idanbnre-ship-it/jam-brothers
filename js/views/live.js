// Guest screen of a live jam link (#/live?c=CODE): the song being played right now, lyrics & chords,
// and it moves on by itself when the host moves to the next song. Read-only; font size and key are the guest's own.
import { follow } from '../live.js';
import { renderSheet } from '../sheet.js';
import { esc } from '../ui.js';
import { holdAwake, releaseAwake } from '../wake.js';
import { K } from '../config.js';

const FONT = K('liveFont');

export function renderLive(el, _p, query) {
  const code = (query.get('c') || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  let font = 22; try { font = +localStorage.getItem(FONT) || 22; } catch { /* */ }
  let my = 0, cur = null;

  const ov = document.createElement('div');
  ov.className = 'play-mode live-view';
  ov.innerHTML = `
    <div class="pm-top"><a class="pm-btn lv-x" href="#/" aria-label="יציאה">✕</a>
      <div class="grow pm-title"><span class="lv-state" data-state><i></i>מתחבר לג׳אם…</span><b data-t>מילים לכולם</b><span data-a></span></div>
      <button class="pm-btn" data-tdown aria-label="טון למטה">♭</button><span class="pm-val" data-tval>0</span><button class="pm-btn" data-tup aria-label="טון למעלה">♯</button>
    </div>
    <div class="pm-scroll" data-scroll><div class="sheet pm-sheet" data-sheet></div><div style="height:40vh"></div></div>
    <div class="pm-bar lv-bar"><button class="pm-btn" data-fdown>A−</button><button class="pm-btn" data-fup>A+</button><button type="button" class="grow lv-next" data-next hidden></button></div>
    <div class="lv-qs" data-qs aria-hidden="true"><button type="button" class="lv-grab" data-qclose aria-label="סגירת התור"><i></i></button>
      <div class="lv-qh"><b>בתור עכשיו</b><small>מתעדכן לבד</small></div><div class="lv-ql" data-ql></div></div>`;
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const $ = (s) => ov.querySelector(s);
  holdAwake('live');

  const msg = (big, small = '') => `<div class="lv-msg"><div class="lv-big">${big}</div>${small ? `<div class="muted">${small}</div>` : ''}</div>`;
  const draw = (fresh) => {
    $('[data-sheet]').style.fontSize = font + 'px';
    $('[data-tval]').textContent = my > 0 ? '+' + my : my;
    const box = $('[data-sheet]');
    if (!code) { box.innerHTML = msg('🔗 הקישור לא שלם', 'בקשו את הקישור שוב ממי שמנהל את הג׳אם'); return; }
    if (!cur) { box.innerHTML = msg('🎸 מחכים לג׳אם…', 'כשיתחילו לנגן, המילים יופיעו כאן לבד'); return; }
    drawNext();
    if (cur.end) { $('[data-t]').textContent = 'הג׳אם הסתיים'; $('[data-a]').textContent = ''; box.innerHTML = msg('🎸 הג׳אם הסתיים', 'תודה שניגנתם איתנו!'); return; }
    if (cur.idle) { $('[data-t]').textContent = 'הפסקה קטנה'; $('[data-a]').textContent = ''; box.innerHTML = msg('☕ בוחרים את השיר הבא…', cur.q?.length ? '' : cur.n ? `הבא בתור: ${esc(cur.n)}` : '') + (cur.q?.length ? `<div class="lv-ql lv-idle">${queueHtml(false)}</div>` : ''); return; }
    $('[data-t]').textContent = cur.t; $('[data-a]').textContent = cur.a;
    box.dir = cur.he ? 'rtl' : 'ltr';
    box.innerHTML = cur.s ? renderSheet(cur.s, { transpose: (cur.tr || 0) + my })
      : msg('📜 ' + esc(cur.t), cur.long ? 'המילים ארוכות מדי לשידור, אבל זה השיר שמנגנים עכשיו' : 'לשיר הזה עוד אין מילים באפליקציה');
    if (fresh) { $('[data-scroll]').scrollTop = 0; box.classList.remove('lv-in'); void box.offsetWidth; box.classList.add('lv-in'); }
  };
  // the queue: "הבא" at the bottom opens a panel with everything that's coming; it follows the host by itself
  const queueHtml = (withNow) => {
    const q = cur?.q || [], more = (cur?.ql || q.length) - q.length;
    const row = (t, a, n, now) => `<div class="lv-qi${now ? ' now' : ''}"><span class="lv-qn">${now ? '▶' : n}</span><span class="grow"><b>${esc(t)}</b><small>${now ? 'מנגנים עכשיו' + (a ? ' · ' : '') : ''}${esc(a)}</small></span></div>`;
    return (withNow && cur && !cur.idle && !cur.end && cur.t ? row(cur.t, cur.a, 0, true) : '') + q.map(([t, a], i) => row(t, a, i + 1)).join('')
      + (more > 0 ? `<div class="lv-qmore">ועוד ${more}</div>` : '') + (!q.length ? '<div class="lv-qmore">התור ריק כרגע</div>' : '');
  };
  const qs = $('[data-qs]');
  const setQueue = (open) => { qs.classList.toggle('on', open); qs.setAttribute('aria-hidden', !open); };
  const drawNext = () => {
    const b = $('[data-next]'), q = cur?.q, live = cur && !cur.end;
    b.hidden = !live || (!cur.n && !q);
    const more = (cur?.ql || q?.length || 0) - 1;
    b.innerHTML = cur?.n ? `<span class="lv-nt">הבא: <b>${esc(cur.n)}</b></span>${q ? `<em dir="ltr">${more > 0 ? '+' + more + ' ' : ''}▴</em>` : ''}` : (q ? '<span class="lv-nt">התור</span><em>▴</em>' : '');
    b.disabled = !q;
    $('[data-ql]').innerHTML = q ? queueHtml(true) : '';
    if (!live || !q) setQueue(false);
  };
  $('[data-next]').onclick = () => setQueue(!qs.classList.contains('on'));
  $('[data-qclose]').onclick = () => setQueue(false);
  $('[data-scroll]').addEventListener('pointerdown', () => setQueue(false));

  const setState = (s) => { const st = $('[data-state]'); st.classList.toggle('on', s === 'on'); st.lastChild.textContent = s === 'on' ? 'בשידור חי מהג׳אם' : 'מתחבר מחדש…'; };
  const stop = code ? follow(code, (m) => { if (!m || (cur && m.at && cur.at && m.at < cur.at)) return; const fresh = !cur || m.id !== cur.id || m.end !== cur.end; if (fresh) my = 0; cur = m; draw(fresh); }, setState) : () => {};

  $('[data-tup]').onclick = () => { my = my >= 11 ? 0 : my + 1; draw(); };
  $('[data-tdown]').onclick = () => { my = my <= -11 ? 0 : my - 1; draw(); };
  const setFont = (f) => { font = Math.max(14, Math.min(44, f)); try { localStorage.setItem(FONT, String(font)); } catch { /* */ } draw(); };
  $('[data-fup]').onclick = () => setFont(font + 2);
  $('[data-fdown]').onclick = () => setFont(font - 2);
  draw();

  return () => { stop(); releaseAwake('live'); document.body.style.overflow = ''; ov.remove(); };
}
