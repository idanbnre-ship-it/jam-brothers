// 🎸 "שלח לג׳אם": a Safari bookmark that sends the chords on the page you're looking at straight into the app.
// The bookmark finds the part of the page with the chords (or what you selected), and adds it as a small file to
// the backup gist. When the app opens it picks those up, matches each one to a song by its name (a new song when
// there's none), cleans it and saves it. Without the cloud backup the bookmark copies clean text instead.
import * as db from './db.js';
import { inboxKeys, takeInbox, isOn } from './cloud.js';
import { allSongs, ensureSong } from './store.js';
import { cleanPastedSheet, guessLoop } from './sheet.js';
import { modal, toast, refresh } from './ui.js';
import { toastUndo } from './recplayer.js';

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
      if (!s) { s = await ensureSong(guessFromPage(p)); created = true; songs.push(s); }
      const before = { sheet: s.sheet, sections: s.sections };
      s.sheet = cleanPastedSheet(p.text, { title: s.title, artist: s.artist }).text;
      if (!s.sections?.length) { const loop = guessLoop(s.sheet); if (loop) s.sections = [{ name: 'מהשיר', chords: loop }]; }
      await db.put('songs', s);
      undo.push({ s, before, created });
    }
    refresh();
    const msg = undo.length === 1 ? `🎸 "${undo[0].s.title}" ${undo[0].created ? 'נוסף עם אקורדים' : 'קיבל אקורדים'}` : `🎸 ${undo.length} שירים קיבלו אקורדים`;
    toastUndo(msg, async () => {
      for (const u of undo) {
        if (u.created) { await db.del('songs', u.s.id); continue; }
        u.s.sheet = u.before.sheet || ''; if (u.before.sections) u.s.sections = u.before.sections; else delete u.s.sections;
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
  modal(`<h2>🎸 כפתור "שלח לג׳אם" בספארי</h2>
    <p class="muted small" style="margin-top:-4px">בדף אקורדים (Tab4U, נגנו, Ultimate Guitar…) מקישים על הכפתור במועדפים, והשיר נכנס לאפליקציה עם האקורדים. הגדרה של דקה, פעם אחת בכל טלפון.</p>
    ${cloud ? '' : `<div class="send-warn">⚠️ ${isOn() ? 'הגיבוי לענן עוד לא סיים להתחבר.' : 'הגיבוי לענן כבוי.'} בלי הגיבוי הכפתור רק מעתיק את השיר, ובאפליקציה מדביקים. כדי שהשירים ייכנסו לבד, הפעילו גיבוי בהגדרות ואז חזרו לכאן.</div>`}
    <ol class="send-steps">
      <li><button class="btn primary" data-copybm>📋 העתק את הכפתור</button></li>
      <li>בספארי, בכל דף: <b>⬆︎ שיתוף</b> ← <b>הוספת סימנייה</b> ← שומרים ב<b>מועדפים</b>.</li>
      <li>פותחים את המועדפים (📖), <b>עריכה</b>, מקישים על הסימנייה החדשה:<br>שם: <b>🎸 שלח לג׳אם</b>, ובכתובת מוחקים הכל ו<b>מדביקים</b>.</li>
      <li>זהו. בדף אקורדים: 📖 ← <b>🎸 שלח לג׳אם</b>.</li>
    </ol>
    <p class="muted small" style="margin:0">הכפתור כולל את מפתח הגיבוי שלכם (הרשאה ל-Gist בלבד). אל תשתפו אותו.</p>`, (m) => {
    m.querySelector('[data-copybm]').onclick = async (e) => {
      const btn = e.currentTarget, code = bookmarkCode();
      try { await navigator.clipboard.writeText(code); }
      catch { const a = document.createElement('textarea'); a.value = code; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); }
      btn.textContent = '✓ הועתק'; toast('הכפתור הועתק. עכשיו לספארי 👆');
    };
  });
}
