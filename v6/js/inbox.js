// 🎸 "שלח לג׳אם": a Safari bookmark that sends the chords on the page you're looking at straight into the app.
// The bookmark finds the part of the page with the chords (or what you selected), and adds it as a small file to
// the backup gist. When the app opens it picks those up, matches each one to a song by its name (a new song when
// there's none), cleans it and saves it. Without the cloud backup the bookmark copies clean text instead.
import * as db from './db.js';
import { inboxKeys, takeInbox, isOn } from './cloud.js';
import { allSongs, ensureSong } from './store.js';
import { cleanPastedSheet, guessLoop, putSheet } from './sheet.js';
import { modal, toast, refresh } from './ui.js';
import { toastUndo } from './recplayer.js';
import { K } from './config.js';

// set once the bookmark was copied in the setup (we can't see Safari, so this is our best guess that it's there)
const BM = K('sendbm');
// switched off: the Safari bookmark could not be set up on iOS 26, so quick fill stays on copy & paste
export const BOOKMARK_ON = false;
export const bookmarkReady = () => { if (!BOOKMARK_ON) return false; try { return !!inboxKeys() && !!localStorage.getItem(BM); } catch { return false; } };
// the song quick fill is showing now: a page that matches no song by name goes to it
let target = null;
export const setInboxTarget = (id) => { target = id; };

/* Runs on the chords page, inside Safari. Kept in plain old JavaScript and without comments inside,
   because it becomes one line in a bookmark. T = token, G = gist id (empty: copy instead of sending). */
