// ✅ Home: "מה כדאי לעשות עכשיו" – a checklist of three tasks under the main card, in a fixed order of importance:
//   1. גיבוי (tag "חשוב", red icon) → a sheet that explains the two kinds of backup file and saves one
//   2. הוסיפו שירים חדשים → the suggestions gallery (batches of 15) · 3. השלימו אקורדים → quick fill over today's batch
// Chords are a daily batch too: 5 songs with words but no chords (5 stars first, then the rest, a different draw each day);
// the task is done once at least one of them got chords.
// Each row has a circle: a finished task is ticked and dimmed, and the bar on top fills as "N מתוך 3" grows.
import * as db from './db.js';
import { esc, refresh, toast, modal } from './ui.js';
import { ic } from './icons.js';
import { K } from './config.js';
import { needsBackup, backupNow } from './backup.js';
import { hasChordsIn, playText } from './sheet.js';

const CH_KEY = 'chords:day', TD_KEY = 'todo:day', CH_BATCH = 5;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
/** today's chords batch: [{ day, ids, prev, done }] kept in the db; a new day draws again, 5 stars first, and skips yesterday's songs while others are left */
async function chordsDay(pool, st) {
  let rec = await db.kvGet(CH_KEY, null);
  const have = new Set(pool.map((x) => x.id));
  if (!rec || rec.day !== today()) {
    const prev = rec?.ids || [];
    const tier = (x) => (x.rating === 5 ? 0 : x.rating === 4 ? 1 : 2);
    const order = (list) => shuffle([...list]).sort((a, b) => tier(a) - tier(b));
    const fresh = order(pool.filter((x) => !prev.includes(x.id))), again = order(pool.filter((x) => prev.includes(x.id)));
    rec = { day: today(), ids: [...fresh, ...again].slice(0, CH_BATCH).map((x) => x.id), prev, done: false };
    if (rec.ids.length) await db.kvSet(CH_KEY, rec);
  } else if (!rec.done && rec.ids.some((id) => st.per.get(id)?.song && !st.per.get(id).song.removed && !have.has(id))) rec.done = true; // one of them got chords (it left the pool)
  return rec;
}

const TASKS = {
  backup: { icon: 'cloud', title: 'גיבוי', warn: true, tag: 'חשוב' },
  sug: { icon: 'music-note-03', title: 'הוסיפו שירים חדשים' },
  chords: { icon: 'guitar', title: 'השלימו אקורדים' },
};
const row = (k, done, sub, ok = false) => { const t = TASKS[k];
  return `<button type="button" class="nw-row${done ? ' done' : ''}" data-nw="${k}"><span class="nw-ic${t.warn ? ' warn' : ''}">${ic(t.icon)}</span><span class="grow"><b>${esc(t.title)}${t.tag && !done ? `<span class="nw-tag">${esc(t.tag)}</span>` : ''}</b><small${ok ? ' class="ok"' : ''}>${esc(sub)}</small></span><span class="td-chk" aria-label="${done ? 'הושלם' : 'מחכה'}">${ic('tick-02')}</span><span class="nw-go" aria-hidden="true">←</span></button>`; };

const nwOpen = () => { try { return localStorage.getItem(K('homeFold:news')) !== '0'; } catch { return true; } };

export function newsHTML() {
  return `<section class="home-news home-fold${nwOpen() ? '' : ' closed'}" data-news><div class="tp-hd"><b>המלצות נוספות</b><span class="td-sub" data-nw-cnt></span><button type="button" class="tl-chv" data-fold="news" aria-expanded="${nwOpen()}" aria-label="קיפול האזור">${ic('arrow-down-01')}</button></div><div class="tl-body"><div><div class="td-prog"><i data-nw-bar></i></div><div class="nw-list" data-nw-list></div></div></div></section>`;
}

