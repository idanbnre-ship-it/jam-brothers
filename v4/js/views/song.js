// Song screen (modal): favourite + rating, playlists, chords, lyrics sheet and full-screen "play now" mode.
import * as db from '../db.js';
import { computeStats } from '../store.js';
import { modal, esc, songArt, fmtDate, toast, refresh, confirmDialog, stars, daysAgo } from '../ui.js';
import { parseProgression, progName, keyFromChords, keyName } from '../music.js';
import { renderSheet, sheetChords, guessLoop, cleanPastedSheet } from '../sheet.js';
import { K, skipDeleteConfirm, setSkipDeleteConfirm } from '../config.js';
import { listPlanned, savePlanned, loadDraft, saveDraft, hasContent } from '../jamdraft.js';
import { assignToJam } from './assign.js';
import { morphIntoModal } from '../motion.js';

const sectionsToText = (secs) => (secs || []).map((s) => (s.name ? `${s.name}: ` : '') + s.chords).join('\n');
function textToSections(txt) {
  return txt.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^([^:]+):\s*(.+)$/);
    return { name: m ? m[1].trim() : '', chords: progName(parseProgression(m ? m[2] : l)) };
  }).filter((s) => s.chords);
}

/** Delete a song from the repertoire (asks first). Also removes it from past jams and playlists. Returns true if deleted. */
// short, never wraps: היום / אתמול / לפני 3 ימים / לפני 2 שב׳ / 5.12
function lastPlayed(iso) {
  const d = daysAgo(iso);
  if (d === null) return '–';
  if (d <= 0) return 'היום';
  if (d === 1) return 'אתמול';
  if (d < 7) return `לפני ${d} ימים`;
  if (d < 35) return `לפני ${Math.round(d / 7)} שב׳`;
  const t = new Date(iso + 'T12:00:00');
  return `${t.getDate()}.${t.getMonth() + 1}${t.getFullYear() !== new Date().getFullYear() ? '.' + String(t.getFullYear()).slice(2) : ''}`;
}

/** Ask before removing a song, with "I understand, don't show again" (valid until the next app update). */
function confirmRemove(song) {
  if (skipDeleteConfirm()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let ok = false;
    modal(`<h2>להסיר את "${esc(song.title)}"?</h2>
      <p>השיר יוסר מרשימת השירים, מהפלייליסטים ומג׳אמים מתוכננים. <b>בג׳אמים שכבר ניגנתם הוא יישאר</b>, עם ההיסטוריה שלו.</p>
      <label class="check-row"><input type="checkbox" data-skip> <span>אני מבין, אל תציג לי שוב</span></label>
      <div class="row"><button class="btn danger" data-ok>הסרה</button><button class="btn" data-no>ביטול</button></div>`,
    (m, close) => {
      m.querySelector('[data-ok]').onclick = () => { ok = true; if (m.querySelector('[data-skip]').checked) setSkipDeleteConfirm(true); close(); };
      m.querySelector('[data-no]').onclick = close;
    },
    () => resolve(ok));
  });
}

/** Soft delete: the song leaves the list, playlists, planned jams and the live queue. Past jams keep it. */
export async function deleteSong(song) {
  if (!(await confirmRemove(song))) return false;
  const cur = (await db.get('songs', song.id)) || song;
  cur.removed = true; cur.removedAt = new Date().toISOString();
  await db.put('songs', cur);
  for (const pl of await db.getAll('playlists')) if ((pl.songIds || []).includes(song.id)) { pl.songIds = pl.songIds.filter((x) => x !== song.id); await db.put('playlists', pl); }
  const plans = await listPlanned();
  if (plans.some((p) => p.songIds.includes(song.id))) { for (const p of plans) p.songIds = p.songIds.filter((x) => x !== song.id); await savePlanned(plans); }
  const d = await loadDraft();
  if (hasContent(d) && d.ses.queue.some((q) => q.songId === song.id)) { d.ses.queue = d.ses.queue.filter((q) => q.songId !== song.id); await saveDraft(d); }
  toast('השיר הוסר. בג׳אמים קודמים הוא נשאר');
  return true;
}

