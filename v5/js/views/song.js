// Song screen (modal): header (art, stars, heart) + actions (record · listen · more), tabs for lyrics & chords /
// mashup / recordings, and the full-screen "play now" mode.
import * as db from '../db.js';
import { computeStats, mashupPool, songKey, ensureSong, artworkFor } from '../store.js';
import { artSize, modal, esc, songArt, fmtDate, toast, refresh, confirmDialog, stars, daysAgo, hydrateArt } from '../ui.js';
import { parseProgression, progName, keyFromChords, chordName, findMatches, transpose as transposeChord } from '../music.js';
import { renderSheet, sheetChords, guessLoop, cleanPastedSheet } from '../sheet.js';
import { holdAwake, releaseAwake } from '../wake.js';
import { K, skipDeleteConfirm, setSkipDeleteConfirm } from '../config.js';
import { listPlanned, savePlanned, loadDraft, saveDraft, hasContent, addToCurrentJam } from '../jamdraft.js';
import { assignToJam } from './assign.js';
import { startRec, stopRec, togglePause, recording, waveHTML, isRecording, onRec, elapsed as recElapsed, fmt as fmtRec, openRecSheet, recordInVoiceMemos, importRecording } from '../bgrec.js';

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

const LOVED_MIN = 10; // "שיר אהוב!" only above this many plays

export const fmtSec = (t) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '–:––');
const extOf = (r) => ((r.name || '').match(/\.(\w{2,4})$/)?.[1] || ((r.mime || r.blob?.type || '').includes('mp4') ? 'm4a' : 'webm')).toLowerCase();
const baseName = (r) => (r.name || 'הקלטה').replace(/\.\w{2,4}$/, '');
const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(b / 1024))}KB`);
const safeFile = (n) => n.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'הקלטה';
const shortKey = (k, t = 0) => (k ? chordName({ root: (k.root + t + 120) % 12, quality: k.mode === 'min' ? 'min' : 'maj' }) : '');
/** a stable, pretty waveform for a recording (we don't decode the audio just to draw bars) */
export function waveBars(seed, n) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out = [];
  for (let i = 0; i < n; i++) { h = Math.imul(h ^ (h >>> 13), 1274126177); const r = ((h >>> 0) % 1000) / 1000; out.push(Math.round(22 + 78 * Math.abs(Math.sin(i * .45 + r * 2)) * (.55 + r * .45))); }
  return out;
}
export function searchLinks(song) {
  const q = `${song.title} ${song.artist || ''}`.trim();
  const g = (site) => `https://www.google.com/search?q=${encodeURIComponent(`site:${site} ${q}`)}`;
  const all = { tab4u: ['Tab4U', g('tab4u.com')], nagnu: ['נגנו', g('nagnu.co.il')], ug: ['Ultimate Guitar', `https://www.ultimate-guitar.com/search.php?search_type=title&value=${encodeURIComponent(q)}`] };
  const first = song.lang === 'he' ? 'tab4u' : 'ug';
  return { first: all[first], rest: Object.entries(all).map(([k, v]) => ({ k, label: v[0], href: v[1] })) };
}
const GHOST = `<div class="sm-ghost" aria-hidden="true">${[['בית', ['Am        F', 'C         G']], ['פזמון', ['F    G    Am', 'F    G    C']], ['בית 2', ['Am        F', 'C         G']], ['פזמון', ['F    G    Am', 'F    G    C']], ['גשר', ['Dm   G', 'Em   Am']], ['פזמון', ['F    G    Am', 'F    G    C']]]
  .map(([h, rows]) => `<div class="gh">${h}</div>${rows.map((c, i) => `<div class="gc">${c}</div><div class="gl" style="width:${[78, 62, 84, 58, 70][i + h.length % 3]}%"></div>`).join('')}`).join('')}</div>`;

/** opts.trail: songs we came from through mashup picks ([{id, title}], last = the one to go back to); opts.tab opens a tab ('ma')
 *  opts.focus === 'lyrics': open straight at the lyrics & chords card (e.g. tapping מילים when there are none yet) */