/** the sheet behind the backup row: what each kind of backup file holds, and a button for each */
function backupSheet(onFull) { // onFull(kind): 'lite' | 'full' once a file was saved
  modal(`<h2 style="margin:0 0 6px">💾 גיבוי</h2>
    <p class="muted small" style="margin:0 0 14px">הכול שמור רק בטלפון. מחיקת האפליקציה ממסך הבית <b>מוחקת את כל המידע</b>, אז שומרים עותק בקבצים (iCloud Drive).</p>
    <div class="card bk-opt"><h3>⚡ גיבוי מהיר</h3>
      <p class="small">קובץ קטן שנוצר בשניות. כולל את <b>כל הנתונים</b>: השירים, המילים והאקורדים, הג׳אמים, הפלייליסטים, הבחירות שלך ושמות הזמרים.<br><b>לא כולל</b> תמונות, סרטונים והקלטות.</p>
      <button class="btn block" data-bk="lite">⚡ שמור גיבוי מהיר</button></div>
    <div class="card bk-opt"><h3>🗂️ גיבוי ידני מלא</h3>
      <p class="small">קובץ אחד שכולל <b>הכול</b>: כל מה שבגיבוי המהיר, ובנוסף כל התמונות, הסרטונים וההקלטות. גדול יותר ולוקח קצת יותר זמן.<br>הגיבוי המהיר מסמן את המשימה כגמורה להיום, אבל רק הגיבוי המלא מסיר את ההתראה "יש שינויים שטרם גובו" שבמסך הג׳אמים.</p>
      <button class="btn primary block" data-bk="full">💾 שמור גיבוי מלא</button></div>
    <ol class="small" style="padding-inline-start:18px;line-height:1.7;margin:12px 0 0"><li>לוחצים על אחד הכפתורים</li><li>בחלון השיתוף בוחרים "שמירה בקבצים"</li><li>בוחרים iCloud Drive ולוחצים "שמירה"</li></ol>
    <p class="small" style="margin:12px 0 0"><a href="#/backup" data-bkmore>שחזור מקובץ וגיבוי אוטומטי לגיטהאב ←</a></p>`, (m, close) => {
    m.querySelectorAll('[data-bk]').forEach((b) => {
      b.onclick = async () => {
        const full = b.dataset.bk === 'full', label = b.textContent;
        m.querySelectorAll('[data-bk]').forEach((x) => { x.disabled = true; });
        b.textContent = 'מכין…';
        try {
          const r = await backupNow(full);
          if (r.done) { close(); toast(full ? 'הגיבוי המלא נשמר ✅' : 'הגיבוי המהיר נשמר ✅'); onFull(full ? 'full' : 'lite'); }
        } catch (err) { toast('שגיאה בגיבוי: ' + err.message); }
        m.querySelectorAll('[data-bk]').forEach((x) => { x.disabled = false; }); b.textContent = label;
      };
    });
    m.querySelector('[data-bkmore]').onclick = () => close();
  });
}

