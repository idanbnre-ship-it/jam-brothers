// Song screen (modal): header (art, stars, heart) + actions (record · listen · more), tabs for lyrics & chords /
// mashup / recordings, and the full-screen "play now" mode.
import { coverTint, glowOf, coverPalette } from '../nowviz.js';
import { growFromCard } from '../motion.js';
import * as db from '../db.js';
import { autoScroll } from '../autoscroll.js';
import { computeStats, mashupPool, songKey, ensureSong, artworkFor } from '../store.js';
import { artSize, modal, esc, songArt, fmtDate, toast, refresh, confirmDialog, stars, daysAgo, hydrateArt } from '../ui.js';
import { parseProgression, progName, keyFromChords, chordName, findMatches, detectLoop, transpose as transposeChord } from '../music.js';
import { ChordListener } from '../chords.js';
import { ic } from '../icons.js';
import { playChords, stopChords } from '../chordplay.js';
import { FONTS, lyricsFont, setLyricsFont } from '../lyricsfont.js';
import { renderSheet, fixHebrewMojibake, sheetChords, guessLoop, writtenLoops, cleanPastedSheet, hasChordsIn, lyricsFrom, playText } from '../sheet.js';
import { holdAwake, releaseAwake } from '../wake.js';
import { K, skipDeleteConfirm, setSkipDeleteConfirm } from '../config.js';
import { listPlanned, savePlanned, loadDraft, saveDraft, hasContent, addToCurrentJam, playInCurrentJam } from '../jamdraft.js';
import { LS_ICON, searching, onLyricsJob, startLyricsJob, searchSongLyrics, renameSong } from '../autolyrics.js';
import { previewFor, togglePreview, stopPreview } from '../preview.js';
import { toastUndo, recRow, mountRecs, loadAllRecs, heroFirst, fmtSec, waveBars, fmtSize } from '../recplayer.js';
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