/** opts.focus === 'lyrics': open straight at the lyrics & chords card (e.g. tapping מילים when there are none yet) */
export async function openSong(id, opts = {}) {
  const song = await db.get('songs', id);
  if (!song) return;
  const st = await computeStats();
  const p = st.per.get(id);
  const q = encodeURIComponent(`${song.title} ${song.artist}`);
  const he = song.lang === 'he';
  const chordSite = he
    ? `https://www.google.com/search?q=${encodeURIComponent('site:tab4u.com ' + song.title + ' ' + song.artist)}`
    : `https://www.ultimate-guitar.com/search.php?search_type=title&value=${q}`;
  const recs = (await db.getAll('media')).filter((m) => m.songId === id && m.type === 'audio').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const sesDate = new Map(st.sessions.map((x) => [x.id, x.date]));
  const allSeq = song.sheet ? sheetChords(song.sheet) : (song.sections || []).flatMap((s) => parseProgression(s.chords));

  modal(`
    <div class="row nowrap" style="margin-bottom:12px">${songArt(song, 'lg')}
      <div class="grow"><h2 style="margin:0">${esc(song.title)}</h2><div class="muted">${esc(song.artist)}</div>
        <div style="margin-top:6px">${stars(song.rating || 0, 'data-rating title="כמה אני אוהב את השיר"')}</div>
      </div></div>
    <div class="row" style="margin-bottom:12px">
      <button class="btn fav-btn ${song.favorite ? 'on' : ''}" data-fav>${song.favorite ? '❤️ במועדפים' : '🤍 הוסף למועדפים'}</button>
      <button class="btn primary grow" data-play>▶️ נגן עכשיו</button>
    </div>
    <div class="tiles" style="grid-template-columns:repeat(3,1fr)">
      <div class="tile"><b>${p?.plays || 0}</b><span>פעמים ניגנו</span></div>
      <div class="tile">${recs.length ? `<b>${recs.length}</b><span>${recs.length === 1 ? 'הקלטה' : 'הקלטות'}</span>` : '<b class="dim">–</b><span>אין הקלטות</span>'}</div>
      <div class="tile"><b class="when">${lastPlayed(p?.last)}</b><span>פעם אחרונה</span></div>
    </div>
    <button class="btn block" data-assign style="margin-bottom:12px">🎸 שיוך לג׳אם (עכשיו או עתידי)</button>
    ${recs.length ? `<div class="card"><h2>🎙️ הקלטות של השיר (${recs.length})</h2><div class="list">${recs.map((m) => `<div class="rec-card"><span class="grow"><small class="muted">${fmtDate(sesDate.get(m.sessionId) || (m.createdAt || '').slice(0, 10), false)}</small><audio src="${URL.createObjectURL(m.blob)}" controls preload="none"></audio></span></div>`).join('')}</div></div>` : ''}

    <div class="card" data-lyricscard><h2>📜 מילים ואקורדים<span class="spacer"></span>${allSeq.length ? `<span class="badge">${keyName(keyFromChords(allSeq))}</span>` : ''}</h2>
      <div data-sheetview>${song.sheet ? `<div class="sheet sheet-preview" dir="${he ? 'rtl' : 'ltr'}">${renderSheet(song.sheet)}</div>` : `<p class="muted small" style="margin-top:0">עוד אין מילים לשיר הזה. פתחו את האתר, העתיקו את המילים עם האקורדים והדביקו כאן.</p>`}</div>
      <button class="btn primary block paste-big" data-paste hidden>📋 הדבק את המילים שהעתקת</button>
      <div class="row" style="margin-top:8px">
        <a class="btn" target="_blank" rel="noopener" href="${chordSite}" data-chordsite>🔎 ${he ? 'חפש בטאב4יו' : 'חפש ב-Ultimate Guitar'}</a>
        <button class="btn" data-paste>📋 הדבק</button>
        <button class="btn ghost" data-editsheet>✏️ ${song.sheet ? 'עריכה' : 'כתיבה ידנית'}</button>
      </div>
      <div data-sheetedit hidden style="margin-top:10px">
        <textarea class="input sheet-input" rows="12" dir="auto" data-sheet placeholder="       Am         F&#10;שורה ראשונה של השיר&#10;       C          G&#10;שורה שנייה…&#10;&#10;(אפשר גם [Am]ככה עם אקורדים בסוגריים)">${esc(song.sheet || '')}</textarea>
        <div class="row" style="margin-top:8px"><button class="btn primary" data-savesheet>שמירה</button><button class="btn ghost" data-cancelsheet>ביטול</button></div>
      </div>
    </div>

    <div class="card"><h2><span class="plus">+</span> הוספה לפלייליסט</h2>
      <div class="row" data-pls>${st.playlists.map((pl) => `<button class="btn ${pl.songIds.includes(id) ? 'in' : ''}" data-pl="${pl.id}">${pl.songIds.includes(id) ? '✓ ' : ''}${esc(pl.name)}</button>`).join('')}</div>
      <div class="row nowrap" style="margin-top:8px"><input class="input grow" data-newpl placeholder="פלייליסט חדש…"><button class="btn" data-addpl><span class="plus">+</span> צור והוסף</button></div>
    </div>

    <details class="card"><summary>🎸 לופ אקורדים למאשאפ ${song.sections?.length ? `<span class="chords-ltr small">· ${esc(song.sections[0].chords)}</span>` : ''}</summary>
      <p class="muted small">שורה לכל חלק, למשל <span class="chords-ltr">פזמון: C G Am F</span>. מתמלא אוטומטית כשמדביקים מילים ואקורדים.</p>
      <textarea class="input chords-ltr" rows="3" data-chords style="direction:ltr;text-align:left" placeholder="בית: Am F C G">${esc(sectionsToText(song.sections))}</textarea>
      <button class="btn" data-save style="margin-top:8px">שמירת לופ</button>
    </details>

    <div class="row">
      ${song.spotifyId ? `<a class="btn" target="_blank" rel="noopener" href="https://open.spotify.com/track/${esc(song.spotifyId)}">🟢 ספוטיפיי</a>` : `<a class="btn" target="_blank" rel="noopener" href="https://open.spotify.com/search/${q}">🟢 ספוטיפיי</a>`}
      <a class="btn" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${q}">▶️ יוטיוב</a>
      <button class="btn danger" data-del>מחיקה</button>
    </div>`, (m, close) => {
    morphIntoModal(m.querySelector('.art.lg'), m);
    const $ = (s) => m.querySelector(s);
    if (opts.focus === 'lyrics') {
      const card = m.querySelector('[data-lyricscard]');
      setTimeout(() => { m.scrollTo({ top: card.offsetTop - 12, behavior: 'smooth' }); card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 1800); }, 350);
    }

    // ❤️ favourites
    $('[data-fav]').onclick = async (e) => {
      const btn = e.currentTarget;
      song.favorite = !song.favorite;
      await db.put('songs', song);
      btn.classList.toggle('on', song.favorite);
      btn.textContent = song.favorite ? '❤️ במועדפים' : '🤍 הוסף למועדפים';
      toast(song.favorite ? 'נוסף למועדפים ❤️' : 'הוסר מהמועדפים');
      refresh();
    };
    $('[data-assign]').onclick = () => { close(); assignToJam(song); };
    // ★ rating
    $('[data-rating]').onclick = async (e) => {
      const b = e.target.closest('[data-star]');
      if (!b) return;
      const v = +b.dataset.star;
      song.rating = song.rating === v ? 0 : v;
      await db.put('songs', song);
      $('[data-rating]').querySelectorAll('button').forEach((x) => x.classList.toggle('on', +x.dataset.star <= song.rating));
      toast(song.rating ? `דירוג: ${'★'.repeat(song.rating)}` : 'הדירוג הוסר');
      refresh();
    };

    // 📜 sheet
    const showEdit = (on) => { $('[data-sheetedit]').hidden = !on; $('[data-sheetview]').hidden = on; };
    const saveSheet = async (text) => {
      song.sheet = text.replace(/\r/g, '').replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim();
      let msg = 'המילים נשמרו 📜';
      if (song.sheet && !song.sections?.length) {
        const loop = guessLoop(song.sheet);
        if (loop) { song.sections = [{ name: 'מהשיר', chords: loop }]; $('[data-chords]').value = sectionsToText(song.sections); msg += ' · הלופ נוסף למאשאפ'; }
      }
      await db.put('songs', song);
      try { sessionStorage.removeItem(K('pendingSheet')); } catch { /* */ }
      $('[data-sheetview]').innerHTML = song.sheet ? `<div class="sheet sheet-preview" dir="${he ? 'rtl' : 'ltr'}">${renderSheet(song.sheet)}</div>` : '<p class="muted small">אין מילים.</p>';
      $('[data-sheet]').value = song.sheet;
      showEdit(false);
      toast(msg);
    };
    $('[data-editsheet]').onclick = () => { showEdit(true); $('[data-sheet]').focus(); };
    $('[data-cancelsheet]').onclick = () => showEdit(false);
    $('[data-savesheet]').onclick = () => saveSheet($('[data-sheet]').value);
    const PENDING = K('pendingSheet');
    const pending = () => { try { return sessionStorage.getItem(PENDING) === id; } catch { return false; } };
    const setPending = (on) => { try { on ? sessionStorage.setItem(PENDING, id) : sessionStorage.removeItem(PENDING); } catch { /* */ } };
    const big = $('.paste-big');
    const showBig = () => { if (pending() && !song.sheet && big) { big.hidden = false; big.classList.add('pop'); } };
    $('[data-chordsite]').addEventListener('click', () => setPending(true));
    // back from the chords site → offer the paste right away (iPhone needs a tap to read the clipboard)
    const onVis = () => { if (document.visibilityState === 'visible' && big?.isConnected) showBig(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    new MutationObserver((_, obs) => { if (!big?.isConnected) { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis); obs.disconnect(); } }).observe(document.body, { childList: true, subtree: true });
    showBig();
    const doPaste = async () => {
      try {
        const t = await navigator.clipboard.readText();
        if (!t.trim()) throw new Error('empty');
        const { text, removed } = cleanPastedSheet(t, { title: song.title, artist: song.artist });
        $('[data-sheet]').value = text;
        showEdit(true);
        if (big) big.hidden = true;
        toast(removed ? `הודבק · נוקו ${removed} שורות מיותרות מהאתר (האקורדים נשארו) – בדקו ולחצו שמירה` : 'הודבק – בדקו ולחצו שמירה');
      } catch { showEdit(true); $('[data-sheet]').focus(); toast('הדביקו כאן (לחיצה ארוכה ← הדבק)'); }
    };
    m.querySelectorAll('[data-paste]').forEach((b) => { b.onclick = doPaste; });
    // a manual long-press paste into the box gets the same cleaning
    $('[data-sheet]').addEventListener('paste', (e) => {
      const t = e.clipboardData?.getData('text'); if (!t) return;
      const { text, removed } = cleanPastedSheet(t, { title: song.title, artist: song.artist });
      if (!removed) return;
      e.preventDefault();
      const ta = e.target, a = ta.selectionStart, b = ta.selectionEnd;
      ta.value = ta.value.slice(0, a) + text + ta.value.slice(b);
      toast(`נוקו ${removed} שורות מיותרות מהאתר (האקורדים נשארו)`);
    });

    // ▶️ play mode
    $('[data-play]').onclick = () => {
      if (!song.sheet && !song.sections?.length) { toast('הוסיפו קודם מילים ואקורדים 📜'); showEdit(true); return; }
      playMode(song);
    };

    // ➕ playlists
    $('[data-pls]').onclick = async (e) => {
      const b = e.target.closest('[data-pl]');
      if (!b) return;
      const pl = await db.get('playlists', b.dataset.pl);
      const has = pl.songIds.includes(id);
      pl.songIds = has ? pl.songIds.filter((x) => x !== id) : [...pl.songIds, id];
      await db.put('playlists', pl);
      b.classList.toggle('in', !has);
      b.textContent = (has ? '' : '✓ ') + pl.name;
      toast(has ? `הוסר מ"${pl.name}"` : `נוסף ל"${pl.name}" 🎶`);
      refresh();
    };
    const addNew = async () => {
      const name = $('[data-newpl]').value.trim();
      if (!name) { $('[data-newpl]').focus(); return; }
      const pl = await db.put('playlists', { id: db.uid(), name, songIds: [id], forNext: false, createdAt: new Date().toISOString() });
      $('[data-pls]').insertAdjacentHTML('beforeend', `<button class="btn in" data-pl="${pl.id}">✓ ${esc(name)}</button>`);
      $('[data-newpl]').value = '';
      toast(`נוצר "${name}" והשיר נוסף 🎶`);
      refresh();
    };
    $('[data-addpl]').onclick = addNew;
    $('[data-newpl]').onkeydown = (e) => e.key === 'Enter' && addNew();

    // 🎸 loop
    $('[data-save]').onclick = async () => {
      song.sections = textToSections($('[data-chords]').value);
      await db.put('songs', song);
      $('[data-chords]').value = sectionsToText(song.sections);
      toast('הלופ נשמר 🎸');
    };

    $('[data-del]').onclick = async () => {
      if (!(await deleteSong(song))) return;
      close(); refresh();
    };
  });
}