/** fills the checklist: backup and chords at once, the suggestions when they arrive (their search can take a moment) */
export async function mountNews(sec, st, picks) {
  if (!sec) return;
  const box = sec.querySelector('[data-nw-list]'), bar = sec.querySelector('[data-nw-bar]'), cnt = sec.querySelector('[data-nw-cnt]');
  const alive = () => sec.isConnected;

  // songs with words but no chords: the pool for today's batch of 5
  const pool = st.rows.map((r) => r.song).filter((x) => !x.removed && String(x.sheet || '').trim() && !hasChordsIn(playText(x)));
  const rec = await chordsDay(pool, st);
  const batch = rec.ids.map((id) => st.per.get(id)?.song).filter((x) => x && !x.removed);
  const chordsDone = !pool.length || !batch.length || rec.done;
  let sug = [], sugDone = false, sugKnown = false, S = null;
  // what was done today (kept in the db): which backup was saved, how many songs were added from the suggestions
  let day = await db.kvGet(TD_KEY, null);
  if (!day || day.day !== today()) day = { day: today(), backup: null, added: 0 };
  const saveDay = () => db.kvSet(TD_KEY, day);
  const doneN = () => rec.doneN || batch.filter((x) => !pool.some((y) => y.id === x.id)).length || 1; // songs that got chords today
  const state = { backup: !needsBackup() || !!day.backup, chords: chordsDone };
  const plural = (n, one, many) => (n === 1 ? one : many.replace('#', n));
  const subs = {
    backup: () => (day.backup ? [`גיבוי ${day.backup === 'full' ? 'מלא' : 'מהיר'} הסתיים בהצלחה!`, true] : state.backup ? ['הכול מגובה ✓', true] : ['יש שינויים שטרם גובו. שומרים עותק בקבצים']),
    sug: () => (!sugKnown ? ['מחפשים שירים לפי הטעם שלכם…'] : state.sug ? (day.added ? [plural(day.added, 'הוספת שיר חדש!', 'הוספת # שירים חדשים!'), true] : sugDone ? ['עברתם על כל השירים להיום!', true] : ['אין המלצות כרגע, ננסה שוב מחר']) : [`${sug.length} שירים להיום, לפי הטעם שלכם`]),
    chords: () => (!pool.length && !rec.doneN ? ['לכל השירים יש אקורדים ✓', true] : state.chords ? [`מעולה! השלמת אקורדים ${plural(doneN(), 'לשיר אחד', 'ל-# שירים')}!`, true] : [`${batch.length} שירים להיום · אקורדים לשיר אחד לפחות`]),
  };
  const draw = () => {
    state.sug = sugKnown && !sug.length;
    box.innerHTML = ['backup', 'sug', 'chords'].map((k) => { const [t, ok] = subs[k](); return row(k, state[k], t, !!ok && state[k]); }).join('');
    const n = ['backup', 'sug', 'chords'].filter((k) => state[k]).length;
    cnt.textContent = `${n} מתוך 3`;
    requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = `${Math.round(n / 3 * 100)}%`; }));
  };
  state.sug = false; draw();

  S = await import('./suggest.js');
  sug = await S.suggestions().catch(() => []);
  sugDone = S.dayInfo.finished; sugKnown = true;
  if (alive()) draw();

  sec.onclick = async (e) => {
    const r = e.target.closest('[data-nw]'); if (!r) return;
    const k = r.dataset.nw;
    if (k === 'backup') backupSheet((kind) => { day.backup = day.backup === 'full' ? 'full' : kind; state.backup = true; saveDay(); if (alive()) draw(); });
    else if (k === 'sug') {
      if (!sugKnown) return;
      if (!sug.length && sugDone) { // all of today's batch is done: "עוד הצעות" brings 15 more
        toast('מחפשים עוד שירים בשבילכם…'); sug = await S.moreSuggestions().catch(() => []);
        if (!sug.length) { toast('אין עוד הצעות כרגע. ננסה שוב מאוחר יותר'); return; }
      }
      if (!sug.length) { toast('אין המלצות כרגע. ננסה שוב מחר'); return; }
      const { openSuggestionGallery } = await import('./views/sugsheet.js');
      await openSuggestionGallery(sug, { isNew: (id) => !st.per.get(id) || st.per.get(id).song.removed, onDone: async (n) => { if (n) { day.added += n; await saveDay(); toast(n === 1 ? 'שיר אחד נוסף ✓' : `${n} שירים נוספו ✓`); } refresh(); } });
    } else if (k === 'chords') {
      // a finished task can still be done again: the batch songs that still lack chords, else 5 more from the pool
      let songs = batch.filter((x) => pool.some((y) => y.id === x.id));
      if (!songs.length) { songs = pool.filter((x) => !rec.ids.includes(x.id)).slice(0, CH_BATCH); if (songs.length) { rec.ids.push(...songs.map((x) => x.id)); batch.push(...songs); } }
      if (!songs.length) { toast('לכל השירים יש כבר אקורדים ✓'); return; }
      const { quickFill } = await import('./views/quickfill.js');
      quickFill(songs, async (n) => { if (n) { rec.doneN = (rec.doneN || 0) + n; rec.done = true; await db.kvSet(CH_KEY, rec); refresh(); } });
    }
  };
}
