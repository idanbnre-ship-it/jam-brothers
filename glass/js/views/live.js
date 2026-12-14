// Guest screen of a live jam link (#/live?c=CODE). A guest gets only this screen (app.js keeps them here):
// the jam's songs, browsing between them, and the same reading mode as the app's play mode
// (auto-scroll, speed, font size, key). It follows the host by itself; browsing ahead shows a "back to the song now" bar.
import { follow, fetchSong } from '../live.js';
import { renderSheet } from '../sheet.js';
import { esc } from '../ui.js';
import { holdAwake, releaseAwake } from '../wake.js';
import { autoScroll } from '../autoscroll.js';
import { K } from '../config.js';

const FONT = K('liveFont'), SPEED = K('liveSpeed');

export function renderLive(el, _p, query) {
  const code = (query.get('c') || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const num = (k, d) => { try { return +localStorage.getItem(k) || d; } catch { return d; } };
  const keep = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* */ } };
  let font = num(FONT, 22), speed = num(SPEED, 20);
  let my = 0, cur = null, view = null; // view: a song the guest browsed to (null = the song being played)
  const cache = new Map();

  const ov = document.createElement('div');
  ov.className = 'play-mode live-view';
  ov.innerHTML = `
    <div class="pm-top"><button class="pm-btn" data-list aria-label="השירים בג׳אם">☰</button>
      <div class="grow pm-title"><span class="lv-state" data-state><i></i>מתחבר לג׳אם…</span><b data-t>מילים לכולם</b><span data-a></span></div>
      <button class="pm-btn" data-tdown aria-label="טון למטה">♭</button><span class="pm-val" data-tval>0</span><button class="pm-btn" data-tup aria-label="טון למעלה">♯</button>
    </div>
    <button type="button" class="lv-back" data-back hidden></button>
    <div class="pm-scroll" data-scroll><div class="sheet pm-sheet" data-sheet></div><div style="height:70vh"></div></div>
    <div class="pm-bar">
      <button class="pm-btn" data-fdown>A−</button><button class="pm-btn" data-fup>A+</button>
      <button class="pm-play" data-toggle>▶</button>
      <div class="pm-speed"><span>🐢</span><input type="range" min="4" max="80" step="1" value="${speed}" data-speed><span>🐇</span></div>
    </div>
    <div class="lv-qs" data-qs aria-hidden="true"><button type="button" class="lv-grab" data-qclose aria-label="סגירת הרשימה"><i></i></button>
      <div class="lv-qh"><b>השירים בג׳אם</b><small>מתעדכן לבד</small></div><div class="lv-ql" data-ql></div></div>`;
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const $ = (s) => ov.querySelector(s);
  const scroller = $('[data-scroll]');
  holdAwake('live');
  const auto = autoScroll(scroller, $('[data-toggle]'), () => speed);

  const live = () => cur && !cur.end;
  const playing = () => live() && !cur.idle && cur.t;
  // the list the guest browses: the song being played, then the queue (rows the host sent without an id can't be opened)
  const list = () => [...(playing() ? [{ id: cur.id, t: cur.t, a: cur.a, now: true }] : []), ...(cur?.q || []).map(([t, a, id]) => ({ id, t, a }))];
  const shown = () => view || (playing() ? cur : null);

  const msg = (big, small = '') => `<div class="lv-msg"><div class="lv-big">${big}</div>${small ? `<div class="muted">${small}</div>` : ''}</div>`;
  const draw = (fresh) => {
    const box = $('[data-sheet]');
    box.style.fontSize = font + 'px';
    $('[data-tval]').textContent = my > 0 ? '+' + my : my;
    drawList();
    const back = $('[data-back]');
    back.hidden = !(view && playing());
    if (!back.hidden) back.innerHTML = `<span class="lv-dot"></span><span class="grow">מנגנים עכשיו: <b>${esc(cur.t)}</b></span><em>חזרה ←</em>`;
    if (fresh) { auto.set(false); scroller.scrollTop = 0; box.classList.remove('lv-in'); void box.offsetWidth; box.classList.add('lv-in'); }
    if (!code) { box.innerHTML = msg('🔗 הקישור לא שלם', 'בקשו את הקישור שוב ממי שמנהל את הג׳אם'); return; }
    const s = shown();
    if (!s) {
      $('[data-a]').textContent = '';
      if (!cur) { $('[data-t]').textContent = 'מילים לכולם'; box.innerHTML = msg('🎸 מחכים לג׳אם…', 'כשיתחילו לנגן, המילים יופיעו כאן לבד'); return; }
      if (cur.end) { $('[data-t]').textContent = 'הג׳אם הסתיים'; box.innerHTML = msg('🎸 הג׳אם הסתיים', 'תודה שניגנתם איתנו!'); return; }
      $('[data-t]').textContent = 'הפסקה קטנה';
      box.innerHTML = msg('☕ בוחרים את השיר הבא…', cur.q?.length ? 'אפשר לקרוא כבר את השירים שבתור ☰' : '');
      return;
    }
    $('[data-t]').textContent = s.t; $('[data-a]').textContent = s.a || '';
    box.dir = s.he ? 'rtl' : 'ltr';
    box.innerHTML = s.loading ? msg('⏳ טוען את המילים…')
      : s.s ? renderSheet(s.s, { transpose: (s.tr || 0) + my })
      : msg('📜 ' + esc(s.t), s.long ? 'המילים ארוכות מדי לשידור' : s.missing ? 'המילים של השיר הזה עוד לא הגיעו' : 'לשיר הזה עוד אין מילים באפליקציה');
  };

  const qs = $('[data-qs]');
  const setList = (open) => { qs.classList.toggle('on', open); qs.setAttribute('aria-hidden', !open); };
  const drawList = () => {
    const rows = list(), at = shown()?.id, more = (cur?.ql || 0) - (cur?.q?.length || 0);
    $('[data-ql]').innerHTML = rows.map((r, i) => `<button type="button" class="lv-qi${r.now ? ' now' : ''}${r.id && r.id === at ? ' at' : ''}" ${r.id ? `data-pick="${esc(r.id)}"` : 'disabled'}>
        <span class="lv-qn">${r.now ? '▶' : rows[0]?.now ? i : i + 1}</span><span class="grow"><b>${esc(r.t)}</b><small>${r.now ? 'מנגנים עכשיו' + (r.a ? ' · ' : '') : ''}${esc(r.a || '')}</small></span></button>`).join('')
      + (more > 0 ? `<div class="lv-qmore">ועוד ${more}</div>` : '') + (!rows.length ? `<div class="lv-qmore">${live() ? 'עוד אין שירים בתור' : 'מחכים לג׳אם…'}</div>` : '');
  };

  // open a song from the list (or by swiping): the one being played follows the host; any other is fetched once
  const open = async (id) => {
    if (!id) return;
    if (playing() && id === cur.id) { view = null; my = 0; draw(true); return; }
    const row = list().find((r) => r.id === id) || {};
    my = 0;
    if (cache.has(id)) { view = cache.get(id); draw(true); return; }
    view = { id, t: row.t || '', a: row.a || '', loading: true }; draw(true);
    const got = await fetchSong(code, id);
    const song = got?.s || got?.long ? got : { id, t: row.t || '', a: row.a || '', missing: true };
    if (got) cache.set(id, got);
    if (view?.id === id) { view = song; draw(); }
  };
  const step = (dir) => { const rows = list().filter((r) => r.id), i = rows.findIndex((r) => r.id === shown()?.id), n = rows[i + dir]; if (n) open(n.id); };

  $('[data-list]').onclick = () => setList(!qs.classList.contains('on'));
  $('[data-qclose]').onclick = () => setList(false);
  $('[data-ql]').onclick = (e) => { const b = e.target.closest('[data-pick]'); if (b) { setList(false); open(b.dataset.pick); } };
  $('[data-back]').onclick = () => { view = null; my = 0; draw(true); };
  scroller.addEventListener('pointerdown', () => setList(false));
  // swipe sideways between songs (as in the song sheet: right = next)
  let x0 = null, y0 = 0;
  scroller.addEventListener('touchstart', (e) => { if (e.touches.length === 1) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } }, { passive: true });
  scroller.addEventListener('touchend', (e) => { if (x0 == null) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null; if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx > 0 ? 1 : -1); }, { passive: true });
  const onKey = (e) => { if (e.key === 'ArrowLeft') step(1); else if (e.key === 'ArrowRight') step(-1); };
  document.addEventListener('keydown', onKey);

  const setState = (s) => { const st = $('[data-state]'); st.classList.toggle('on', s === 'on'); st.lastChild.textContent = s === 'on' ? 'בשידור חי מהג׳אם' : 'מתחבר מחדש…'; };
  const stop = code ? follow(code, (m) => {
    if (!m || (cur && m.at && cur.at && m.at < cur.at)) return;
    const moved = !cur || m.id !== cur.id || m.end !== cur.end;
    if (m.id && m.s != null) cache.set(m.id, { id: m.id, t: m.t, a: m.a, he: m.he, s: m.s, tr: m.tr, long: m.long });
    cur = m;
    if (view && view.id === m.id) view = null; // the song they were reading is the one being played now
    if (moved && !view) my = 0;
    draw(moved && !view);
  }, setState) : () => {};

  $('[data-tup]').onclick = () => { my = my >= 11 ? 0 : my + 1; draw(); };
  $('[data-tdown]').onclick = () => { my = my <= -11 ? 0 : my - 1; draw(); };
  const setFont = (f) => { font = Math.max(14, Math.min(44, f)); keep(FONT, font); draw(); };
  $('[data-fup]').onclick = () => setFont(font + 2);
  $('[data-fdown]').onclick = () => setFont(font - 2);
  $('[data-speed]').oninput = (e) => { speed = +e.target.value; };
  $('[data-speed]').onchange = () => keep(SPEED, speed);
  draw();

  return () => { stop(); auto.set(false); releaseAwake('live'); document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; ov.remove(); };
}