/** Full-screen performance view with auto-scroll, font size, transpose and screen wake-lock. */
export function playMode(song) {
  const he = song.lang === 'he';
  const text = song.sheet || (song.sections || []).map((s) => `${s.name ? s.name + ':' : ''}\n${s.chords}`).join('\n\n');
  let speed = song.scrollSpeed ?? 20; // px per second
  let font = song.fontSize ?? 22;
  let transpose = 0, playing = false, raf = 0, lastT = 0, acc = 0, wake = null;

  const ov = document.createElement('div');
  ov.className = 'play-mode';
  ov.innerHTML = `
    <div class="pm-top"><button class="pm-btn" data-x aria-label="סגור">✕</button>
      <div class="grow pm-title"><b>${esc(song.title)}</b><span>${esc(song.artist)}</span></div>
      <button class="pm-btn" data-tdown aria-label="טון למטה">♭</button><span class="pm-val" data-tval>0</span><button class="pm-btn" data-tup aria-label="טון למעלה">♯</button>
    </div>
    <div class="pm-scroll" data-scroll><div class="sheet pm-sheet" dir="${he ? 'rtl' : 'ltr'}" data-sheet></div><div style="height:70vh"></div></div>
    <div class="pm-bar">
      <button class="pm-btn" data-fdown>A−</button><button class="pm-btn" data-fup>A+</button>
      <button class="pm-play" data-toggle>▶</button>
      <div class="pm-speed"><span>🐢</span><input type="range" min="4" max="80" step="1" value="${speed}" data-speed><span>🐇</span></div>
    </div>`;
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const $ = (s) => ov.querySelector(s);
  const scroller = $('[data-scroll]');

  const draw = () => {
    $('[data-sheet]').innerHTML = renderSheet(text, { transpose });
    $('[data-sheet]').style.fontSize = font + 'px';
    $('[data-tval]').textContent = transpose > 0 ? '+' + transpose : transpose;
  };
  const persist = () => { song.scrollSpeed = speed; song.fontSize = font; db.put('songs', song); };
  const step = (t) => {
    if (!playing) return;
    if (lastT) {
      acc += ((t - lastT) / 1000) * speed;
      if (acc >= 1) { const px = Math.floor(acc); scroller.scrollTop += px; acc -= px; }
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) setPlaying(false);
    }
    lastT = t;
    raf = requestAnimationFrame(step);
  };
  async function setPlaying(on) {
    playing = on;
    $('[data-toggle]').textContent = on ? '❚❚' : '▶';
    cancelAnimationFrame(raf);
    lastT = 0;
    if (on) { raf = requestAnimationFrame(step); try { wake = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ } }
  }
  const onVis = async () => { if (document.visibilityState === 'visible' && playing) { try { wake = await navigator.wakeLock?.request('screen'); } catch { /* */ } } };
  document.addEventListener('visibilitychange', onVis);
  // keep the screen awake even before pressing play
  navigator.wakeLock?.request('screen').then((w) => { wake = w; }).catch(() => {});

  const close = () => {
    setPlaying(false); persist();
    wake?.release?.().catch(() => {});
    document.removeEventListener('visibilitychange', onVis);
    document.body.style.overflow = '';
    ov.remove();
  };
  $('[data-x]').onclick = close;
  $('[data-toggle]').onclick = () => setPlaying(!playing);
  $('[data-speed]').oninput = (e) => { speed = +e.target.value; };
  $('[data-speed]').onchange = persist;
  $('[data-fup]').onclick = () => { font = Math.min(44, font + 2); draw(); persist(); };
  $('[data-fdown]').onclick = () => { font = Math.max(14, font - 2); draw(); persist(); };
  $('[data-tup]').onclick = () => { transpose = transpose >= 11 ? 0 : transpose + 1; draw(); };
  $('[data-tdown]').onclick = () => { transpose = transpose <= -11 ? 0 : transpose - 1; draw(); };
  // tap on the lyrics = pause / resume (handy while playing)
  scroller.addEventListener('click', () => setPlaying(!playing));
  // manual dragging pauses auto-scroll briefly
  scroller.addEventListener('touchstart', () => { if (playing) { cancelAnimationFrame(raf); lastT = 0; } }, { passive: true });
  scroller.addEventListener('touchend', () => { if (playing) raf = requestAnimationFrame(step); }, { passive: true });
  window.addEventListener('hashchange', close, { once: true });
  draw();
}
