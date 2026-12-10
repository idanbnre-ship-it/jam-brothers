// 📜 Quick fill: one button walks through every song that has no lyrics yet.
// With "שלח לג׳אם" set up: open the chords site → tap the bookmark → come back, and it has already moved on
// (anything else sent while browsing freely comes in too, and drops off the list).
// Without it: open the chords site → copy everything → come back → one tap pastes, saves and moves on.
// (iPhone only lets a page read the clipboard on a tap, so the paste stays one tap.)
import * as db from '../db.js';
import { esc, songArt, toast } from '../ui.js';
import { cleanPastedSheet, guessLoop } from '../sheet.js';
import { searchLinks } from './song.js';
import { bookmarkReady, setInboxTarget, checkInbox, openSendSetup } from '../inbox.js';

export const needsLyrics = (s) => !String(s.sheet || '').trim();

const clean = (t) => t.replace(/\r/g, '').replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim();

/** songs: the list to walk through (in order); onDone(savedCount) runs when the view closes */
export function quickFill(list, onDone) {
  if (!list.length) { toast('לכל השירים כבר יש מילים ✅'); return; }
  const songs = [...list], bm = bookmarkReady();
  // from the home-screen app a link opens in a small Safari window, which has no bookmarks
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  let manual = !bm; // copy & paste (no bookmark, or asked for it)
  let i = 0, saved = 0, opened = false, last = null; // last = { song, before } for undo
  const ov = document.createElement('div');
  ov.className = 'qf';
  ov.innerHTML = `<div class="qf-top"><button class="pm-btn" data-x aria-label="סגור">✕</button>
      <div class="grow"><b>השלמה מהירה</b><small data-count></small></div></div>
    <div class="qf-prog"><i data-prog></i></div>
    <div class="qf-body" data-body></div>`;
  document.body.appendChild(ov);
  document.body.style.overflow = 'hidden';
  const $ = (s) => ov.querySelector(s);

  const draw = () => {
    if (i >= songs.length) return finish();
    const s = songs[i], links = searchLinks(s);
    opened = false;
    setInboxTarget(s.id);
    $('[data-count]').textContent = `${i + 1} מתוך ${songs.length}`;
    $('[data-prog]').style.width = `${(i / songs.length) * 100}%`;
    $('[data-body]').innerHTML = `
      ${last ? `<div class="qf-saved"><span>✓ נשמר: ${esc(last.song.title)}</span><button class="linkish" data-undo>ביטול</button></div>` : ''}
      <div class="qf-song">${songArt(s, 'lg')}<div><b>${esc(s.title)}</b><small>${esc(s.artist || '')}</small></div></div>
      <ol class="qf-steps" data-steps>
        <li class="on">פותחים את השיר באתר האקורדים</li>
        ${manual ? '<li>מסמנים הכול ומעתיקים</li><li>חוזרים לכאן ומדביקים בהקשה</li>' : (standalone ? '<li>בחלון שנפתח עוברים לספארי המלא (סמל המצפן 🧭), מקישים על שורת הכתובת ← במועדפים: "שלח לג׳אם"</li>' : '<li>מקישים על שורת הכתובת ← במועדפים: "שלח לג׳אם"</li>') + '<li>חוזרים לכאן, וזה עובר לבד לשיר הבא</li>'}
      </ol>
      <a class="btn primary block qf-open" target="_blank" rel="noopener" href="${links.first[1]}" data-open>🔎 פתח ב-${links.first[0]}</a>
      <div class="qf-alt">${links.rest.filter((l) => l.href !== links.first[1]).map((l) => `<a class="linkish" target="_blank" rel="noopener" href="${l.href}" data-open>${l.label}</a>`).join(' · ')}</div>
      <button class="btn primary block qf-paste" data-paste hidden>📋 הדבק ושמור</button>
      <textarea class="input qf-ta" data-ta rows="4" hidden placeholder="לחיצה ארוכה כאן ← הדבק"></textarea>
      ${manual ? (bm ? '<p class="qf-note"><button class="linkish" data-mode>חזרה ל"שלח לג׳אם"</button></p>' : '<p class="qf-note">יש דרך מהירה יותר: <button class="linkish" data-setup>כפתור "שלח לג׳אם" בספארי</button></p>')
        : '<p class="qf-note">אפשר גם סתם לגלוש באתר ולשלוח כמה שירים ברצף. הכל נכנס לבד.<br><button class="linkish" data-mode>מעדיפים להעתיק ולהדביק?</button></p>'}
      <div class="qf-foot"><button class="btn" data-skip>דלג לשיר הבא</button></div>`;
  };
  const step = (n) => $('[data-steps]')?.querySelectorAll('li').forEach((li, k) => { li.classList.toggle('on', k === n); li.classList.toggle('done', k < n); });
  const showPaste = () => {
    if (!manual) { if (opened) { step(2); checkInbox(true); } return; }
    if (!opened || !$('[data-paste]')) return;
    step(2);
    const b = $('[data-paste]'); b.hidden = false; b.classList.add('pop');
    $('[data-open]').classList.remove('primary');
  };
  const save = async (raw) => {
    const s = songs[i];
    const { text, removed } = cleanPastedSheet(raw, { title: s.title, artist: s.artist });
    const sheet = clean(text);
    if (!sheet) { toast('ההדבקה ריקה – העתיקו שוב מהאתר'); return; }
    last = { song: s, before: { sheet: s.sheet, sections: s.sections } };
    s.sheet = sheet;
    if (!s.sections?.length) { const loop = guessLoop(sheet); if (loop) s.sections = [{ name: 'מהשיר', chords: loop }]; }
    await db.put('songs', s);
    saved++;
    toast(removed ? `המילים נשמרו 📜 · נוקו ${removed} שורות מהאתר` : 'המילים נשמרו 📜');
    i++; draw();
  };
  const finish = () => {
    $('[data-prog]').style.width = '100%';
    $('[data-count]').textContent = '';
    $('[data-body]').innerHTML = `<div class="qf-end"><span class="qf-big" aria-hidden="true">🎉</span>
      <b>${saved ? `השלמתם מילים ל-${saved} ${saved === 1 ? 'שיר' : 'שירים'}` : 'עברתם על כל השירים'}</b>
      ${songs.length - saved > 0 ? `<small>${songs.length - saved} דילגתם עליהם · אפשר לחזור אליהם בפעם הבאה</small>` : ''}
      <button class="btn primary block" data-x>סיום</button></div>`;
  };
  // songs that came in from the bookmark: the one on screen moves on, others drop off the list
  const onInbox = async (e) => {
    const ids = new Set(e.detail || []); if (!ids.size || i >= songs.length) return;
    const cur = songs[i];
    for (let k = songs.length - 1; k > i; k--) if (ids.has(songs[k].id)) { songs.splice(k, 1); saved++; }
    if (ids.has(cur.id)) { last = null; saved++; i++; draw(); }
    else $('[data-count]').textContent = `${i + 1} מתוך ${songs.length}`;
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
    if (t.closest('[data-undo]') && last) {
      const { song, before } = last;
      song.sheet = before.sheet || ''; if (before.sections) song.sections = before.sections; else delete song.sections;
      await db.put('songs', song);
      saved--; i = songs.indexOf(song); last = null; draw();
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
        const ta = $('[data-ta]'); ta.hidden = false; ta.focus();
        toast('הדביקו בתיבה (לחיצה ארוכה ← הדבק)');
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