function grab(T, G) {
  var CH = /^[\s|()]*(?:[A-H](?:#|b)?(?:m|maj|min|dim|aug|sus|add|M)?\d*(?:\/[A-H](?:#|b)?)?[\s|()]*)+$/;
  var note = function (m, c) { var d = document.getElementById('jamb-note'); if (!d) { d = document.createElement('div'); d.id = 'jamb-note'; d.style.cssText = 'position:fixed;z-index:2147483647;left:50%;bottom:28px;transform:translateX(-50%);color:#fff;font:600 15px -apple-system,system-ui,sans-serif;padding:12px 18px;border-radius:99px;box-shadow:0 10px 30px rgba(0,0,0,.4);direction:rtl;max-width:90vw;text-align:center'; document.body.appendChild(d); } d.textContent = m; d.style.background = c || '#2a1b4a'; clearTimeout(d._t); d._t = setTimeout(function () { d.remove(); }, 3500); };
  var sel = String(window.getSelection() || '').trim(), best = null, bs = 0, bl = 0;
  if (sel.length < 40) {
    var els = document.querySelectorAll('pre,table,div,section,article,code');
    for (var i = 0; i < els.length; i++) {
      var t = els[i].innerText || ''; if (t.length > 60000) continue;
      var L = t.split('\n'), n = 0;
      for (var j = 0; j < L.length; j++) if (L[j].trim() && CH.test(L[j])) n++;
      if (n > bs || (n === bs && n > 0 && t.length < bl)) { bs = n; best = els[i]; bl = t.length; }
    }
  }
  var text = sel.length >= 40 ? sel : (best && bs >= 2 ? best.innerText : '');
  if (!text) { note('לא מצאתי אקורדים בדף הזה. סמנו את השיר ונסו שוב', '#9f1239'); return; }
  var h = document.querySelector('h1'), p = { app: 'jam-brothers', v: 1, url: location.href, title: document.title, h1: h ? h.innerText.trim() : '', text: text, at: new Date().toISOString() };
  var copy = function () { var a = document.createElement('textarea'); a.value = text; a.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (e) {} a.remove(); note('📋 הועתק · הדביקו באפליקציה'); };
  if (!T) { copy(); return; }
  note('שולח לג׳אם…');
  var f = {}; f['jam-inbox-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6) + '.json'] = { content: JSON.stringify(p) };
  fetch('https://api.github.com/gists/' + G, { method: 'PATCH', headers: { Authorization: 'Bearer ' + T, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: JSON.stringify({ files: f }) })
    .then(function (r) { if (!r.ok) throw 0; note('✓ נשלח לג׳אם · ' + (p.h1 || document.title).slice(0, 40), '#047857'); })
    .catch(copy);
}

/** the bookmark's address (one line) */
export function bookmarkCode() {
  const k = inboxKeys();
  const src = grab.toString().replace(/\n\s*/g, ' ');
  return `javascript:(${src})(${JSON.stringify(k?.token || '')},${JSON.stringify(k?.gistId || '')});void 0`;
}

// ── matching a page to a song
const norm = (s) => (s || '').toLowerCase().replace(/[֑-ׇ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** title + artist from the page's title, for a song that isn't in the library yet */
export function guessFromPage(p) {
  const t = (p.title || '').replace(/\s*[|@–-]\s*(tab4u|ultimate[\s-]?guitar|נגנו|nagnu)[^|]*$/i, '').trim();
  let m = t.match(/^(?:אקורדים\s+(?:לשיר|ל)\s*)?(.+?)\s+(?:של|-|–)\s+(.+?)(?:\s+אקורדים.*)?$/);
  if (m) return { title: m[1].trim(), artist: m[2].trim() };
  m = t.match(/^(.+?)\s+(?:chords|tab|tabs|ukulele)(?:\s+(?:ver\.?\s*\d+\s*)?)?\s*by\s+(.+?)$/i);
  if (m) return { title: m[1].replace(/\b\w/g, (c) => c.toUpperCase()).trim(), artist: m[2].trim() };
  return { title: (p.h1 || t || 'שיר חדש').slice(0, 80), artist: '' };
}
export function matchSong(p, songs) {
  const page = ' ' + norm(`${p.title} ${p.h1}`) + ' ';
  let best = null, score = 0;
  for (const s of songs) {
    const t = norm(s.title); if (t.length < 2 || !page.includes(' ' + t + ' ')) continue;
    const a = norm(s.artist), sc = t.length + (a && page.includes(a) ? 100 : 0);
    if (sc > score) { score = sc; best = s; }
  }
  return best;
}

/** apply the waiting items; one toast with "בטל" */
let busy = false, lastCheck = 0;
export async function checkInbox(force = false) {
  if (busy || !inboxKeys() || (!force && Date.now() - lastCheck < 8000)) return;
  busy = true; lastCheck = Date.now();
  try {
    const items = (await takeInbox()).filter((p) => p?.app === 'jam-brothers' && p.text);
    if (!items.length) return;
    const songs = await allSongs(), undo = [];
    for (const p of items) {
      let s = matchSong(p, songs), created = false;
      if (!s && target) { const t = songs.find((x) => x.id === target); if (t && !String(t.chords || '').trim()) s = t; }
      if (!s) { s = await ensureSong(guessFromPage(p)); created = true; songs.push(s); }
      const before = { sheet: s.sheet, chords: s.chords, sections: s.sections };
      const txt = cleanPastedSheet(p.text, { title: s.title, artist: s.artist }).text;
      putSheet(s, txt);
      if (!s.sections?.length && !s.noGuess) { const loop = guessLoop(txt); if (loop) s.sections = [{ name: 'מהשיר', chords: loop }]; }
      await db.put('songs', s);
      undo.push({ s, before, created });
    }
    refresh();
    const msg = undo.length === 1 ? `🎸 "${undo[0].s.title}" ${undo[0].created ? 'נוסף עם אקורדים' : 'קיבל אקורדים'}` : `🎸 ${undo.length} שירים קיבלו אקורדים`;
    toastUndo(msg, async () => {
      for (const u of undo) {
        if (u.created) { await db.del('songs', u.s.id); continue; }
        u.s.sheet = u.before.sheet || ''; if (u.before.chords) u.s.chords = u.before.chords; else delete u.s.chords; if (u.before.sections) u.s.sections = u.before.sections; else delete u.s.sections;
        await db.put('songs', u.s);
      }
      refresh(); toast('בוטל');
    }, 7000);
    document.dispatchEvent(new CustomEvent('jam-inbox', { detail: undo.map((u) => u.s.id) }));
  } catch (e) { console.warn('inbox', e); }
  finally { busy = false; }
}

export function setupInbox() {
  checkInbox(true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkInbox(); });
}

/** one-time setup: copy the bookmark and save it in Safari's favourites */
export function openSendSetup() {
  const cloud = !!inboxKeys();
  // one short step per screen, each with a small picture of what you'll see on the phone
  const STEPS = [
    { t: 'מה זה?', p: 'כפתור קטן בספארי. כשאתם בדף של שיר באתר אקורדים, לוחצים עליו, והשיר נכנס לאפליקציה עם האקורדים.',
      pic: `<div class="sw-pic"><div class="swp-url">tab4u.com</div><div class="swp-ln"><b>Am</b> ───── <b>G</b></div><div class="swp-ln"><b>F</b> ────── <b>C</b></div><div class="swp-bm hl">🎸 שלח לג׳אם</div><div class="swp-ok">✓ השיר נכנס לאפליקציה</div></div>`,
      go: 'בואו נתקין · דקה אחת' },
    { t: 'מעתיקים', p: 'לוחצים על הכפתור הצהוב. זה מעתיק את הכפתור שנשים בספארי.', copy: true },
    { t: 'שומרים סימנייה', p: 'פותחים את אפליקציית ספארי, בכל דף שהוא. לוחצים על ☰ שבשורת הכתובת ← <b><bdi dir="ltr">Add Bookmark to…</bdi></b> (הוספת סימנייה אל…) ← בוחרים <b><bdi dir="ltr">Favorites</bdi></b> (מועדפים) ← <b><bdi dir="ltr">Save</bdi></b>.',
      pic: `<div class="sw-pic"><div class="swp-row" dir="ltr">⬆ Share</div><div class="swp-row" dir="ltr">🔖 Add to Bookmarks</div><div class="swp-row hl" dir="ltr">📖 Add Bookmark to…</div></div>` },
    { t: 'מדביקים', p: 'מקישים על שורת הכתובת, ומתחתיה מופיעים המועדפים. <b>לחיצה ארוכה</b> על הסימנייה ששמרתם ← <b><bdi dir="ltr">Edit</bdi></b> (עריכה). בשם כותבים "שלח לג׳אם", ובכתובת מוחקים הכל ו<b>מדביקים</b>.',
      pic: `<div class="sw-pic"><div class="swp-fav"><span>⭐<small>Google</small></span><span class="hl">📄<small>tab4u</small></span><span>⭐<small>YouTube</small></span></div><div class="swp-row hl" dir="ltr">✏️ Edit</div><div class="swp-f" dir="ltr">javascript:(function…</div></div>` },
    { t: 'זהו! 🎉', p: 'מעכשיו, בדף של שיר באתר אקורדים: מקישים על <b>שורת הכתובת</b> ← במועדפים: <b>🎸 שלח לג׳אם</b>. השיר יופיע כאן לבד.',
      pic: `<div class="sw-pic"><div class="swp-url">tab4u.com</div><div class="swp-fav"><span>⭐<small>Google</small></span><span class="hl">🎸<small>שלח לג׳אם</small></span><span>⭐<small>YouTube</small></span></div></div>`, go: 'סיום' },
  ];
  modal('<div data-sw></div>', (m, close) => {
    let i = 0, copied = false;
    const box = m.querySelector('[data-sw]');
    const draw = () => {
      const s = STEPS[i];
      box.innerHTML = `<div class="sw-dots">${STEPS.map((_, k) => `<i class="${k === i ? 'on' : k < i ? 'done' : ''}"></i>`).join('')}</div>
        <h2>${i ? `<span class="sw-n">${i}</span>` : '🎸 '}${s.t}</h2>
        <p class="sw-p">${s.p}</p>
        ${s.pic || ''}
        ${s.copy ? `<button class="btn primary block sw-big" data-copybm>${copied ? '✓ הועתק' : '📋 העתק'}</button>
          ${cloud ? '' : `<div class="send-warn">⚠️ הגיבוי לענן ${isOn() ? 'עוד מתחבר' : 'כבוי'}, אז בינתיים הכפתור רק יעתיק את השיר, ותדביקו אותו כאן. כדי שזה ייכנס לבד, הפעילו גיבוי בהגדרות.</div>`}
          <p class="muted small sw-fine">בכפתור יש את מפתח הגיבוי שלכם. אל תשלחו אותו לאחרים.</p>` : ''}
        <div class="sw-nav">${i ? '<button class="btn ghost" data-back>→ חזרה</button>' : '<span></span>'}
          <button class="btn ${s.copy && !copied ? '' : 'primary'}" data-next>${s.go || 'הבא ←'}</button></div>`;
    };
    m.onclick = async (e) => {
      if (e.target.closest('[data-back]')) { i--; draw(); return; }
      if (e.target.closest('[data-next]')) { if (i === STEPS.length - 1) return close(); i++; draw(); return; }
      if (e.target.closest('[data-copybm]')) {
        const code = bookmarkCode();
        try { await navigator.clipboard.writeText(code); }
        catch { const a = document.createElement('textarea'); a.value = code; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); }
        copied = true; try { localStorage.setItem(BM, '1'); } catch {} toast('הועתק ✓'); draw();
      }
    };
    draw();
  });
}
