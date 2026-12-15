// 📜 Quick fill: one button walks through every song that has no lyrics yet.
// With "שלח לג׳אם" set up: open the chords site → tap the bookmark → come back, and it has already moved on
// (anything else sent while browsing freely comes in too, and drops off the list).
// Without it: open the chords site → copy everything → come back → one tap pastes, saves and moves on.
// (iPhone only lets a page read the clipboard on a tap, so the paste stays one tap.)
import * as db from '../db.js';
import { esc, songArt, toast, confetti } from '../ui.js';
import { burst } from '../celebrate.js';
import { cleanPastedSheet, guessLoop, putSheet } from '../sheet.js';
import { searchLinks, openSong } from './song.js';
import { bookmarkReady, setInboxTarget, checkInbox, openSendSetup } from '../inbox.js';

export const needsLyrics = (s) => !String(s.sheet || '').trim() && !String(s.chords || '').trim();

const clean = (t) => t.replace(/\r/g, '').replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim();

/** songs: the list to walk through (in order); onDone(savedCount) runs when the view closes */
export function quickFill(list, onDone) {
  if (!list.length) { toast('לכל השירים כבר יש מילים ✅'); return; }
  const songs = [...list], bm = bookmarkReady();
  // from the home-screen app a link opens in a small Safari window, which has no bookmarks
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  let manual = !bm; // copy & paste (no bookmark, or asked for it)
  let i = 0, saved = 0, opened = false, last = null; // last = { song, before } for undo
  const done = []; // songs filled in this round, for the end screen
  // a little cheer under the bar, by how far along it is
  const cheer = () => {
    const left = songs.length - i, f = i / songs.length;
    if (songs.length === 1) return 'שיר אחד וסיימנו 🎯';
    if (i === 0) return `${songs.length} שירים מחכים · בואו נתחיל 🎸`;
    if (left === 1) return 'אחרון! עוד אחד וזהו 🏁';
    if (f >= .75) return `כמעט שם · עוד ${left} 🔥`;
    if (f >= .5) return `עברנו את החצי · עוד ${left} 💪`;
    return saved ? `יופי! עוד ${left} 🎶` : `עוד ${left} שירים`;
  };
  const ov = document.createElement('div');
  ov.className = 'qf';
  ov.innerHTML = `<div class="qf-top"><button class="pm-btn" data-x aria-label="סגור">✕</button>
      <div class="grow"><b>השלמה מהירה</b><small data-count></small></div><span class="qf-got" data-got hidden></span></div>
    <div class="qf-meter"><div class="qf-prog"><i data-prog></i></div><small class="qf-cheer" data-cheer></small></div>
    <div class="qf-body" data-body></div>`;
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const $ = (s) => ov.querySelector(s);

  const draw = () => {
    if (i >= songs.length) return finish();
    const s = songs[i], links = searchLinks(s);
    opened = false;
    setInboxTarget(s.id);
    $('[data-count]').textContent = `שיר ${i + 1} מתוך ${songs.length}`;
    $('[data-prog]').style.width = `${((i + 1) / songs.length) * 100}%`; // the song on screen already counts: a feeling of progress from the start
    $('[data-cheer]').textContent = cheer();
    const got = $('[data-got]'); got.hidden = !saved; got.textContent = `✓ ${saved}`;
    const prev = last && String(last.song.sheet || '').split('\n').map((l) => l.trim()).filter((l) => l && !/^[A-G][#b]?m?\S*(\s+[A-G][#b]?m?\S*)*$/.test(l)).slice(0, 2);
    $('[data-body]').innerHTML = `
      ${last ? `<div class="qf-saved"><div class="qf-sv1"><span>✓ נשמר: ${esc(last.song.title)}</span><button class="linkish" data-view>צפייה</button><button class="linkish" data-undo>ביטול</button></div>${prev.length ? `<p class="qf-prev" dir="auto">${prev.map(esc).join('<br>')}…</p>` : ''}</div>` : ''}
      <div class="qf-song">${songArt(s, 'lg')}<div><b>${esc(s.title)}</b><small>${esc(s.artist || '')}</small></div></div>
      <ol class="qf-steps" data-steps>
        <li class="on">פותחים את השיר באתר האקורדים</li>
        ${manual ? '<li>מסמנים הכול ומעתיקים</li><li>חוזרים לכאן ומדביקים בהקשה</li>' : (standalone ? '<li>בחלון שנפתח עוברים לספארי המלא (סמל המצפן 🧭), מקישים על שורת הכתובת ← במועדפים: "שלח לג׳אם"</li>' : '<li>מקישים על שורת הכתובת ← במועדפים: "שלח לג׳אם"</li>') + '<li>חוזרים לכאן, וזה עובר לבד לשיר הבא</li>'}
      </ol>
      <a class="btn primary block qf-open" target="_blank" rel="noopener" href="${links.first[1]}" data-open>🔎 פתח ב-${links.first[0]}</a>
      <div class="qf-alt">${links.rest.filter((l) => l.href !== links.first[1]).map((l) => `<a class="linkish" target="_blank" rel="noopener" href="${l.href}" data-open>${l.label}</a>`).join(' · ')}</div>
      <button class="btn primary block qf-paste" data-paste hidden>📋 הדבק ושמור</button>
      <label class="qf-or" data-or hidden>הכפתור לא הדביק? לחיצה ארוכה בתיבה ← Paste
        <textarea class="input qf-ta" data-ta rows="3" placeholder="לחיצה ארוכה כאן ← Paste"></textarea></label>
      ${manual ? (bm ? '<p class="qf-note"><button class="linkish" data-mode>חזרה ל"שלח לג׳אם"</button></p>' : '')
        : '<p class="qf-note">אפשר גם סתם לגלוש באתר ולשלוח כמה שירים ברצף. הכל נכנס לבד.<br><button class="linkish" data-mode>מעדיפים להעתיק ולהדביק?</button></p>'}
      <div class="qf-foot"><button class="btn" data-skip>דלג לשיר הבא</button><button class="btn ghost" data-stop>סיימתי לבינתיים</button></div>`;
  };
  const step = (n) => $('[data-steps]')?.querySelectorAll('li').forEach((li, k) => { li.classList.toggle('on', k === n); li.classList.toggle('done', k < n); });
  const showPaste = () => {
    if (!manual) { if (opened) { step(2); checkInbox(true); } return; }
    if (!opened || !$('[data-paste]')) return;
    step(2);
    const b = $('[data-paste]'); b.hidden = false; b.classList.add('pop');
    $('[data-or]').hidden = false; // the box is there from the start, so a failed button costs no extra tap
    $('[data-open]').classList.remove('primary');
  };
  const save = async (raw) => {
    const s = songs[i];
    const { text, removed } = cleanPastedSheet(raw, { title: s.title, artist: s.artist });
    const sheet = clean(text);
    if (!sheet) { toast('ההדבקה ריקה – העתיקו שוב מהאתר'); return; }
    last = { song: s, before: { sheet: s.sheet, chords: s.chords, sections: s.sections } };
    putSheet(s, sheet);
    if (!s.sections?.length && !s.noGuess) { const loop = guessLoop(sheet); if (loop) s.sections = [{ name: 'מהשיר', chords: loop }]; }
    await db.put('songs', s);
    saved++; done.push(s);
    if (removed) toast(`נוקו ${removed} שורות מהאתר`);
    navigator.vibrate?.(15);
    i++; draw();
    if (i < songs.length) { const g = $('[data-got]'); g.classList.remove('bump'); void g.offsetWidth; g.classList.add('bump'); confetti($('.qf-meter'), 22); }
  };
  const finish = (early = false) => {
    setInboxTarget(null);
    $('[data-prog]').style.width = early ? `${(i / songs.length) * 100}%` : '100%';
    $('[data-count]').textContent = ''; $('[data-got]').hidden = true;
    $('[data-cheer]').textContent = early ? `עצרתם אחרי ${i} מתוך ${songs.length}` : 'עברתם על כל הרשימה 🏁';
    const left = songs.length - saved;
    const list = done.filter((s) => songs.includes(s));
    $('[data-body]').innerHTML = `<div class="qf-end"><span class="qf-big" aria-hidden="true">${saved ? '🎉' : '👋'}</span>
      <b>${saved ? `השלמתם מילים ל-${saved} ${saved === 1 ? 'שיר' : 'שירים'}!` : early ? 'נמשיך בפעם אחרת' : 'עברתם על כל השירים'}</b>
      ${left > 0 ? `<small>${left} עוד בלי מילים · הם יחכו לפעם הבאה</small>` : ''}
      ${list.length ? `<div class="list qf-done">${list.map((x) => `<div class="item" data-song="${x.id}">${songArt(x, 'sm')}<span class="grow"><b>${esc(x.title)}</b><small>${esc(x.artist || '')}</small></span><span class="muted">‹</span></div>`).join('')}</div>` : ''}
      <button class="btn primary block" data-x>סיום</button></div>`;
    if (saved) burst();
  };
  // songs that came in from the bookmark: the one on screen moves on, others drop off the list
  const onInbox = async (e) => {
    const ids = new Set(e.detail || []); if (!ids.size || i >= songs.length) return;
    const cur = songs[i];
    for (let k = songs.length - 1; k > i; k--) if (ids.has(songs[k].id)) { songs.splice(k, 1); saved++; }
    if (ids.has(cur.id)) { last = null; saved++; i++; draw(); }
    else $('[data-count]').textContent = `שיר ${i + 1} מתוך ${songs.length}`;
  };
  document.addEventListener('jam-inbox', onInbox);
  const close = () => {
    setInboxTarget(null); document.removeEventListener('jam-inbox', onInbox);
    document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis);
    document.body.style.overflow = '';
    ov.remove();
    onDone?.(saved);
  };
  // back from the chords site → the paste button lights up
  const onVis = () => { if (document.visibilityState === 'visible') showPaste(); };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('focus', onVis);

  ov.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-x]')) return close();
    if (t.closest('[data-open]')) { opened = true; step(1); setTimeout(showPaste, 1500); return; }
    if (t.closest('[data-mode]')) { manual = !manual; draw(); return; }
    if (t.closest('[data-setup]')) { openSendSetup(); return; }
    if (t.closest('[data-skip]')) { last = null; i++; draw(); return; }
    if (t.closest('[data-stop]')) { finish(true); return; }
    const sv = t.closest('[data-view]') ? last?.song : null, ds = t.closest('.qf-done [data-song]');
    if (sv) { openSong(sv.id); return; }
    if (ds) { openSong(ds.dataset.song, { list: [...ov.querySelectorAll('.qf-done [data-song]')].map((x) => x.dataset.song) }); return; }
    if (t.closest('[data-undo]') && last) {
      const { song, before } = last;
      song.sheet = before.sheet || ''; if (before.chords) song.chords = before.chords; else delete song.chords; if (before.sections) song.sections = before.sections; else delete song.sections;
      await db.put('songs', song);
      saved--; done.splice(done.indexOf(song) >>> 0, 1); i = songs.indexOf(song); last = null; draw();
      toast('בוטל – אפשר להדביק שוב');
      return;
    }
    if (t.closest('[data-paste]')) {
      try {
        const txt = await navigator.clipboard.readText();
        if (!txt.trim()) throw new Error('empty');
        await save(txt);
      } catch {
        // no clipboard access: paste by hand into the box, it saves by itself
        const ta = $('[data-ta]'); $('[data-or]').hidden = false; ta.focus();
        toast('הדביקו בתיבה: לחיצה ארוכה ← Paste');
      }
    }
  });
  ov.addEventListener('paste', (e) => {
    if (!e.target.closest('[data-ta]')) return;
    const txt = e.clipboardData?.getData('text'); if (!txt) return;
    e.preventDefault(); save(txt);
  });
  window.addEventListener('hashchange', close, { once: true });
  draw();
}