const shortKey = (k, t = 0) => (k ? chordName({ root: (k.root + t + 120) % 12, quality: k.mode === 'min' ? 'min' : 'maj' }) : '');
export { fmtSec, waveBars };
export function searchLinks(song) {
  // a Hebrew song: its name with the artist only when the artist is written in Hebrew (a Latin spelling finds nothing there)
  const he = song.lang === 'he', artist = !he || /[\u0590-\u05FF]/.test(song.artist || '') ? song.artist || '' : '';
  const q = `${song.title} ${artist}`.trim();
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
  // words that arrived in a broken Hebrew encoding are put right once, and saved that way
  if (song.sheet && fixHebrewMojibake(song.sheet) !== song.sheet) { song.sheet = fixHebrewMojibake(song.sheet); db.put('songs', song); }
  const links = searchLinks(song);
  const sesDate = new Map(st.sessions.map((x) => [x.id, x.date]));
  const draft = await loadDraft();
  const live = !!draft?.ses?.startedAt;
  const onHome = (await db.kvGet('homePicks', [])).includes(id); // is it one of "הבחירות שלך" on the home screen
  const loadRecs = async () => heroFirst(await loadAllRecs((m) => m.songId === id));
  let recs = await loadRecs();
  const chordsOf = () => (song.chords ? sheetChords(song.chords) : (song.sections || []).flatMap((s) => parseProgression(s.chords)));
  const loopOf = () => { const sec = song.sections?.find((s) => parseProgression(s.chords).length >= 2); if (sec) return parseProgression(sec.chords); const g = !song.noGuess && song.chords && guessLoop(song.chords); return g ? parseProgression(g) : null; };
  const loopsOf = () => {
    const secs = (song.sections || []).filter((x) => parseProgression(x.chords).length >= 2).map((x) => ({ name: x.name || 'לופ', loop: parseProgression(x.chords) }));
    if (secs.length) return secs;
    const g = !song.noGuess && song.chords && guessLoop(song.chords);
    return g ? [{ name: 'מהאקורדים', loop: parseProgression(g), guessed: true }] : [];
  };
  let loopIdx = 0;
  const pool = await mashupPool();
  const matchesFor = (loop) => (loop ? findMatches(loop, pool).filter((m) => songKey(m.song.title, m.song.artist) !== songKey(song.title, song.artist)).slice(0, 12) : []);
  // the key you play it in is remembered per song (song.transpose), here and in the full-screen view
  let transpose = song.transpose || 0;
  // the מילים tab: a switch between the words and the chords (opens on the chords when the song has them)
  let mode = opts.focus === 'lyrics' || !song.chords ? 'ly' : 'ch';
  const lyText = () => song.sheet || (song.chords ? lyricsFrom(song.chords) : '');
  const cur = () => (mode === 'ch' ? song.chords || '' : lyText());
  let target = mode; // where the editor saves: 'ly', 'ch', or 'auto' (a paste goes by whether it has chords)
  const keepTranspose = () => { if ((song.transpose || 0) === transpose) return; song.transpose = transpose || undefined; if (!transpose) delete song.transpose; db.put('songs', song); };
  // loops written by hand (or heard) can disagree with the chords on the page: "משוך מהאקורדים" rebuilds them from the written chords
  const MIC = /^מהמיקרופון/;
  const writtenSecs = () => (song.chords ? writtenLoops(song.chords) : []);
  const pullNeeded = () => { const w = writtenSecs(); if (!w.length) return false; const have = (song.sections || []).filter((x) => !MIC.test(x.name || '')).map((x) => progName(parseProgression(x.chords))); return w.some((x) => !have.includes(x.chords)) || have.some((h) => !w.some((x) => x.chords === h)); };
  let matches = matchesFor(loopOf());
  const cover = song.artwork ? `style="--cov:url('${esc(artSize(song.artwork, 300))}')"` : '';
  const trail = opts.trail || [];
  const back = trail[trail.length - 1];
  const list = opts.list || null, idx = list ? list.indexOf(id) : -1, nav = idx >= 0 && list.length > 1;
  const recDate = (m) => fmtDate(sesDate.get(m.sessionId) || (m.createdAt || '').slice(0, 10), false);

  // wide screens dock the card beside the list: opening another song replaces the open one
  if (matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine)').matches) document.querySelectorAll('#modal-root > .modal-backdrop:has(> .song-modal)').forEach((w) => w.remove());
  modal(`
    <div class="sm-hd ${song.artwork ? 'has-cov' : ''}" ${cover}>
      <div class="sm-grip" aria-hidden="true"></div>
      ${back ? `<button class="sm-back" data-back><span class="sm-back-ar" aria-hidden="true">→</span><span class="sm-back-t">חזרה ל-<b>${esc(back.title)}</b></span></button>` : ''}
      <div class="sm-id"><span class="sm-art" data-pvart>${songArt(song, 'lg')}</span>
        <div class="grow sm-tt"><h2>${esc(song.title)}</h2><div class="muted">${esc(song.artist)}</div>
          <div class="sm-rate">${stars(song.rating || 0, 'data-rating title="כמה אני אוהב את השיר"')}</div></div>
        <button class="sm-heart ${song.favorite ? 'on' : ''}" data-fav aria-label="${song.favorite ? 'הסרה מהמועדפים' : 'הוספה למועדפים'}">${song.favorite ? '❤️' : '🤍'}</button>
      </div>
      ${plays > LOVED_MIN ? `<button class="sm-alert" data-loved aria-expanded="false"><span class="sm-bulb" aria-hidden="true"></span><span class="grow"><b>שיר אהוב!</b> נוגן ${plays} פעמים :)</span><i class="sm-car">▾</i></button>
      <div class="sm-stats" data-stats><div><div class="sm-wr">
        <div class="c1"><b>${plays}</b><span>פעמים ניגנו</span></div>
        <div class="c2"><b data-reccount>${recs.length || '–'}</b><span>הקלטות</span></div>
        <div class="c3"><b>${lastPlayed(p?.last)}</b><span>פעם אחרונה</span></div></div></div></div>` : ''}
    </div>

    <div class="sm-tabrow">
    <div class="seg sm-tabs" data-tabs role="tablist">
      <button class="on" data-tab="ly" role="tab">📝 מילים</button>
      <button data-tab="ma" role="tab">🎶 מאשאפ<em class="sm-badge" data-macount></em></button>
      <button data-tab="rc" role="tab" data-rctab>🎙️ הקלטות<em class="sm-badge sm-rcn" data-rcn></em></button>
    </div>
        <span class="sm-dd sm-more"><button class="btn sm-ico" data-dd aria-haspopup="menu" aria-label="עוד: האזנה, מילים, הוספה לג׳אם ולפלייליסט, מחיקה"><i class="sm-dots"></i></button>
          <span class="sm-menu end" role="menu" data-more>
            <span class="sm-mh">האזנה</span>
            <a role="menuitem" target="_blank" rel="noopener" href="${song.spotifyId ? `https://open.spotify.com/track/${esc(song.spotifyId)}` : `https://open.spotify.com/search/${q}`}">🟢 Spotify</a>
            <a role="menuitem" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${q}">▶ YouTube</a>
            <a role="menuitem" target="_blank" rel="noopener" href="https://music.apple.com/search?term=${q}">🎵 Apple Music</a>
            <span data-lmenu hidden><span class="sm-mh">מילים</span><a role="menuitem" target="_blank" rel="noopener" href="${links.first[1]}" data-chordsite data-lsite hidden>🔎 חפש ב-${links.first[0]}</a><button role="menuitem" data-paste>📋 הדבק מחדש</button><button role="menuitem" data-structure hidden>🧩 חלוקה לבית ופזמון</button><button role="menuitem" data-editsheet>✏️ עריכת <span data-lwhat>המילים</span></button><button role="menuitem" class="sm-red" data-clearsheet>🗑️ מחיקת <span data-lwhat>המילים</span></button></span>
            <span class="sm-mh">הוספה</span>
            <button role="menuitem" data-addnow>🔴 ${live ? 'לתור של הג׳אם עכשיו' : 'לג׳אם עכשיו (פותח ג׳אם)'}</button>
            <button role="menuitem" data-addhome>📍 ${onHome ? 'הסר ממסך הבית' : 'הוסף למסך הבית'}</button>
            <span class="sm-mh">פלייליסטים</span>
            <span data-pls>${st.playlists.map((pl) => `<button role="menuitemcheckbox" aria-checked="${pl.songIds.includes(id)}" data-pl="${pl.id}"><i class="sm-ck"></i>${esc(pl.name)}</button>`).join('')}</span>
            <span class="sm-newpl" data-newplrow hidden><input class="input" data-newpl placeholder="שם הפלייליסט…"><button class="btn small" data-addpl>הוסף</button></span>
            <button role="menuitem" class="sm-new" data-shownewpl>＋ פלייליסט חדש…</button>
            <span class="sm-mh">הקלטה</span>
            <button role="menuitem" data-vm>📱 הקלט ברשמקול</button>
            <button role="menuitem" data-recimport>📥 ייבוא הקלטה לשיר</button>
            <hr>
            <button role="menuitem" data-rename>✏️ שינוי שם השיר</button>
            <button role="menuitem" data-editloop>✏️ עריכת לופ למאשאפ</button>
            <button role="menuitem" class="sm-red" data-del>🗑️ מחיקה מהשירים</button>
          </span></span>
    </div>

    <div class="sm-pane on" data-pane="ly">
      <div class="sm-ch sm-lbar" data-lbar>
        <button class="sm-tg" data-lmode role="switch" aria-checked="false"><span>אקורדים</span><i aria-hidden="true"><u></u></i></button>
        <span class="sm-dd sm-lfdd"><button class="btn small sm-lf" data-dd aria-haspopup="menu" aria-label="גופן המילים">Aa</button>
          <span class="sm-menu" role="menu"><span class="sm-mh">גופן המילים</span>${FONTS.map(([f, name]) => `<button role="menuitemradio" data-lf="${f}" aria-checked="${lyricsFont() === f}"><i class="sm-ck"></i><span class="sm-lfs lf-${f}">${name}</span></button>`).join('')}</span></span>
        <span class="sm-split" data-ltools hidden><a class="btn small" target="_blank" rel="noopener" href="${links.first[1]}" data-chordsite aria-label="חפש ב-${links.first[0]}">🔎<span class="sm-sl" dir="auto">${links.first[0]}</span></a><span class="sm-dd"><button class="btn small" data-dd aria-label="אתרים נוספים"><i class="sm-car">▾</i></button>
          <span class="sm-menu end" role="menu">${links.rest.map((l) => `<a role="menuitem" target="_blank" rel="noopener" href="${l.href}" data-chordsite>${l.label}</a>`).join('')}</span></span></span>
        <span class="grow"></span>
        <span class="sm-key" data-keybox hidden><button data-tdown aria-label="טון למטה">−</button><b data-key></b><button data-tup aria-label="טון למעלה">+</button></span>
        <button class="btn sm-ico sm-exp" data-play hidden aria-label="מסך נגינה מלא"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg></button>
        <button class="btn primary sm-ico sm-go" data-playnow hidden aria-label="נגן עכשיו: השיר הנוכחי בג׳אם, במסך נגינה מלא">${ic('guitar')}</button>
      </div>
      <div class="card sm-card" data-lyricscard>
      <div class="chips sm-strip" data-strip hidden></div>
      <div data-sheetview></div>
      <div class="sm-empty" data-empty hidden>${GHOST}
        <div class="sm-emsg sm-looking" data-looking hidden><i class="sm-lsic">${LS_ICON}</i><b>מחפש מילים לשיר…</b><small>זה לוקח כמה שניות. אפשר להמשיך בינתיים.</small></div>
        <div class="sm-emsg" data-emsg><b>אין עדיין מילים לשיר</b><small>אפשר לחפש במאגר המילים, או למצוא את השיר, להעתיק ולהדביק כאן.</small>
          <button class="btn sm-findnow" data-findnow>${LS_ICON} חפש מילים עכשיו</button>
          <span class="sm-split"><a class="btn primary" target="_blank" rel="noopener" href="${links.first[1]}" data-chordsite>🔎 חפש ב-${links.first[0]}</a><span class="sm-dd"><button class="btn primary" data-dd aria-label="אתרים נוספים"><i class="sm-car">▾</i></button>
            <span class="sm-menu end" role="menu">${links.rest.map((l) => `<a role="menuitem" target="_blank" rel="noopener" href="${l.href}" data-chordsite>${l.label}</a>`).join('')}</span></span></span>
          <span class="row sm-erow"><button class="btn" data-paste>📋 הדבקה מהירה</button><button class="btn" data-write>✏️ עריכה ידנית</button></span>
        </div>
        <div class="sm-emsg sm-lsrch" data-lsrch hidden></div></div>
      <div class="sm-empty sm-chempty" data-chempty hidden>${GHOST}
        <div class="sm-emsg"><b>אין עדיין אקורדים לשיר</b><small>מוצאים את השיר באחד מאתרי האקורדים, מעתיקים וחוזרים להדביק כאן.</small>
          <span class="sm-split"><a class="btn primary" target="_blank" rel="noopener" href="${links.first[1]}" data-chordsite>🔎 חפש ב-${links.first[0]}</a><span class="sm-dd"><button class="btn primary" data-dd aria-label="אתרים נוספים"><i class="sm-car">▾</i></button>
            <span class="sm-menu end" role="menu">${links.rest.map((l) => `<a role="menuitem" target="_blank" rel="noopener" href="${l.href}" data-chordsite>${l.label}</a>`).join('')}</span></span></span>
          <span class="row sm-erow"><button class="btn" data-paste>📋 הדבקה מהירה</button><button class="btn" data-write>✏️ עריכה ידנית</button></span>
          <small class="sm-tip">אחרי שמדביקים, האקורדים ימלאו לבד גם את הלופ למאשאפ</small></div></div>
      <button class="btn primary block paste-big" data-paste hidden>📋 הדבק את המילים שהעתקת</button>
      <div class="sm-sheetedit" data-sheetedit hidden>
        <div class="row sm-editbar"><button class="btn primary" data-savesheet>שמירה</button><button class="btn ghost" data-cancelsheet>ביטול</button></div>
        <textarea class="input sheet-input" rows="12" dir="auto" data-sheet placeholder="       Am         F&#10;שורה ראשונה של השיר&#10;       C          G&#10;שורה שנייה…&#10;&#10;(אפשר גם [Am]ככה עם אקורדים בסוגריים)">${esc(song.sheet || '')}</textarea>
      </div>
    </div></div>

    <div class="sm-fabwrap" data-fabwrap><button class="sm-fab" data-full hidden aria-label="מסך נגינה מלא"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg></button></div>
    <div class="sm-pane" data-pane="ma"><div class="card sm-card">
      <div class="sm-ch"><h3>לופ אקורדים למאשאפ</h3></div>
      <div data-mashup></div>
      <div data-loopedit hidden style="margin-top:10px">
        <p class="muted small" style="margin:0 0 6px">שורה לכל חלק, למשל <span class="chords-ltr">פזמון: C G Am F</span></p>
        <p class="small sm-loophint" data-loophint hidden>שמנו רצף לדוגמה: לחצו ״הוסף״ ותראו אילו שירים מתחברים אליו. אפשר גם לשנות לאקורדים של השיר, או לבחור דוגמה:</p>
        <div class="chips sm-loopex chords-ltr" data-loopex>${['C G Am F', 'Am F C G', 'G D Em C', 'Dm G C'].map((x) => `<button type="button" class="chip" data-ex="${x}">${x}</button>`).join('')}</div>
        <textarea class="input chords-ltr" rows="3" data-chords style="direction:ltr;text-align:left" placeholder="בית: Am F C G">${esc(sectionsToText(song.sections))}</textarea>
        <div class="row" style="margin-top:8px"><button class="btn primary" data-save>שמירת לופ</button><button class="btn ghost" data-cancelloop>ביטול</button></div>
      </div>
    </div></div>

    <div class="sm-pane" data-pane="rc"><div class="card sm-card"><div class="sm-ch sm-rchead"><h3>הקלטות של השיר</h3><button class="btn sm-rec" data-rec><span class="sm-dot"></span><span data-rect>הקלט</span></button></div><div class="sm-reclive" data-reclive hidden></div><div data-recs></div></div></div>

    <div class="sw-dots sm-pager" data-pager aria-hidden="true"><i class="on"></i><i></i><i></i></div>

    <div class="sm-foot">${nav ? `<div class="sm-nav"><button class="btn sm-nb" data-nav="-1" aria-label="השיר הקודם" ${idx === 0 ? 'disabled' : ''}>→</button>
      <button class="btn grow" data-close>סגור<small class="sm-pos">${idx + 1} מתוך ${list.length}</small></button>
      <button class="btn sm-nb" data-nav="1" aria-label="השיר הבא" ${idx === list.length - 1 ? 'disabled' : ''}>←</button></div>` : '<button class="btn block" data-close>סגור</button>'}</div>`, (m, close) => {
    m.classList.add('song-modal');
    // the album art washes the top of the sheet with its colours (like the playing song in the jam)
    const wash = (url) => { m.style.setProperty('--cov', `url('${url}')`); m.classList.add('has-wash');
      // stage side version: the cover's own colour lights the spot behind it
      coverTint(url).then((c) => { if (c) { m.style.setProperty('--spot', glowOf(c)); m.querySelector('.sm-hd')?.classList.add('spot-in'); } });
      // the cover's most vivid colours light the top of the sheet, so grey-ish covers still glow
      coverPalette(url).then((pal) => {
        const [a, b = a] = pal?.cols || [];
        // a light cover (white sleeves) is dimmed, so the white title over it stays readable
        if (pal) m.style.setProperty('--wash-dim', pal.lum > 0.55 ? (1.05 - (pal.lum - 0.55) * 1.1).toFixed(2) : '1.05');
        if (a) { m.style.setProperty('--pal1', a.c); m.style.setProperty('--pal1-at', `${a.x}% ${a.y}%`); m.style.setProperty('--pal2', b.c); m.style.setProperty('--pal2-at', `${b.x}% ${b.y}%`); }
        m.classList.toggle('has-pal', !!a);
      }); };
    if (song.artwork) wash(artSize(song.artwork, 300));
    // ‹ › through the list it was opened from: the next song replaces this sheet in place
    if (nav) {
      const go = async (dir) => {
        const nid = list[idx + dir]; if (!nid) return;
        const tab = m.querySelector('[data-tab].on')?.dataset.tab;
        const old = m.closest('.modal-backdrop');
        await openSong(nid, { list, nav: dir, tab: tab === 'rc' ? undefined : tab });
        old?.remove();
      };
      m.querySelectorAll('[data-nav]').forEach((b) => { b.onclick = () => go(+b.dataset.nav); });
      // swipe the header sideways (as in the media viewer: right = next)
      let x0 = null, y0 = 0;
      const hd = m.querySelector('.sm-hd');
      hd.addEventListener('touchstart', (e) => { if (e.touches.length === 1) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } }, { passive: true });
      hd.addEventListener('touchend', (e) => { if (x0 == null) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null; if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx > 0 ? 1 : -1); }, { passive: true });
      const onKey = (e) => { if (!m.isConnected) { document.removeEventListener('keydown', onKey); return; } if (document.querySelectorAll('.modal-backdrop').length > 1 || e.target.closest?.('input, textarea')) return; if (e.key === 'ArrowLeft') go(1); else if (e.key === 'ArrowRight') go(-1); };
      document.addEventListener('keydown', onKey);
      if (opts.nav && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        m.style.animation = 'none';
        m.animate([{ transform: `translateX(${opts.nav > 0 ? -36 : 36}px)`, opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2,.9,.3,1)' });
      }
    }
    holdAwake('song'); // reading the chords – the screen shouldn't go dark mid-song
    // (the cover-morph opening was turned off: the sheet faded over the page instead of sliding up)
    const $ = (s) => m.querySelector(s);
    const urls = [];
    // ⋯ lives in the card's top-left corner, so the three tabs get the whole row (and room for their counts)
    m.querySelector('.sm-hd')?.append(m.querySelector('.sm-tabrow .sm-more'));

    // ── tabs
    // the sheet keeps its full height on every tab (no jump when switching)
    m.classList.add('sm-tall');
    const TABS = ['ly', 'ma', 'rc'];
    var qListener = null, qLoop = null;
    function stopQuick() { qListener?.stop(); qListener = null; }
    const showTab = (t) => {
      if (t !== 'ma') stopChords();
      if (t !== 'ma' && qListener) { stopQuick(); drawMashup(); }
      // the content slides in from the side of the tab (RTL: a later tab sits to the left), with the pill
      const from = m.querySelector('[data-pane].on')?.dataset.pane, dir = Math.sign(TABS.indexOf(t) - TABS.indexOf(from));
      const pane = m.querySelector(`[data-pane="${t}"]`);
      if (from && dir && pane && !matchMedia('(prefers-reduced-motion: reduce)').matches) requestAnimationFrame(() => pane.animate([{ opacity: 0, transform: `translateX(${-dir * 36}px)` }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' }));
      m.querySelectorAll('[data-tab]').forEach((b) => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-selected', b.dataset.tab === t); });
      m.querySelectorAll('[data-pane]').forEach((x) => x.classList.toggle('on', x.dataset.pane === t));
      m.querySelectorAll('[data-pager] i').forEach((d, i) => d.classList.toggle('on', TABS[i] === t));
    };
    // ── swipe between the tabs like a gallery: the open card follows the finger and the tabs' pill slides with it
    //    (RTL: the next tab sits to the left, so a swipe to the right brings it in)
    {
      const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
      const pillAt = (b) => ({ transform: `translate3d(${b.offsetLeft}px, ${b.offsetTop}px, 0)`, width: `${b.offsetWidth}px` });
      let g = null;
      m.addEventListener('touchstart', (e) => {
        const pane = e.target.closest('[data-pane].on');
        if (!pane || m.classList.contains('is-editing') || e.touches.length > 1 || e.target.closest('input, textarea, [data-sheetedit]:not([hidden]), .chips, .rp-wave, [data-reclive]')) return;
        g = { x: e.touches[0].clientX, y: e.touches[0].clientY, pane, dx: 0, on: false, dead: false, t: performance.now(), v: 0, lx: e.touches[0].clientX, lt: performance.now() };
      }, { passive: true });
      m.addEventListener('touchmove', (e) => {
        if (!g || g.dead) return;
        if (e.touches.length > 1) { g.dead = true; if (g.on) { g.pane.style.transform = g.pane.style.opacity = ''; g.pill?.classList.remove('instant'); } return; } // a pinch, not a swipe
        const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
        if (!g.on) {
          if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
          if (Math.abs(dy) > Math.abs(dx) * 1.2) { g.dead = true; return; } // a scroll, not a swipe
          g.on = true; g.i = TABS.indexOf(g.pane.dataset.pane); g.w = g.pane.offsetWidth;
          g.btns = TABS.map((t) => m.querySelector(`[data-tab="${t}"]`)); g.pill = m.querySelector('[data-tabs] > .seg-pill');
          g.pill?.classList.add('instant');
        }
        e.preventDefault();
        // the finger's speed (px/ms, smoothed) so a quick flick turns the page even when short
        const now = performance.now(), cx = e.touches[0].clientX;
        if (now > g.lt) { g.v = .7 * ((cx - g.lx) / (now - g.lt)) + .3 * g.v; g.lx = cx; g.lt = now; }
        const to = g.i + Math.sign(dx), edge = to < 0 || to >= TABS.length;
        g.dx = edge ? dx / 3 : dx; // a rubber band past the first and last tab
        g.pane.style.transform = `translateX(${g.dx}px)`; g.pane.style.opacity = String(1 - Math.min(Math.abs(g.dx) / g.w, 1) * .5);
        if (g.pill && !edge) { // the pill moves between the two tabs as far as the card has moved
          const p = Math.min(Math.abs(dx) / g.w, 1), a = g.btns[g.i], b = g.btns[to];
          g.pill.style.transform = `translate3d(${a.offsetLeft + (b.offsetLeft - a.offsetLeft) * p}px, ${a.offsetTop}px, 0)`;
          g.pill.style.width = `${a.offsetWidth + (b.offsetWidth - a.offsetWidth) * p}px`;
        }
      }, { passive: false });
      const end = () => {
        const s = g; g = null;
        if (!s?.on) return;
        const to = s.i + Math.sign(s.dx), flick = Math.abs(s.v) > .25 && Math.sign(s.v) === Math.sign(s.dx) && performance.now() - s.lt < 120,
          go = (Math.abs(s.dx) > s.w * .12 || (flick && Math.abs(s.dx) > 18)) && to >= 0 && to < TABS.length;
        const mid = s.pill && { transform: s.pill.style.transform, width: s.pill.style.width };
        s.pill?.classList.remove('instant');
        if (go) {
          s.pane.style.transform = s.pane.style.opacity = '';
          if (s.pill) s.pill.dataset.at = String(to); // the pill is already on its way: no jump back to the old tab
          showTab(TABS[to]);
          if (s.pill && !reduce()) setTimeout(() => s.pill.animate([mid, pillAt(s.btns[to])], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }));
        } else {
          const back = [{ transform: s.pane.style.transform, opacity: s.pane.style.opacity }, { transform: 'none', opacity: 1 }];
          s.pane.style.transform = s.pane.style.opacity = '';
          if (!reduce()) s.pane.animate(back, { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
          if (s.pill) { const home = pillAt(s.btns[s.i]); Object.assign(s.pill.style, home); if (!reduce()) s.pill.animate([mid, home], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }); }
        }
      };
      m.addEventListener('touchend', end); m.addEventListener('touchcancel', end);
    }
    $('[data-tabs]').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); };
    m.querySelectorAll('[data-lf]').forEach((b) => b.onclick = () => {
      setLyricsFont(b.dataset.lf);
      m.querySelectorAll('[data-lf]').forEach((x) => x.setAttribute('aria-checked', x === b));
      b.closest('.sm-dd').classList.remove('open');
    });
    $('[data-lmode]').onclick = () => { mode = mode === 'ch' ? 'ly' : 'ch'; showEdit(false); }; // off: the words · on: the chords
    if (opts.tab && opts.tab !== 'ly') showTab(opts.tab); // opened from a tab-like pill (the playing song's card)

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
    $('[data-addhome]').onclick = async () => { // "הבחירות שלך" on the home screen: up to 10, in the order they were added
      const live = (await db.getAll('songs')).filter((x) => !x.removed).map((x) => x.id);
      const cur = (await db.kvGet('homePicks', [])).filter((x) => live.includes(x));
      if (cur.includes(id)) { await db.kvSet('homePicks', cur.filter((x) => x !== id)); toast(`הוסר מהבחירות שלך · ${cur.length - 1} מתוך 10`); }
      else if (cur.length >= 10) toast('הבחירות מלאות · 10 מתוך 10. מסירים שיר אחר קודם');
      else { await db.kvSet('homePicks', [...cur, id]); toast(`נוסף לבחירות שלך · ${cur.length + 1} מתוך 10 📍`); }
      $('[data-addhome]').textContent = `📍 ${(await db.kvGet('homePicks', [])).includes(id) ? 'הסר ממסך הבית' : 'הוסף למסך הבית'}`;
      refresh();
    };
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
    $('[data-rename]').onclick = async () => { const f = await db.get('songs', song.id); close(); (await import('../autolyrics.js')).editSongName(f || song, () => openSong(song.id, opts)); };
    $('[data-del]').onclick = async () => { if (!(await deleteSong(song))) return; close(); refresh(); };

    // ── lyrics & chords
    const drawLyrics = () => {
      const ch = mode === 'ch';
      const txt = cur(), has = !!txt.trim();
      const seq = chordsOf();
      const key = seq.length ? keyFromChords(seq) : null;
      $('[data-lmode]').classList.toggle('on', ch); $('[data-lmode]').setAttribute('aria-checked', ch);
      $('[data-lsite]').hidden = !ch;
      m.querySelectorAll('[data-lwhat]').forEach((x) => { x.textContent = ch ? 'האקורדים' : 'המילים'; });
      $('[data-sheetview]').innerHTML = has ? `<div class="sheet sm-sheet" dir="${he ? 'rtl' : 'ltr'}">${renderSheet(txt, { transpose: ch ? transpose : 0 })}</div>` : '';
      $('[data-empty]').hidden = has || ch;
      $('[data-chempty]').hidden = has || !ch;
      const look = !has && !ch && searching(song.id);
      const busy = !$('[data-lsrch]').hidden; // the search panel is open over the card
      $('[data-looking]').hidden = !look || busy; $('[data-emsg]').hidden = look || busy;
      $('[data-ltools]').hidden = true; // the site search: in the empty chords view and in ⋯
      $('[data-lmenu]').hidden = !has || (!ch && !song.sheet); // words read from the chords: edit them there
      $('[data-structure]').hidden = ch || !song.sheet || !song.lyricsOnly;
      $('[data-play]').hidden = !has;
      $('[data-full]').hidden = !has;
      $('[data-playnow]').hidden = !has;
      $('[data-lbar]').hidden = false; // holds the אקורדים switch
      $('[data-keybox]').hidden = !ch || !has || !key;
      if (key) $('[data-key]').textContent = shortKey(key, transpose) + (transpose ? ` (${transpose > 0 ? '+' : ''}${transpose})` : '');
      const loop = loopOf();
      // a loop typed by hand can disagree with the chords on this page: offer to pull it from them
      const pull = pullNeeded();
      $('[data-strip]').hidden = (!loop && !pull) || !ch;
      $('[data-strip]').innerHTML = (loop ? loop.map((c) => `<span class="chip hl">${chordName(transposeChord(c, transpose))}</span>`).join('') : '')
        + (pull ? `<button type="button" class="btn small sm-pull" data-pull>${ic('repeat')}<span>משוך מהאקורדים</span></button>` : '');
    };
    // the lyrics search: "searching…" while it runs; found words appear here by themselves
    const offLj = onLyricsJob(async (j) => {
      if (!m.isConnected) { offLj(); return; }
      const it = j?.items.find((x) => x.id === song.id); if (!it) return;
      if (it.st === 'found' && !song.sheet) { const f = await db.get('songs', song.id); if (f?.sheet) Object.assign(song, f); }
      drawLyrics();
    });
    // "חפש מילים עכשיו": a panel over the card follows the search (song · artist · progress), always ends with
    // found / not found, shows what was searched, and lets either field be changed for another try
    const lsrch = $('[data-lsrch]');
    const lsQuery = { title: song.title || '', artist: song.artist || '' };
    const lsClose = () => { lsrch.hidden = true; drawLyrics(); };
    const lsSearch = async () => {
      if (!navigator.onLine) { toast('אין חיבור לרשת כרגע'); return; }
      $('[data-emsg]').hidden = $('[data-looking]').hidden = true; lsrch.hidden = false;
      lsrch.innerHTML = `<i class="sm-lsic">${LS_ICON}</i><b>מחפש מילים לשיר</b>
        <span class="ls-who"><bdi>"${esc(lsQuery.title)}"</bdi>${lsQuery.artist ? ` של <bdi>${esc(lsQuery.artist)}</bdi>` : ''}</span>
        <span class="ls-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></span><small class="ls-step">מתחיל…</small>`;
      const bar = lsrch.querySelector('.ls-prog i'), step = lsrch.querySelector('.ls-step');
      const t0 = Date.now();
      let txt = '', failed = false;
      try {
        txt = await searchSongLyrics(song.id, lsQuery, (k, n) => {
          bar.style.width = `${Math.max(6, Math.round(100 * k / n))}%`;
          lsrch.querySelector('.ls-prog').setAttribute('aria-valuenow', Math.round(100 * k / n));
          step.textContent = k < n ? `בודק במאגר המילים · שלב ${k + 1} מתוך ${n}` : 'מסיים…';
        });
      } catch (e) { console.warn(e); failed = true; }
      bar.style.width = '100%';
      await new Promise((ok) => setTimeout(ok, Math.max(0, 900 - (Date.now() - t0)))); // long enough to be seen
      if (!m.isConnected) return;
      const asked = `<span class="ls-asked">חיפשתי לפי</span>
        <label class="ls-f"><span>שם השיר</span><input class="input" data-lstitle dir="auto" value="${esc(lsQuery.title)}"></label>
        <label class="ls-f"><span>אמן / להקה</span><input class="input" data-lsartist dir="auto" value="${esc(lsQuery.artist)}"></label>`;
      if (txt) {
        const f = await db.get('songs', song.id); if (f) Object.assign(song, f);
        // found under another name (e.g. the Hebrew one typed in the fields): the song takes that name; the old one stays for search
        const qt = lsQuery.title.trim(), qa = lsQuery.artist.trim();
        if (qt && qt !== song.title) {
          await renameSong(song.id, qt, /[\u0590-\u05FF]/.test(qa) && !/[\u0590-\u05FF]/.test(song.artist || '') ? qa : '');
          const g = await db.get('songs', song.id); if (g) Object.assign(song, g);
          const h = m.querySelector('.sm-tt h2'); if (h) h.textContent = song.title;
          toast(`שם השיר עודכן ל־${song.title}`);
        }
        lsrch.innerHTML = `<i class="ls-ok">✓</i><b>נמצאו מילים לשיר</b><span class="ls-who"><bdi>"${esc(lsQuery.title)}"</bdi>${lsQuery.artist ? ` של <bdi>${esc(lsQuery.artist)}</bdi>` : ''}</span>`;
        setTimeout(() => { if (m.isConnected) lsClose(); }, 1300);
        return;
      }
      lsrch.innerHTML = `<b>${failed ? 'החיפוש לא הצליח' : 'לא נמצאו מילים'}</b><small>${failed ? 'יש בעיה בחיבור למאגר המילים. אפשר לנסות שוב.' : 'אפשר לתקן את שם השיר או האמן ולחפש שוב.'}</small>
        ${asked}<span class="row ls-acts"><button class="btn primary" data-lsagain>${LS_ICON} חפש שוב</button><button class="btn" data-lsback>חזרה</button></span>
        <small class="ls-or">או למצוא בגוגל, להעתיק ולהדביק כאן:</small>
        <span class="row ls-acts"><a class="btn" target="_blank" rel="noopener" data-lsgoogle>🔎 חפש בגוגל</a><button class="btn" data-lspaste>📋 הדבקה מהירה</button></span>`;
      // Google with the fields as they are now ("מילים לשיר X Y"); the app can't read Google itself, so the words come back by pasting
      const gq = () => `https://www.google.com/search?q=${encodeURIComponent(`מילים לשיר ${lsrch.querySelector('[data-lstitle]').value.trim()} ${lsrch.querySelector('[data-lsartist]').value.trim()}`.trim())}`;
      const gl = lsrch.querySelector('[data-lsgoogle]');
      gl.href = gq();
      lsrch.querySelectorAll('input').forEach((x) => x.addEventListener('input', () => { gl.href = gq(); }));
      lsrch.querySelector('[data-lspaste]').onclick = () => { lsClose(); doPaste(); };
      const again = () => { lsQuery.title = lsrch.querySelector('[data-lstitle]').value.trim() || song.title; lsQuery.artist = lsrch.querySelector('[data-lsartist]').value.trim(); lsSearch(); };
      lsrch.querySelector('[data-lsagain]').onclick = again;
      lsrch.querySelectorAll('input').forEach((x) => { x.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); again(); } }; });
      lsrch.querySelector('[data-lsback]').onclick = lsClose;
    };
    $('[data-findnow]').onclick = lsSearch;
    // the key rolls up or down with the step, and the chords blink to their new names
    const roll = (dir) => { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      $('[data-key]').animate([{ transform: `translateY(${dir * 10}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
      m.querySelectorAll('[data-sheetview] .sl.ch').forEach((l) => l.animate([{ opacity: .25 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' })); };
    $('[data-tup]').onclick = () => { transpose = transpose >= 11 ? 0 : transpose + 1; drawLyrics(); keepTranspose(); roll(-1); };
    $('[data-tdown]').onclick = () => { transpose = transpose <= -11 ? 0 : transpose - 1; drawLyrics(); keepTranspose(); roll(1); };
    const showEdit = (on, text) => {
      $('[data-sheetedit]').hidden = !on; $('[data-sheetview]').hidden = on;
      // editing: no swipes or pull-down while the words are being edited (a stray gesture used to drop the edit)
      m.classList.toggle('is-editing', on || !$('[data-loopedit]').hidden);
      if (on) requestAnimationFrame(() => $('[data-sheetedit]').scrollIntoView({ block: 'start' }));
      if (on) { $('[data-sheet]').value = text ?? cur(); $('[data-empty]').hidden = $('[data-chempty]').hidden = true; $('.paste-big')?.setAttribute('hidden', ''); } else drawLyrics();
    };
    const saveSheet = async (text) => {
      let t = text.replace(/\r/g, '').replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim();
      t = (await import('../structure.js')).renumberVerses(t); // repeated verse numbers → in order
      const where = hasChordsIn(t) ? 'ch' : target === 'auto' ? 'ly' : target; // the words never hold chords
      if (where === 'ch') { if (t) song.chords = t; else delete song.chords; } else { song.sheet = t; delete song.lyricsOnly; }
      mode = where;
      let msg = where === 'ch' ? 'האקורדים נשמרו 🎸' : 'המילים נשמרו 📜';
      if (where === 'ch' && t) delete song.noGuess; // new chords pasted: a loop may be guessed from them again
      if (where === 'ch' && t && !song.sections?.length) {
        const loop = guessLoop(t);
        if (loop) { song.sections = [{ name: 'מהשיר', chords: loop }]; $('[data-chords]').value = sectionsToText(song.sections); msg += ' · הלופ נוסף למאשאפ'; }
      }
      await db.put('songs', song);
      try { sessionStorage.removeItem(K('pendingSheet')); } catch { /* */ }
      showEdit(false);
      drawMashup();
      toast(msg);
    };
    $('[data-editsheet]').onclick = () => { target = mode; showEdit(true); $('[data-sheet]').focus(); };
    // 🧩 preview the words split into verses and chorus; nothing changes until "החל"
    $('[data-structure]').onclick = async () => {
      const { structureLyrics } = await import('../structure.js');
      let synced = '';
      if (!/\n\s*\n/.test(song.sheet)) {
        // no blank lines to go by: LRCLIB's timed lines show where the pauses are
        toast('בודק את מבנה השיר…');
        try {
          const r = await (await import('../autolyrics.js')).findLyricsFull(song);
          const flat = (t) => t.replace(/\s+/g, ' ').trim();
          if (r.synced && flat(r.text) === flat(song.sheet)) synced = r.synced;
        } catch { /* offline: go by repeated lines only */ }
      }
      const out = structureLyrics(song.sheet, synced);
      if (!out) { toast('לא מצאתי חלוקה ברורה לשיר הזה'); return; }
      document.querySelector('#toast')?.classList.remove('show');
      modal(`<h3 style="margin:0 0 4px">🧩 חלוקה לבית ופזמון</h3>
        <p class="muted small" style="margin:0 0 10px">ככה השיר ייראה. שום דבר לא ישתנה עד שתלחץ ״החל״.</p>
        <div class="sheet sm-sheet st-prev" dir="${he ? 'rtl' : 'ltr'}">${renderSheet(out, { transpose })}</div>
        <div class="row" style="margin-top:12px"><button class="btn primary" data-apply>החל</button><button class="btn" data-no>סגור</button></div>`,
      (mm, close) => {
        mm.querySelector('[data-no]').onclick = close;
        mm.querySelector('[data-apply]').onclick = async () => {
          const before = song.sheet;
          song.sheet = out; await db.put('songs', song); drawLyrics(); close();
          toastUndo('המילים חולקו לבית ופזמון', async () => { song.sheet = before; await db.put('songs', song); drawLyrics(); });
        };
      });
    };
    // not happy with what was pasted: clear it and start over (the mashup loop stays)
    $('[data-clearsheet]').onclick = async () => {
      if (mode === 'ch') {
        if (!(await confirmDialog('למחוק את האקורדים של השיר? המילים והלופ למאשאפ נשארים.', 'כן, למחוק'))) return;
        if (!song.sheet) song.sheet = lyricsFrom(song.chords); // the words that were inside stay
        delete song.chords; transpose = 0; delete song.transpose;
        await db.put('songs', song); showEdit(false);
        toast('האקורדים נמחקו. אפשר לחפש ולהדביק מחדש');
        return;
      }
      if (!(await confirmDialog('למחוק את המילים של השיר? האקורדים והלופ למאשאפ נשארים.', 'כן, למחוק'))) return;
      song.sheet = ''; delete song.lyricsOnly; (await import('../autolyrics.js')).noAuto(song);
      await db.put('songs', song); showEdit(false);
      toast('המילים נמחקו. אפשר לחפש ולהדביק מחדש');
    };
    m.querySelectorAll('[data-write]').forEach((b) => { b.onclick = () => { target = mode; showEdit(true, ''); $('[data-sheet]').focus(); }; });
    $('[data-cancelsheet]').onclick = () => showEdit(false);
    $('[data-savesheet]').onclick = () => saveSheet($('[data-sheet]').value);
    const PENDING = K('pendingSheet');
    // a trip to a chords site is "pending" for this song for 20 minutes, until something is pasted or saved
    const pending = () => { try { const [pid, at] = (sessionStorage.getItem(PENDING) || '').split('|'); return pid === id && Date.now() - +at < 20 * 60e3; } catch { return false; } };
    const setPending = (on) => { try { on ? sessionStorage.setItem(PENDING, `${id}|${Date.now()}`) : sessionStorage.removeItem(PENDING); } catch { /* */ } };
    const big = $('.paste-big');
    const hideBig = () => { if (big) { big.hidden = true; big.classList.remove('pop'); } };
    // shown once per return, never while editing; it pops when it appears, not on every refocus
    const showBig = () => {
      if (!big || !pending() || !$('[data-sheetedit]').hidden) return hideBig();
      if (!big.hidden) return;
      big.hidden = false; big.classList.remove('pop'); void big.offsetWidth; big.classList.add('pop');
    };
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
        target = 'auto'; // with chords → the chords, without → the words
        showEdit(true, text);
        setPending(false); hideBig();
        toast(removed ? `הודבק · נוקו ${removed} שורות מיותרות מהאתר (האקורדים נשארו) – בדקו ולחצו שמירה` : 'הודבק – בדקו ולחצו שמירה');
      } catch { target = 'auto'; hideBig(); showEdit(true, ''); $('[data-sheet]').focus(); toast('הדביקו כאן (לחיצה ארוכה ← הדבק)'); }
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
    $('[data-full]').onclick = () => $('[data-play]').click();
    // 🎸 play now: this song becomes the jam's current song, and the sheet opens in play mode
    $('[data-playnow]').onclick = async () => { await playInCurrentJam(id); toast('מנגנים עכשיו 🎸'); refresh(); $('[data-play]').click(); };
    $('[data-play]').onclick = () => playMode(song, () => { transpose = song.transpose || 0; drawLyrics(); }, cur());

    // ── mashup
    const showLoopEdit = (on, example) => {
      $('[data-loopedit]').hidden = !on; $('[data-mashup]').hidden = on;
      m.classList.toggle('is-editing', on || !$('[data-sheetedit]').hidden);
      const ta = $('[data-chords]');
      $('[data-save]').textContent = example ? 'הוסף' : 'שמירת לופ';
      $('[data-loophint]').hidden = !example;
      $('[data-loopex]').hidden = !example;
      if (on && example) { ta.value = 'C G Am F'; }
      if (on) ta.focus();
    };
    // the small listening hero (the mashup page's, scaled down): shared by the empty state and "האזן שוב"
    const qHero = `<div class="card hero hero-big mx-hero listening sm-mxmini" data-qpanel aria-live="polite"><span class="hb-beams" aria-hidden="true"><i class="bm a"></i><i class="bm b"></i></span>
            <div class="mx-stage">
              <div class="chroma mx-chroma" data-qchroma aria-hidden="true">${'<div style="height:3%"></div>'.repeat(12)}</div>
              <button class="mx-listen" data-qstop aria-label="עצור האזנה"><span class="mx-ring"></span><span class="mx-ic">⏹️</span></button>
            </div>
            <div class="mx-ltxt" data-qstate>מאזין… לחצו כדי לעצור</div>
            <div class="mx-live">
              <div class="now-chord mx-chord" data-qnow>–</div>
              <div class="level mx-level"><div data-qlevel></div></div>
              <div class="mx-heard" data-qheard>&nbsp;</div>
            </div>
            <div class="sm-qchips chords-ltr" data-qchips></div>
            <button class="btn primary sm-qsave" data-qsave hidden>💾 שמור את הלופ</button>
          </div>`;
    function drawMashup() {
      stopChords();
      const loops = loopsOf();
      if (loopIdx >= loops.length) loopIdx = 0;
      const loop = loops[loopIdx]?.loop || null;
      matches = matchesFor(loop);
      $('[data-macount]').textContent = matches.length || '';
      $('[data-mashup]').innerHTML = loop
        ? `<div class="sm-maemp" data-maemp><div class="sm-mabody">
          ${loops.length > 1 ? `<div class="sm-loops" role="tablist">${loops.map((l, i) => `<button type="button" class="sm-loop ${i === loopIdx ? 'on' : ''}" data-loopi="${i}" role="tab" aria-selected="${i === loopIdx}"><b>${esc(l.name)}</b><span class="chords-ltr">${progName(l.loop)}</span></button>`).join('')}</div>`
            : `<div class="chips" style="margin-bottom:8px">${loop.map((c, i) => `<span class="chip hl" data-ci="${i}">${chordName(c)}</span>`).join('')}</div>`}
          <div class="sm-loopacts"><button class="btn small sm-lplay" data-lplay type="button" aria-pressed="false">${ic('play')}<span data-lpt>השמע</span></button><button class="btn small ghost sm-ldel" data-ldel type="button">${ic('delete-02')}<span>מחק לופ</span></button></div>
          <button class="sm-qlisten sm-again" data-qlisten type="button">${ic('headphones')}<span>האזן שוב והוסף לופ נוסף</span></button>
          ${matches.length ? `<div class="list" data-ml>${matches.map((x, i) => `<div class="item" data-m="${i}">${songArt(x.song)}<span class="grow"><span class="t">${esc(x.song.title)}</span><span class="s">${esc(x.song.artist)}${x.section?.name ? ' · ' + esc(x.section.name) : ''}</span></span><span class="match-score">${Math.round(x.score * 100)}%</span></div>`).join('')}</div>`
            : '<p class="muted small">עוד אין שיר אחר עם לופ דומה. ככל שתוסיפו אקורדים לשירים, יהיו יותר התאמות.</p>'}</div>
          ${qHero}</div>`
        : `<div class="sm-maemp" data-maemp>
          <div class="first-song sm-maempty sm-mabody">
            <span class="fs-note" aria-hidden="true">${ic('guitar')}</span>
            <p class="fs-text">עוד אין לופ לשיר הזה</p>
            <p class="muted small sm-rcehint">נגנו אותו או הקלידו את האקורדים, ונמצא שירים שמתחברים אליו למאשאפ.</p>
            <button class="fs-cta" data-qlisten type="button">${ic('headphones')} האזן לשיר</button>
            <button class="btn ghost fs-alt" data-addloop type="button">✏️ הוספת תבנית אקורדים</button>
          </div>
          ${qHero}</div>`;
      const ml = $('[data-ml]');
      if (ml) hydrateArt([...ml.children], matches.map((x) => x.song));
    }
    // quick listen: the mashup page's microphone, quietly, inside the card – hear the loop and save it to this song
    function onQuick(u) {
      const box = $('[data-maemp]');
      if (!box) return;
      box.querySelector('[data-qlevel]').style.width = `${u.level * 100}%`;
      box.querySelectorAll('[data-qchroma] > div').forEach((bar, i) => { bar.style.height = `${Math.max(3, (u.chroma[i] || 0) * 100)}%`; });
      const nc = u.current ? chordName(u.current) : '–', now = box.querySelector('[data-qnow]');
      if (now.textContent !== nc) { now.textContent = nc; now.classList.remove('pop'); void now.offsetWidth; now.classList.add('pop'); }
      box.querySelector('[data-qheard]').textContent = u.silent ? 'שקט… נגנו משהו 🎸' : u.live ? `שומע: ${chordName(u.live)}` : '';
      const loop = detectLoop(u.history);
      if (loop && loop.length >= 2) qLoop = loop;
      box.querySelector('[data-qchips]').innerHTML = (qLoop || []).map((c) => `<span class="chip hl">${chordName(c)}</span>`).join('');
      const save = box.querySelector('[data-qsave]');
      if (qLoop) { save.hidden = false; save.textContent = `💾 שמור את הלופ (${progName(qLoop)})`; box.querySelector('[data-qstate]').textContent = 'זיהינו לופ 🎸'; }
    }
    async function startQuick() {
      const box = $('[data-maemp]');
      qLoop = null;
      try { qListener = new ChordListener(onQuick); await qListener.start(); }
      catch (err) { qListener = null; toast('צריך אישור גישה למיקרופון'); console.error(err); return; }
      box.classList.add('listening');
    }
    $('[data-mashup]').onclick = async (e) => {
      if (e.target.closest('[data-addloop]')) { stopQuick(); showLoopEdit(true, !song.sections?.length); return; }
      if (e.target.closest('[data-qlisten]')) { stopChords(); startQuick(); return; }
      // ▶ hear the loop (twice); the chord that sounds lights up
      const lp = e.target.closest('[data-lplay]');
      if (lp) {
        if (lp.getAttribute('aria-pressed') === 'true') { stopChords(); return; }
        const loop = loopsOf()[loopIdx]?.loop; if (!loop) return;
        const set = (on) => { lp.setAttribute('aria-pressed', on); lp.querySelector('[data-lpt]').textContent = on ? 'עצור' : 'השמע'; lp.querySelector('svg')?.replaceWith(document.createRange().createContextualFragment(ic(on ? 'pause' : 'play'))); };
        set(true);
        playChords(loop, { onChord: (i) => $('[data-mashup]').querySelectorAll('[data-ci]').forEach((c) => c.classList.toggle('now', +c.dataset.ci === i)), onEnd: () => { if (lp.isConnected) set(false); } });
        return;
      }
      // 🗑️ a loop that was heard or guessed wrong: out of the song (and of the mashup pool)
      if (e.target.closest('[data-ldel]')) {
        const l = loopsOf()[loopIdx]; if (!l) return;
        if (!(await confirmDialog(`למחוק את הלופ ${progName(l.loop)}? השיר לא יופיע איתו בהתאמות למאשאפ.`))) return;
        stopChords();
        if (l.guessed) song.noGuess = true;
        else { const secs = (song.sections || []).filter((x) => parseProgression(x.chords).length >= 2); const gone = secs[loopIdx]; song.sections = (song.sections || []).filter((x) => x !== gone); if (!song.sections.length) song.noGuess = true; } // no guessing it back from the sheet
        loopIdx = 0;
        await db.put('songs', song);
        $('[data-chords]').value = sectionsToText(song.sections || []);
        drawMashup(); refresh();
        toast('הלופ נמחק');
        return;
      }
      const li = e.target.closest('[data-loopi]');
      if (li) { loopIdx = +li.dataset.loopi; drawMashup(); return; }
      if (e.target.closest('[data-qstop]')) { stopQuick(); drawMashup(); return; }
      if (e.target.closest('[data-qsave]') && qLoop) {
        const heard = progName(qLoop);
        stopQuick();
        const have = loopsOf();
        const same = have.findIndex((l) => progName(l.loop) === heard);
        if (same >= 0) { loopIdx = same; drawMashup(); toast('הלופ הזה כבר שמור לשיר'); return; }
        const kept = have.filter((l) => l.guessed).map((l) => ({ name: l.name, chords: progName(l.loop) })); // the guessed loop becomes a real section, so both stay
        const mics = (song.sections || []).filter((x) => /^מהמיקרופון/.test(x.name || '')).length;
        song.sections = [...(song.sections || []), ...kept, { name: mics ? `מהמיקרופון ${mics + 1}` : 'מהמיקרופון', chords: heard }];
        loopIdx = loopsOf().length - 1;
        await db.put('songs', song);
        $('[data-chords]').value = sectionsToText(song.sections);
        drawMashup(); drawLyrics(); refresh();
        toast(`הלופ נשמר (${heard}) – הוא נכנס עכשיו למאגר המאשאפ 🎸`);
        return;
      }
      const it = e.target.closest('[data-m]');
      if (!it) return;
      const next = await ensureSong(matches[+it.dataset.m].song);
      close();
      openSong(next.id, { trail: [...trail, { id: song.id, title: song.title }] });
    };
    // "משוך מהאקורדים": the mashup loop becomes the one found in the song's own chords, and the matches update at once
    $('[data-strip]').onclick = async (e) => {
      if (!e.target.closest('[data-pull]')) return;
      const w = writtenSecs(); if (!w.length) { toast('לא מצאתי אקורדים בשיר'); return; }
      song.sections = [...w, ...(song.sections || []).filter((x) => MIC.test(x.name || ''))];
      delete song.noGuess; loopIdx = 0;
      await db.put('songs', song);
      $('[data-chords]').value = sectionsToText(song.sections);
      drawMashup(); drawLyrics();
      toast(w.length > 1 ? `נוצרו ${w.length} רצפים מהאקורדים · ${w.map((x) => x.name).join(' + ')} 🎸` : 'הלופ במאשאפ עודכן לפי האקורדים 🎸');
    };
    $('[data-editloop]').onclick = () => { showTab('ma'); showLoopEdit(true); };
    $('[data-cancelloop]').onclick = () => showLoopEdit(false);
    $('[data-loopex]').onclick = (e) => { const x = e.target.closest('[data-ex]'); if (x) { $('[data-chords]').value = x.dataset.ex; $('[data-chords]').focus(); } };
    $('[data-save]').onclick = async () => {
      song.sections = textToSections($('[data-chords]').value);
      await db.put('songs', song);
      $('[data-chords]').value = sectionsToText(song.sections);
      showLoopEdit(false); drawMashup(); drawLyrics();
      toast('הלופ נשמר 🎸');
    };

    // ── recordings: tab + players (the shared player – see recplayer.js)
    let unRecs = () => {};
    const drawRecs = () => {
      $('[data-rcn]').textContent = recs.length || '';
      $('[data-pane="rc"]').classList.toggle('rc-empty', !recs.length);
      const rc = $('[data-reccount]'); if (rc) rc.textContent = recs.length || '–';
      urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
      unRecs();
      $('[data-recs]').innerHTML = recs.map((r, i) => {
        const u = URL.createObjectURL(r.blob); urls.push(u);
        return recRow(r, i, { url: u, big: !!r.hero, sub: `${recDate(r)} · ${fmtSize(r.size || r.blob.size)}` });
      }).join('') + (recs.length ? '' : `<div class="first-song sm-rcempty">
        <span class="fs-note" aria-hidden="true">${ic('mic-01')}</span>
        <p class="fs-text">עוד אין הקלטות לשיר הזה</p>
        <p class="muted small sm-rcehint">מקליטים כשמנגנים, וההקלטה נשמרת כאן, גם אם סוגרים את הכרטיס באמצע.</p>
        <button class="fs-cta" data-rec2 type="button"><span class="sm-dot" aria-hidden="true"></span> הקלט</button></div>`) + (recs.length ? `<p class="muted small sm-recnote">${recs.length === 1 ? 'הקלטה אחת' : `${recs.length} הקלטות`} · ${fmtSize(recs.reduce((a, r) => a + (r.size || r.blob.size), 0))}. החליקו הקלטה שמאלה למחיקה או ימינה להורדה. ${recs.some((r) => r.hero) ? '' : ' כדי להצמיד הקלטה ראשית למעלה: ⋯ עוד ← הצמדה למעלה.'} ההקלטות נשמרות רק בטלפון הזה, אז כדאי לגבות מדי פעם.</p>` : '');
      unRecs = mountRecs($('[data-recs]'), {
        pin: true,
        recs: () => recs,
        changed: async () => { recs = await loadRecs(); drawRecs(); if (!recs.length) showTab('ly'); refresh(); },
      });
    };

    // ── record button: the app-wide recorder, so the take keeps going after this sheet closes
    const recBtn = $('[data-rec]'), recTxt = $('[data-rect]');
    let recTick = 0;
    const paintRec = () => {
      const mine = isRecording(id), other = isRecording() && !mine;
      // the same live dot + running time wherever the take was started (the recorder's loop ticks [data-rectime])
      recBtn.classList.toggle('on', mine || other);
      $('[data-pane="rc"]').classList.toggle('recing', mine || other);
      $('[data-pane="rc"]').classList.toggle('recmine', mine);
      // this song is recording: the live recorder sits right in its tab (same look as the strip and the recorder sheet)
      const live = $('[data-reclive]'), paused = !!recording()?.pausedAt;
      live.hidden = !mine;
      if (mine) live.innerHTML = `<div class="srl-top"><i class="rs-dot ${paused ? 'off' : ''}" aria-hidden="true"></i><b>${paused ? 'מושהה' : 'מקליט עכשיו'}</b></div>
        <div class="srl-time" data-rectime>${fmtRec(recElapsed())}</div>
        <div class="srl-wave ${paused ? 'paused' : ''}">${waveHTML(30)}</div>
        <div class="srl-acts"><button class="btn" data-rlpause>${paused ? '▶ המשך' : '❚❚ השהה'}</button><button class="rsh-stop hold-stop" data-rlstop aria-label="עצור ושמור"></button><span></span></div>
        <p class="srl-note">לעצירה: החזיקו את הכפתור. ממשיך להקליט גם כשעוברים מסך.</p>`;
      clearInterval(recTick);
      if (mine || other) recTxt.innerHTML = `${mine ? 'מקליט…' : 'מקליט שיר אחר ·'} <span data-rectime>${fmtRec(recElapsed())}</span>`;
      else recTxt.textContent = 'הקלט';
    };
    const offRec = onRec(async (ev) => {
      if (!m.isConnected) return;
      paintRec();
      if (ev.type === 'saved' && ev.item.songId === id) { recs = await loadRecs(); drawRecs(); showTab('rc'); }
      if (ev.type === 'deleted' && ev.item.songId === id) { recs = await loadRecs(); drawRecs(); if (!recs.length) showTab('ly'); }
    });
    $('[data-pane="rc"]').addEventListener('holdstop', () => stopRec());
    $('[data-pane="rc"]').addEventListener('click', (e) => {
      if (e.target.closest('[data-rec2]')) recBtn.click();
      if (e.target.closest('[data-rlpause]')) togglePause();
    });
    recBtn.onclick = async () => {
      if (isRecording(id)) { stopRec(); return; }
      if (isRecording()) { openRecSheet(); return; }
      await startRec(song);
    };
    paintRec();

    $('[data-close]').onclick = close;
    // 30-second preview (iTunes): once one is found the cover becomes its button (▶ badge, a ring fills while it
    // plays), the same as a result in the add-song search; it plays through the shared preview player
    const pvArt = $('[data-pvart]');
    previewFor(song).then((url) => {
      if (!url || !m.isConnected) return;
      pvArt.classList.add('r-pv'); pvArt.setAttribute('role', 'button'); pvArt.tabIndex = 0; pvArt.setAttribute('aria-label', 'השמע קטע מהשיר (30 שניות)');
      pvArt.insertAdjacentHTML('beforeend', '<i aria-hidden="true">▶</i>');
      const ctl = { paint: (on, f) => { pvArt.classList.toggle('on', on); pvArt.style.setProperty('--p', Math.round(f * 100)); pvArt.querySelector('i').textContent = on ? '❚❚' : '▶'; }, fail: () => toast('לא הצלחנו להשמיע את הקטע') };
      const go = (e) => { e.stopPropagation(); navigator.vibrate?.(10); togglePreview(url, ctl); };
      pvArt.onclick = go;
      pvArt.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } };
    }).catch(() => {});
    // cleanup when the modal goes away (closing, or a route change wiping it)
    new MutationObserver((_, obs) => {
      if (m.isConnected) return;
      obs.disconnect();
      clearInterval(recTick); offRec(); unRecs(); stopPreview(); stopQuick(); stopChords();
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
      const ph = m.querySelector('.sm-art > span.art'), hd = m.querySelector('.sm-hd');
      const im = new Image(); im.className = 'art lg art-in'; im.alt = '';
      im.onload = () => { ph?.replaceWith(im); hd.style.setProperty('--cov', `url('${url}')`); hd.classList.add('has-cov'); wash(url); };
      im.src = artSize(url, 300);
    });
    // the chords row sits above the scrolling words (outside the card), so the words never pass under its buttons
    { const lc = $('[data-lyricscard]'); const edges = () => { lc.classList.toggle('lb-float', lc.scrollTop > 12); lc.classList.toggle('fade-t', lc.scrollTop > 4); lc.classList.toggle('fade-b', lc.scrollHeight - lc.scrollTop - lc.clientHeight > 4); };
      // the words fade out where they meet the card's top and bottom edges (only on the sides with more to scroll)
      lc.addEventListener('scroll', edges, { passive: true }); new ResizeObserver(edges).observe(lc); }
    if (opts.focus === 'lyrics') {
      const card = $('[data-lyricscard]');
      setTimeout(() => { m.scrollTo({ top: card.offsetTop - 12, behavior: 'smooth' }); card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 1800); }, 350);
    }
  }, () => releaseAwake('song'));
  // opened from the "now playing" card: the card grows into this sheet
  if (opts.from) growFromCard(opts.from, document.querySelector('#modal-root > .modal-backdrop:last-child'));
}

/** Full-screen performance view with auto-scroll, font size, transpose and screen wake-lock. */
export function playMode(song, onClose, shown) {
  const he = song.lang === 'he';
  const text = shown || playText(song); // what the sheet was showing, else the chords, else the words
  let speed = song.scrollSpeed ?? 20; // px per second
  let font = song.fontSize ?? 22;
  let transpose = song.transpose || 0;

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
      <button class="pm-sstop hold-stop" data-sstop aria-label="עצור ושמור"></button>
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
  // saves only this view's own settings onto the stored song (never an old copy of the rest of it)
  const persist = async () => {
    const cur = (await db.get('songs', song.id)) || song;
    cur.scrollSpeed = speed; cur.fontSize = font; if (transpose) cur.transpose = transpose; else delete cur.transpose;
    Object.assign(song, { scrollSpeed: speed, fontSize: font, transpose: cur.transpose });
    await db.put('songs', cur);
  };
  const auto = autoScroll(scroller, $('[data-toggle]'), () => speed);
  const setPlaying = (on) => auto.set(on);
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
  $('[data-sstop]').addEventListener('holdstop', async () => { const item = await stopRec(); if (item) openRecSheet(item, song); });
  $('[data-recchip]').onclick = () => openRecSheet();
  let shut = false;
  const close = () => {
    // once only: the hashchange listener below must not fire a second close later and save a stale copy of the song
    if (shut) return; shut = true;
    window.removeEventListener('hashchange', close);
    offRec();
    setPlaying(false); persist();
    releaseAwake('play');
    onClose?.();
    document.body.style.overflow = '';
    ov.remove();
  };
  $('[data-x]').onclick = close;
  $('[data-speed]').oninput = (e) => { speed = +e.target.value; };
  $('[data-speed]').onchange = persist;
  $('[data-fup]').onclick = () => { font = Math.min(44, font + 2); draw(); persist(); };
  $('[data-fdown]').onclick = () => { font = Math.max(14, font - 2); draw(); persist(); };
  $('[data-tup]').onclick = () => { transpose = transpose >= 11 ? 0 : transpose + 1; draw(); persist(); };
  $('[data-tdown]').onclick = () => { transpose = transpose <= -11 ? 0 : transpose - 1; draw(); persist(); };
  window.addEventListener('hashchange', close, { once: true });
  draw();
}