export async function openSong(id, opts = {}) {
  const song = await db.get('songs', id);
  if (!song) return;
  const st = await computeStats();
  const p = st.per.get(id);
  const plays = p?.plays || 0;
  const q = encodeURIComponent(`${song.title} ${song.artist}`);
  const he = song.lang === 'he';
  const links = searchLinks(song);
  const sesDate = new Map(st.sessions.map((x) => [x.id, x.date]));
  const draft = await loadDraft();
  const live = !!draft?.ses?.startedAt;
  const loadRecs = async () => [...(await db.getAll('media')), ...((await loadDraft())?.media || []).map((x) => ({ ...x, inDraft: true }))]
    .filter((m) => m.songId === id && m.type === 'audio' && m.blob)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  let recs = await loadRecs();
  const chordsOf = () => (song.sheet ? sheetChords(song.sheet) : (song.sections || []).flatMap((s) => parseProgression(s.chords)));
  const loopOf = () => { const sec = song.sections?.find((s) => parseProgression(s.chords).length >= 2); if (sec) return parseProgression(sec.chords); const g = song.sheet && guessLoop(song.sheet); return g ? parseProgression(g) : null; };
  const pool = await mashupPool();
  const matchesFor = (loop) => (loop ? findMatches(loop, pool).filter((m) => songKey(m.song.title, m.song.artist) !== songKey(song.title, song.artist)).slice(0, 12) : []);
  // the key you play it in is remembered per song (song.transpose), here and in the full-screen view
  let transpose = song.transpose || 0;
  const keepTranspose = () => { if ((song.transpose || 0) === transpose) return; song.transpose = transpose || undefined; if (!transpose) delete song.transpose; db.put('songs', song); };
  let matches = matchesFor(loopOf());
  const cover = song.artwork ? `style="--cov:url('${esc(artSize(song.artwork, 300))}')"` : '';
  const trail = opts.trail || [];
  const back = trail[trail.length - 1];
  const recDate = (m) => fmtDate(sesDate.get(m.sessionId) || (m.createdAt || '').slice(0, 10), false);

  modal(`
    <div class="sm-hd ${song.artwork ? 'has-cov' : ''}" ${cover}>
      <div class="sm-grip" aria-hidden="true"></div>
      ${back ? `<button class="sm-back" data-back><span class="sm-back-ar" aria-hidden="true">→</span><span class="sm-back-t">חזרה ל-<b>${esc(back.title)}</b></span></button>` : ''}
      <div class="sm-id">${songArt(song, 'lg')}
        <div class="grow sm-tt"><h2>${esc(song.title)}</h2><div class="muted">${esc(song.artist)}</div>
          <div class="sm-rate">${stars(song.rating || 0, 'data-rating title="כמה אני אוהב את השיר"')}</div></div>
        <button class="sm-heart ${song.favorite ? 'on' : ''}" data-fav aria-label="${song.favorite ? 'הסרה מהמועדפים' : 'הוספה למועדפים'}">${song.favorite ? '❤️' : '🤍'}</button>
      </div>
      <div class="sm-acts">
        <button class="btn sm-rec" data-rec><span class="sm-dot"></span><span data-rect>הקלט</span></button>
        <span class="sm-dd"><button class="btn" data-dd aria-haspopup="menu">🎧 האזנה<i class="sm-car">▾</i></button>
          <span class="sm-menu" role="menu">
            <a role="menuitem" target="_blank" rel="noopener" href="${song.spotifyId ? `https://open.spotify.com/track/${esc(song.spotifyId)}` : `https://open.spotify.com/search/${q}`}">🟢 Spotify</a>
            <a role="menuitem" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${q}">▶ YouTube</a></span></span>
        <span class="sm-dd"><button class="btn sm-ico" data-dd aria-haspopup="menu" aria-label="עוד: הוספה לג׳אם ולפלייליסט, מחיקה"><i class="sm-dots"></i></button>
          <span class="sm-menu end" role="menu" data-more>
            <span class="sm-mh">הוספה</span>
            <button role="menuitem" data-addnow>🔴 ${live ? 'לתור של הג׳אם עכשיו' : 'לג׳אם עכשיו (פותח ג׳אם)'}</button>
            <button role="menuitem" data-assign>📅 לג׳אם עתידי…</button>
            <span class="sm-mh">פלייליסטים</span>
            <span data-pls>${st.playlists.map((pl) => `<button role="menuitemcheckbox" aria-checked="${pl.songIds.includes(id)}" data-pl="${pl.id}"><i class="sm-ck"></i>${esc(pl.name)}</button>`).join('')}</span>
            <span class="sm-newpl" data-newplrow hidden><input class="input" data-newpl placeholder="שם הפלייליסט…"><button class="btn small" data-addpl>הוסף</button></span>
            <button role="menuitem" class="sm-new" data-shownewpl>＋ פלייליסט חדש…</button>
            <span class="sm-mh">הקלטה</span>
            <button role="menuitem" data-vm>📲 הקלט ברשמקול</button>
            <button role="menuitem" data-recimport>📥 ייבוא הקלטה לשיר</button>
            <hr>
            <button role="menuitem" data-editloop>✏️ עריכת לופ למאשאפ</button>
            <button role="menuitem" class="sm-red" data-del>🗑️ מחיקה מהשירים</button>
          </span></span>
      </div>
      ${plays > LOVED_MIN ? `<button class="sm-alert" data-loved aria-expanded="false"><span class="sm-bulb" aria-hidden="true"></span><span class="grow"><b>שיר אהוב!</b> נוגן ${plays} פעמים :)</span><i class="sm-car">▾</i></button>
      <div class="sm-stats" data-stats><div><div class="sm-wr">
        <div class="c1"><b>${plays}</b><span>פעמים ניגנו</span></div>
        <div class="c2"><b data-reccount>${recs.length || '–'}</b><span>הקלטות</span></div>
        <div class="c3"><b>${lastPlayed(p?.last)}</b><span>פעם אחרונה</span></div></div></div></div>` : ''}
    </div>

    <div class="seg sm-tabs" data-tabs role="tablist">
      <button class="on" data-tab="ly" role="tab">מילים ואקורדים</button>
      <button data-tab="ma" role="tab">מאשאפ<em class="sm-badge" data-macount></em></button>
      <button data-tab="rc" role="tab" data-rctab hidden>הקלטות (<span data-rcn>0</span>)</button>
    </div>

    <div class="sm-pane on" data-pane="ly"><div class="card sm-card" data-lyricscard>
      <div class="sm-ch"><h3>מילים ואקורדים</h3>
        <span class="sm-key" data-keybox hidden><button data-tdown aria-label="טון למטה">−</button><b data-key></b><button data-tup aria-label="טון למעלה">+</button></span>
        <button class="btn sm-ico" data-editsheet hidden aria-label="עריכת המילים">✏️</button>
        <button class="btn primary sm-ico sm-exp" data-play hidden aria-label="מסך נגינה מלא"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg></button>
      </div>
      <div class="chips sm-strip" data-strip hidden></div>
      <div class="sm-ltools" data-ltools hidden>
        <span class="sm-split"><a class="btn small" target="_blank" rel="noopener" href="${links.first[1]}" data-chordsite>🔎 חפש ב-${links.first[0]}</a><span class="sm-dd"><button class="btn small" data-dd aria-label="אתרים נוספים"><i class="sm-car">▾</i></button>
          <span class="sm-menu end" role="menu">${links.rest.map((l) => `<a role="menuitem" target="_blank" rel="noopener" href="${l.href}" data-chordsite>${l.label}</a>`).join('')}</span></span></span>
        <button class="btn small" data-paste>📋 הדבק מחדש</button>
        <button class="btn small sm-red sm-clr" data-clearsheet aria-label="מחיקת המילים" title="מחיקת המילים">🗑️</button>
      </div>
      <div data-sheetview></div>
      <div class="sm-empty" data-empty hidden>${GHOST}
        <div class="sm-emsg"><b>אין מילים / אקורדים להצגה</b><small>מאתרים את השיר, מעתיקים וחוזרים להדביק כאן.</small>
          <span class="sm-split"><a class="btn primary" target="_blank" rel="noopener" href="${links.first[1]}" data-chordsite>🔎 חפש ב-${links.first[0]}</a><span class="sm-dd"><button class="btn primary" data-dd aria-label="אתרים נוספים"><i class="sm-car">▾</i></button>
            <span class="sm-menu end" role="menu">${links.rest.map((l) => `<a role="menuitem" target="_blank" rel="noopener" href="${l.href}" data-chordsite>${l.label}</a>`).join('')}</span></span></span>
          <span class="row sm-erow"><button class="btn" data-paste>📋 הדבקה מהירה</button><button class="btn" data-write>✏️ עריכה ידנית</button></span>
          <small class="sm-tip">אחרי שמדביקים, האקורדים ימלאו לבד גם את הלופ למאשאפ</small></div></div>
      <button class="btn primary block paste-big" data-paste hidden>📋 הדבק את המילים שהעתקת</button>
      <div data-sheetedit hidden style="margin-top:10px">
        <textarea class="input sheet-input" rows="12" dir="auto" data-sheet placeholder="       Am         F&#10;שורה ראשונה של השיר&#10;       C          G&#10;שורה שנייה…&#10;&#10;(אפשר גם [Am]ככה עם אקורדים בסוגריים)">${esc(song.sheet || '')}</textarea>
        <div class="row" style="margin-top:8px"><button class="btn primary" data-savesheet>שמירה</button><button class="btn ghost" data-cancelsheet>ביטול</button></div>
      </div>
    </div></div>

    <div class="sm-pane" data-pane="ma"><div class="card sm-card">
      <div class="sm-ch"><h3>לופ אקורדים למאשאפ</h3></div>
      <div data-mashup></div>
      <div data-loopedit hidden style="margin-top:10px">
        <p class="muted small" style="margin:0 0 6px">שורה לכל חלק, למשל <span class="chords-ltr">פזמון: C G Am F</span></p>
        <textarea class="input chords-ltr" rows="3" data-chords style="direction:ltr;text-align:left" placeholder="בית: Am F C G">${esc(sectionsToText(song.sections))}</textarea>
        <div class="row" style="margin-top:8px"><button class="btn primary" data-save>שמירת לופ</button><button class="btn ghost" data-cancelloop>ביטול</button></div>
      </div>
    </div></div>

    <div class="sm-pane" data-pane="rc"><div class="card sm-card"><div class="sm-ch"><h3>הקלטות של השיר</h3></div><div data-recs></div></div></div>

    <div class="sm-foot"><button class="btn block" data-close>סגור</button></div>`, (m, close) => {
    m.classList.add('song-modal');
    holdAwake('song'); // reading the chords – the screen shouldn't go dark mid-song
    // (the cover-morph opening was turned off: the sheet faded over the page instead of sliding up)
    const $ = (s) => m.querySelector(s);
    const urls = [];

    // ── tabs
    // the sheet keeps its full height on every tab (no jump when switching)
    m.classList.add('sm-tall');
    const showTab = (t) => {
      m.querySelectorAll('[data-tab]').forEach((b) => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-selected', b.dataset.tab === t); });
      m.querySelectorAll('[data-pane]').forEach((x) => x.classList.toggle('on', x.dataset.pane === t));
    };
    $('[data-tabs]').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); };

    // ── dropdowns: one open at a time, close on outside tap
    const closeMenus = (except) => m.querySelectorAll('.sm-dd.open').forEach((d) => d !== except && d.classList.remove('open'));
    m.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dd]');
      if (b) { const dd = b.parentElement; closeMenus(dd); dd.classList.toggle('open'); e.stopPropagation(); return; }
      if (!e.target.closest('.sm-menu') || e.target.closest('a, button:not([data-pl]):not([data-shownewpl]):not([data-addpl])')) closeMenus();
    });

    // ── header: heart, stars, loved → stats
    $('[data-fav]').onclick = async (e) => {
      const btn = e.currentTarget;
      song.favorite = !song.favorite;
      await db.put('songs', song);
      btn.classList.toggle('on', song.favorite);
      btn.innerHTML = song.favorite ? '❤️' : '🤍';
      btn.setAttribute('aria-label', song.favorite ? 'הסרה מהמועדפים' : 'הוספה למועדפים');
      toast(song.favorite ? 'נוסף למועדפים ❤️' : 'הוסר מהמועדפים');
      refresh();
    };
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
    $('[data-loved]')?.addEventListener('click', (e) => { const on = m.classList.toggle('stats-open'); e.currentTarget.setAttribute('aria-expanded', on); });

    // ── ⋯ menu: jam + playlists + loop + delete
    $('[data-addnow]').onclick = async () => { const ok = await addToCurrentJam(id); toast(ok ? 'נוסף לתור של הג׳אם 🔴' : 'השיר כבר בתור'); refresh(); };
    $('[data-assign]').onclick = () => { close(); assignToJam(song); };
    $('[data-vm]').onclick = () => recordInVoiceMemos();
    $('[data-recimport]').onclick = () => importRecording(song);
    $('[data-pls]').onclick = async (e) => {
      const b = e.target.closest('[data-pl]');
      if (!b) return;
      const pl = await db.get('playlists', b.dataset.pl);
      const has = pl.songIds.includes(id);
      pl.songIds = has ? pl.songIds.filter((x) => x !== id) : [...pl.songIds, id];
      await db.put('playlists', pl);
      b.setAttribute('aria-checked', !has);
      toast(has ? `הוסר מ"${pl.name}"` : `נוסף ל"${pl.name}" 🎶`);
      refresh();
    };
    $('[data-shownewpl]').onclick = () => { $('[data-newplrow]').hidden = false; $('[data-shownewpl]').hidden = true; $('[data-newpl]').focus(); };
    const addNew = async () => {
      const name = $('[data-newpl]').value.trim();
      if (!name) { $('[data-newpl]').focus(); return; }
      const pl = await db.put('playlists', { id: db.uid(), name, songIds: [id], forNext: false, createdAt: new Date().toISOString() });
      $('[data-pls]').insertAdjacentHTML('beforeend', `<button role="menuitemcheckbox" aria-checked="true" data-pl="${pl.id}"><i class="sm-ck"></i>${esc(name)}</button>`);
      $('[data-newpl]').value = ''; $('[data-newplrow]').hidden = true; $('[data-shownewpl]').hidden = false;
      toast(`נוצר "${name}" והשיר נוסף 🎶`);
      refresh();
    };
    $('[data-addpl]').onclick = addNew;
    $('[data-newpl]').onkeydown = (e) => e.key === 'Enter' && addNew();
    $('[data-del]').onclick = async () => { if (!(await deleteSong(song))) return; close(); refresh(); };

    // ── lyrics & chords
    const drawLyrics = () => {
      const has = !!song.sheet;
      const seq = chordsOf();
      const key = seq.length ? keyFromChords(seq) : null;
      $('[data-sheetview]').innerHTML = has ? `<div class="sheet sm-sheet" dir="${he ? 'rtl' : 'ltr'}">${renderSheet(song.sheet, { transpose })}</div>` : '';
      $('[data-empty]').hidden = has;
      $('[data-editsheet]').hidden = !has;
      $('[data-ltools]').hidden = !has;
      $('[data-play]').hidden = !has && !song.sections?.length;
      $('[data-keybox]').hidden = !has || !key;
      if (key) $('[data-key]').textContent = shortKey(key, transpose) + (transpose ? ` (${transpose > 0 ? '+' : ''}${transpose})` : '');
      const loop = loopOf();
      $('[data-strip]').hidden = !loop;
      $('[data-strip]').innerHTML = loop ? loop.map((c) => `<span class="chip hl">${chordName(transposeChord(c, transpose))}</span>`).join('') : '';
    };
    $('[data-tup]').onclick = () => { transpose = transpose >= 11 ? 0 : transpose + 1; drawLyrics(); keepTranspose(); };
    $('[data-tdown]').onclick = () => { transpose = transpose <= -11 ? 0 : transpose - 1; drawLyrics(); keepTranspose(); };
    const showEdit = (on) => { $('[data-sheetedit]').hidden = !on; $('[data-sheetview]').hidden = on; if (on) $('[data-empty]').hidden = true; else drawLyrics(); };
    const saveSheet = async (text) => {
      song.sheet = text.replace(/\r/g, '').replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim();
      let msg = 'המילים נשמרו 📜';
      if (song.sheet && !song.sections?.length) {
        const loop = guessLoop(song.sheet);
        if (loop) { song.sections = [{ name: 'מהשיר', chords: loop }]; $('[data-chords]').value = sectionsToText(song.sections); msg += ' · הלופ נוסף למאשאפ'; }
      }
      await db.put('songs', song);
      try { sessionStorage.removeItem(K('pendingSheet')); } catch { /* */ }
      $('[data-sheet]').value = song.sheet;
      showEdit(false);
      drawMashup();
      toast(msg);
    };
    $('[data-editsheet]').onclick = () => { showEdit(true); $('[data-sheet]').focus(); };
    // not happy with what was pasted: clear it and start over (the mashup loop stays)
    $('[data-clearsheet]').onclick = async () => {
      if (!(await confirmDialog('למחוק את המילים והאקורדים של השיר? הלופ למאשאפ נשאר.', 'כן, למחוק'))) return;
      song.sheet = ''; $('[data-sheet]').value = '';
      await db.put('songs', song);
      transpose = 0; delete song.transpose; await db.put('songs', song); showEdit(false);
      toast('המילים נמחקו. אפשר לחפש ולהדביק מחדש');
    };
    $('[data-write]').onclick = () => { showEdit(true); $('[data-sheet]').focus(); };
    $('[data-cancelsheet]').onclick = () => showEdit(false);
    $('[data-savesheet]').onclick = () => saveSheet($('[data-sheet]').value);
    const PENDING = K('pendingSheet');
    const pending = () => { try { return sessionStorage.getItem(PENDING) === id; } catch { return false; } };
    const setPending = (on) => { try { on ? sessionStorage.setItem(PENDING, id) : sessionStorage.removeItem(PENDING); } catch { /* */ } };
    const big = $('.paste-big');
    const showBig = () => { if (pending() && big) { big.hidden = false; big.classList.add('pop'); } };
    m.querySelectorAll('[data-chordsite]').forEach((a) => a.addEventListener('click', () => setPending(true)));
    // back from the chords site → offer the paste right away (iPhone needs a tap to read the clipboard)
    const onVis = () => { if (document.visibilityState === 'visible' && big?.isConnected) showBig(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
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
    $('[data-sheet]').addEventListener('paste', (e) => {
      const t = e.clipboardData?.getData('text'); if (!t) return;
      const { text, removed } = cleanPastedSheet(t, { title: song.title, artist: song.artist });
      if (!removed) return;
      e.preventDefault();
      const ta = e.target, a = ta.selectionStart, b = ta.selectionEnd;
      ta.value = ta.value.slice(0, a) + text + ta.value.slice(b);
      toast(`נוקו ${removed} שורות מיותרות מהאתר (האקורדים נשארו)`);
    });
    $('[data-play]').onclick = () => playMode(song, () => { transpose = song.transpose || 0; drawLyrics(); });

    // ── mashup
    const showLoopEdit = (on) => { $('[data-loopedit]').hidden = !on; $('[data-mashup]').hidden = on; if (on) $('[data-chords]').focus(); };
    function drawMashup() {
      const loop = loopOf();
      matches = matchesFor(loop);
      $('[data-macount]').textContent = matches.length || '';
      $('[data-mashup]').innerHTML = loop
        ? `<div class="chips" style="margin-bottom:8px">${loop.map((c) => `<span class="chip hl">${chordName(c)}</span>`).join('')}</div>
          ${matches.length ? `<div class="list" data-ml>${matches.map((x, i) => `<div class="item" data-m="${i}">${songArt(x.song)}<span class="grow"><span class="t">${esc(x.song.title)}</span><span class="s">${esc(x.song.artist)}${x.section?.name ? ' · ' + esc(x.section.name) : ''}</span></span><span class="match-score">${Math.round(x.score * 100)}%</span></div>`).join('')}</div>`
            : '<p class="muted small">עוד אין שיר אחר עם לופ דומה. ככל שתוסיפו אקורדים לשירים, יהיו יותר התאמות.</p>'}`
        : `<div class="sm-mempty"><div class="sm-mghost" aria-hidden="true">${'<div><i></i><span></span><em></em></div>'.repeat(3)}</div>
          <div class="sm-emsg"><b>המלצות למאשאפ יופיעו כאן</b><small>ברגע שיהיו לשיר אקורדים, נמצא שירים עם אותו לופ ונראה כמה הם מתאימים.</small>
          <small class="sm-q">לא רוצים לחכות? הוסיפו תבנית אקורדים ידנית וקבלו המלצות מיד.</small>
          <button class="btn primary" data-addloop>✏️ הוספת תבנית אקורדים</button></div></div>`;
      const ml = $('[data-ml]');
      if (ml) hydrateArt([...ml.children], matches.map((x) => x.song));
    }
    $('[data-mashup]').onclick = async (e) => {
      if (e.target.closest('[data-addloop]')) { showLoopEdit(true); return; }
      const it = e.target.closest('[data-m]');
      if (!it) return;
      const next = await ensureSong(matches[+it.dataset.m].song);
      close();
      openSong(next.id, { trail: [...trail, { id: song.id, title: song.title }] });
    };
    $('[data-editloop]').onclick = () => { showTab('ma'); showLoopEdit(true); };
    $('[data-cancelloop]').onclick = () => showLoopEdit(false);
    $('[data-save]').onclick = async () => {
      song.sections = textToSections($('[data-chords]').value);
      await db.put('songs', song);
      $('[data-chords]').value = sectionsToText(song.sections);
      showLoopEdit(false); drawMashup(); drawLyrics();
      toast('הלופ נשמר 🎸');
    };

    // ── recordings: tab + players
    const drawRecs = () => {
      $('[data-rctab]').hidden = !recs.length;
      $('[data-rcn]').textContent = recs.length;
      const rc = $('[data-reccount]'); if (rc) rc.textContent = recs.length || '–';
      urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
      $('[data-recs]').innerHTML = recs.map((r, i) => {
        const u = URL.createObjectURL(r.blob); urls.push(u);
        const bars = waveBars(r.id, i ? 30 : 46).map((h) => `<i style="height:${h}%"></i>`).join('');
        const ext = extOf(r), nm = safeFile(baseName(r));
        const acts = `<span class="sm-racts"><button class="sm-rb" data-share="${i}" aria-label="שיתוף">📤</button>
          <span class="sm-dd"><button class="sm-rb" data-dd aria-label="עוד להקלטה"><i class="sm-dots"></i></button><span class="sm-menu end" role="menu">
            <button role="menuitem" data-rename="${i}">✏️ שינוי שם</button>
            <a role="menuitem" href="${u}" download="${esc(nm)}.${ext}" data-dl>📥 הורדה (${ext.toUpperCase()})</a>
            ${ext === 'm4a' ? `<a role="menuitem" href="${u}" download="${esc(nm)}.m4r">🔔 הורדה כרינגטון (M4R)</a>` : ''}
            ${ext !== 'mp3' ? `<button role="menuitem" data-mp3="${i}">🎵 הורדה כ-MP3</button>` : ''}
            <hr><button role="menuitem" class="sm-red" data-delrec="${i}">🗑️ מחיקת ההקלטה</button></span></span></span>`;
        const sub = `${recDate(r)} · ${fmtSize(r.size || r.blob.size)}`;
        return i === 0
          ? `<div class="sm-rp big" data-rp="${i}"><audio preload="metadata" src="${u}"></audio>
              <div class="sm-rtop"><span class="grow"><b>${esc(baseName(r))}</b><small>${esc(sub)}</small></span>${acts}</div>
              <div class="sm-wave" data-wave>${bars}</div>
              <div class="sm-rctl"><button class="sm-play" data-pp aria-label="ניגון"><span class="pi">▶</span><span class="pa">❚❚</span></button><span class="sm-tm"><b data-cur>0:00</b> / <span data-dur>–:––</span></span><span class="grow"></span><button class="sm-spd" data-spd>1×</button></div></div>`
          : `<div class="sm-rp" data-rp="${i}"><audio preload="metadata" src="${u}"></audio><button class="sm-play sm" data-pp aria-label="ניגון"><span class="pi">▶</span><span class="pa">❚❚</span></button>
              <span class="grow sm-rmid"><b>${esc(baseName(r))}</b><small class="muted">${esc(sub)}</small><span class="sm-wave sm" data-wave>${bars}</span></span><span class="sm-tm"><b data-cur>0:00</b> / <span data-dur>–:––</span></span>${acts}</div>`;
      }).join('') + (recs.length ? `<p class="muted small sm-recnote">${recs.length === 1 ? 'הקלטה אחת' : `${recs.length} הקלטות`} · ${fmtSize(recs.reduce((a, r) => a + (r.size || r.blob.size), 0))}. ההקלטות נשמרות רק בטלפון הזה, אז כדאי לגבות מדי פעם.</p>` : '');
      m.querySelectorAll('[data-rp]').forEach((rp) => {
        const au = rp.querySelector('audio'), bars = [...rp.querySelectorAll('[data-wave] i')];
        const paint = () => {
          const d = au.duration, k = Number.isFinite(d) && d > 0 ? Math.round(bars.length * au.currentTime / d) : 0;
          bars.forEach((b, j) => b.classList.toggle('on', j < k));
          rp.querySelector('[data-cur]').textContent = fmtSec(au.currentTime);
          rp.querySelector('[data-dur]').textContent = fmtSec(au.duration);
        };
        ['timeupdate', 'loadedmetadata', 'durationchange'].forEach((ev) => au.addEventListener(ev, paint));
        au.addEventListener('play', () => { m.querySelectorAll('[data-rp] audio').forEach((o) => o !== au && o.pause()); rp.classList.add('on'); });
        au.addEventListener('pause', () => rp.classList.remove('on'));
        au.addEventListener('ended', () => { rp.classList.remove('on'); au.currentTime = 0; paint(); });
        rp.querySelector('[data-pp]').onclick = () => (au.paused ? au.play() : au.pause());
        rp.querySelector('[data-wave]').onclick = (e) => { const d = au.duration; if (!Number.isFinite(d)) return; const r = e.currentTarget.getBoundingClientRect(); au.currentTime = d * Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); paint(); };
        const spd = rp.querySelector('[data-spd]');
        if (spd) spd.onclick = () => { const s = [1, 1.25, 1.5, .75]; const n = s[(s.indexOf(au.playbackRate) + 1) % s.length]; au.playbackRate = n; spd.textContent = n + '×'; };
      });
    };
    // save a changed recording where it lives: the running jam's draft, or the saved media
    const storeRec = async (r, remove = false) => {
      if (r.inDraft) {
        const d = await loadDraft();
        d.media = remove ? d.media.filter((x) => x.id !== r.id) : d.media.map((x) => (x.id === r.id ? { ...x, name: r.name } : x));
        await saveDraft(d);
      } else if (remove) await db.del('media', r.id);
      else { const { inDraft, ...plain } = r; await db.put('media', plain); }
      recs = await loadRecs();
      drawRecs();
      if (!recs.length) showTab('ly');
      refresh();
    };
    $('[data-recs]').addEventListener('click', async (e) => {
      const sh = e.target.closest('[data-share]');
      if (sh) {
        const r = recs[+sh.dataset.share];
        const file = new File([r.blob], `${safeFile(baseName(r))}.${extOf(r)}`, { type: r.mime || r.blob.type });
        try {
          if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: baseName(r) });
          else { sh.closest('[data-rp]').querySelector('[data-dl]').click(); toast('אי אפשר לשתף מכאן, ההקלטה ירדה למכשיר'); }
        } catch (err) { if (err?.name !== 'AbortError') toast('השיתוף לא הצליח'); }
        return;
      }
      const rn = e.target.closest('[data-rename]');
      if (rn) {
        const r = recs[+rn.dataset.rename];
        modal(`<h2>שם להקלטה</h2><input class="input" data-nm maxlength="80" value="${esc(baseName(r))}" aria-label="שם ההקלטה">
          <div class="row" style="margin-top:12px"><button class="btn primary" data-ok>שמירה</button><button class="btn ghost" data-no>ביטול</button></div>`, (mm, cl) => {
          const inp = mm.querySelector('[data-nm]');
          setTimeout(() => { inp.focus(); inp.select(); }, 60);
          const ok = async () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } r.name = `${v}.${extOf(r)}`; cl(); await storeRec(r); toast('השם עודכן'); };
          mm.querySelector('[data-ok]').onclick = ok;
          inp.onkeydown = (ev) => ev.key === 'Enter' && ok();
          mm.querySelector('[data-no]').onclick = cl;
        });
        return;
      }
      const mp = e.target.closest('[data-mp3]');
      if (mp) {
        const r = recs[+mp.dataset.mp3];
        toast('ממיר ל-MP3… זה לוקח כמה שניות');
        try {
          const { toMp3 } = await import('../mp3.js');
          const out = await toMp3(r.blob);
          const u = URL.createObjectURL(out);
          const a = document.createElement('a'); a.href = u; a.download = `${safeFile(baseName(r))}.mp3`; document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(u), 60000);
          toast(`ה-MP3 מוכן (${fmtSize(out.size)}) 🎵`);
        } catch (err) { console.warn(err); toast('ההמרה ל-MP3 לא הצליחה בטלפון הזה'); }
        return;
      }
      const dl = e.target.closest('[data-delrec]');
      if (dl) {
        const r = recs[+dl.dataset.delrec];
        if (!(await confirmDialog(`למחוק את "${baseName(r)}"? אי אפשר לשחזר את ההקלטה אחרי המחיקה.`, 'כן, למחוק'))) return;
        m.querySelectorAll('[data-rp] audio').forEach((a) => a.pause());
        await storeRec(r, true);
        toast('ההקלטה נמחקה');
      }
    });

    // ── record button: the app-wide recorder, so the take keeps going after this sheet closes
    const recBtn = $('[data-rec]'), recTxt = $('[data-rect]');
    let recTick = 0;
    const paintRec = () => {
      const mine = isRecording(id), other = isRecording() && !mine;
      recBtn.classList.toggle('on', mine);
      clearInterval(recTick);
      if (mine) { const t = () => { recTxt.textContent = `מקליט… ${fmtRec(recElapsed())}`; }; t(); recTick = setInterval(t, 500); }
      else recTxt.textContent = other ? 'מקליט שיר אחר' : 'הקלט';
    };
    const offRec = onRec(async (ev) => {
      if (!m.isConnected) return;
      paintRec();
      if (ev.type === 'saved' && ev.item.songId === id) { recs = await loadRecs(); drawRecs(); showTab('rc'); }
    });
    recBtn.onclick = async () => {
      if (isRecording(id)) { stopRec(); return; }
      if (isRecording()) { openRecSheet(); return; }
      await startRec(song);
    };
    paintRec();

    $('[data-close]').onclick = close;
    // cleanup when the modal goes away (closing, or a route change wiping it)
    new MutationObserver((_, obs) => {
      if (m.isConnected) return;
      obs.disconnect();
      clearInterval(recTick); offRec();
      m.querySelectorAll('audio').forEach((a) => a.pause());
      setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 1000);
      document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis);
    }).observe(document.body, { childList: true, subtree: true });

    drawLyrics(); drawMashup(); drawRecs(); showBig();
    if (opts.tab) showTab(opts.tab);
    if (back) $('[data-back]').onclick = () => { close(); openSong(back.id, { trail: trail.slice(0, -1), tab: 'ma' }); };
    // no cover yet: look it up and put it in the header
    if (!song.artwork) artworkFor(song).then((url) => {
      if (!url || !m.isConnected) return;
      song.artwork = url;
      const ph = m.querySelector('.sm-id > span.art'), hd = m.querySelector('.sm-hd');
      const im = new Image(); im.className = 'art lg art-in'; im.alt = '';
      im.onload = () => { ph?.replaceWith(im); hd.style.setProperty('--cov', `url('${url}')`); hd.classList.add('has-cov'); };
      im.src = artSize(url, 300);
    });
    if (opts.focus === 'lyrics') {
      const card = $('[data-lyricscard]');
      setTimeout(() => { m.scrollTo({ top: card.offsetTop - 12, behavior: 'smooth' }); card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 1800); }, 350);
    }
  }, () => releaseAwake('song'));
}

/** Full-screen performance view with auto-scroll, font size, transpose and screen wake-lock. */
export function playMode(song, onClose) {
  const he = song.lang === 'he';
  const text = song.sheet || (song.sections || []).map((s) => `${s.name ? s.name + ':' : ''}\n${s.chords}`).join('\n\n');
  let speed = song.scrollSpeed ?? 20; // px per second
  let font = song.fontSize ?? 22;
  let transpose = song.transpose || 0, playing = false, raf = 0, lastT = 0, acc = 0;

  const ov = document.createElement('div');
  ov.className = 'play-mode';
  ov.innerHTML = `
    <div class="pm-top"><button class="pm-btn" data-x aria-label="סגור">✕</button>
      <div class="grow pm-title"><b>${esc(song.title)}</b><span>${esc(song.artist)}</span></div>
      <button class="pm-recchip" data-recchip hidden aria-label="פתח את ההקלטה"><i></i><span data-rectime>0:00</span></button>
      <button class="pm-btn" data-tdown aria-label="טון למטה">♭</button><span class="pm-val" data-tval>0</span><button class="pm-btn" data-tup aria-label="טון למעלה">♯</button>
    </div>
    <div class="pm-scroll" data-scroll><div class="sheet pm-sheet" dir="${he ? 'rtl' : 'ltr'}" data-sheet></div><div style="height:70vh"></div></div>
    <div class="pm-shelf" data-shelf hidden>
      <span class="pm-sdot"></span><span class="pm-stime" data-rectime>0:00</span>${waveHTML(30)}
      <button class="pm-spause" data-spause aria-label="השהה">❚❚</button>
      <button class="pm-sstop" data-sstop aria-label="עצור ושמור"></button>
    </div>
    <div class="pm-bar">
      <button class="pm-fab" data-pmrec aria-label="החזיקו כדי להקליט"><svg class="pm-ring" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23"/><circle class="pm-ringfill" cx="26" cy="26" r="23"/></svg><span class="pm-fcore"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></span></button>
      <span class="pm-hint" data-pmhint>החזיקו כדי להקליט</span>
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
  const persist = () => { song.scrollSpeed = speed; song.fontSize = font; if (transpose) song.transpose = transpose; else delete song.transpose; db.put('songs', song); };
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
    if (on) raf = requestAnimationFrame(step);
  }
  // keep the screen awake the whole time this view is open (even before pressing play)
  holdAwake('play');

  // recording from the chords screen: it keeps going after leaving (see bgrec.js)
  const paintRec = () => {
    const mine = isRecording(song.id), other = isRecording() && !mine;
    const paused = mine && !!recording().pausedAt;
    ov.classList.toggle('pm-recording', mine);
    ov.classList.toggle('pm-paused', paused);
    $('[data-shelf]').hidden = !mine;
    $('[data-spause]').textContent = paused ? '▶' : '❚❚';
    $('[data-spause]').setAttribute('aria-label', paused ? 'המשך' : 'השהה');
    $('[data-pmrec]').setAttribute('aria-label', other ? 'מקליט שיר אחר' : 'החזיקו כדי להקליט');
    // the header chip is for a recording of another song; this song's time is on the shelf
    $('[data-recchip]').hidden = !other;
  };
  const offRec = onRec(paintRec);
  paintRec();
  // the floating mic: hold it until the ring closes, only then recording starts
  const fab = $('[data-pmrec]'), hint = $('[data-pmhint]');
  const HOLD = 900;
  let holdT = 0, downAt = 0, hintT = 0;
  const ringBack = () => { fab.classList.remove('holding'); clearTimeout(holdT); holdT = 0; };
  fab.addEventListener('contextmenu', (e) => e.preventDefault());
  fab.addEventListener('pointerdown', (e) => {
    if (isRecording()) return; // another song is recording: a tap opens its recorder
    e.preventDefault();
    try { fab.setPointerCapture(e.pointerId); } catch { /* */ }
    downAt = Date.now();
    hint.classList.remove('on');
    fab.classList.add('holding');
    holdT = setTimeout(async () => {
      holdT = 0; fab.classList.remove('holding'); fab.classList.add('done');
      navigator.vibrate?.(25);
      setTimeout(() => fab.classList.remove('done'), 400);
      await startRec(song);
    }, HOLD);
  });
  fab.addEventListener('pointerup', () => {
    if (!holdT) return;
    const short = Date.now() - downAt < 350;
    ringBack();
    if (short) { hint.classList.add('on'); clearTimeout(hintT); hintT = setTimeout(() => hint.classList.remove('on'), 1800); }
  });
  fab.addEventListener('pointercancel', ringBack);
  fab.onclick = () => { if (isRecording() && !isRecording(song.id)) openRecSheet(); };
  fab.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !isRecording()) { e.preventDefault(); startRec(song); } });
  $('[data-spause]').onclick = () => togglePause();
  $('[data-sstop]').onclick = async () => { const item = await stopRec(); if (item) openRecSheet(item, song); };
  $('[data-recchip]').onclick = () => openRecSheet();
  const close = () => {
    offRec();
    setPlaying(false); persist();
    releaseAwake('play');
    onClose?.();
    document.body.style.overflow = '';
    ov.remove();
  };
  $('[data-x]').onclick = close;
  $('[data-toggle]').onclick = () => setPlaying(!playing);
  $('[data-speed]').oninput = (e) => { speed = +e.target.value; };
  $('[data-speed]').onchange = persist;
  $('[data-fup]').onclick = () => { font = Math.min(44, font + 2); draw(); persist(); };
  $('[data-fdown]').onclick = () => { font = Math.max(14, font - 2); draw(); persist(); };
  $('[data-tup]').onclick = () => { transpose = transpose >= 11 ? 0 : transpose + 1; draw(); persist(); };
  $('[data-tdown]').onclick = () => { transpose = transpose <= -11 ? 0 : transpose - 1; draw(); persist(); };
  // tap on the lyrics = pause / resume (handy while playing)
  scroller.addEventListener('click', () => setPlaying(!playing));
  // manual dragging pauses auto-scroll briefly
  scroller.addEventListener('touchstart', () => { if (playing) { cancelAnimationFrame(raf); lastT = 0; } }, { passive: true });
  scroller.addEventListener('touchend', () => { if (playing) raf = requestAnimationFrame(step); }, { passive: true });
  window.addEventListener('hashchange', close, { once: true });
  draw();
}
