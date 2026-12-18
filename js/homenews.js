// ✅ Home: "מה כדאי לעשות עכשיו" – a checklist of three tasks under the main card, in a fixed order of importance:
//   1. גיבוי (tag "חשוב", red icon) → a sheet that explains the two kinds of backup file and saves one
//   2. הוסיפו שירים חדשים → the suggestions gallery (batches of 15) · 3. השלימו אקורדים → quick fill over loved songs
// Each row has a circle: a finished task is ticked and dimmed, and the bar on top fills as "N מתוך 3" grows.
import { esc, refresh, toast, modal } from './ui.js';
import { ic } from './icons.js';
import { needsBackup, backupNow } from './backup.js';
import { hasChordsIn, playText } from './sheet.js';

const TASKS = {
  backup: { icon: 'cloud', title: 'גיבוי', warn: true, tag: 'חשוב' },
  sug: { icon: 'music-note-03', title: 'הוסיפו שירים חדשים' },
  chords: { icon: 'guitar', title: 'השלימו אקורדים' },
};
const row = (k, done, sub) => { const t = TASKS[k];
  return `<button type="button" class="nw-row${done ? ' done' : ''}" data-nw="${k}"><span class="nw-ic${t.warn ? ' warn' : ''}">${ic(t.icon)}</span><span class="grow"><b>${esc(t.title)}${t.tag && !done ? `<span class="nw-tag">${esc(t.tag)}</span>` : ''}</b><small>${esc(sub)}</small></span><span class="td-chk" aria-label="${done ? 'הושלם' : 'מחכה'}">${ic('tick-02')}</span><span class="nw-go" aria-hidden="true">←</span></button>`; };

export function newsHTML() {
  return `<section class="home-news" data-news><div class="tp-hd"><b>מה כדאי לעשות עכשיו</b><span class="td-sub" data-nw-cnt></span></div><div class="td-prog"><i data-nw-bar></i></div><div class="nw-list" data-nw-list></div></section>`;
}

/** the sheet behind the backup row: what each kind of backup file holds, and a button for each */
function backupSheet(onFull) {
  modal(`<h2 style="margin:0 0 6px">💾 גיבוי</h2>
    <p class="muted small" style="margin:0 0 14px">הכול שמור רק בטלפון. מחיקת האפליקציה ממסך הבית <b>מוחקת את כל המידע</b>, אז שומרים עותק בקבצים (iCloud Drive).</p>
    <div class="card bk-opt"><h3>⚡ גיבוי מהיר</h3>
      <p class="small">קובץ קטן שנוצר בשניות. כולל את <b>כל הנתונים</b>: השירים, המילים והאקורדים, הג׳אמים, הפלייליסטים, הבחירות שלך ושמות הזמרים.<br><b>לא כולל</b> תמונות, סרטונים והקלטות.</p>
      <button class="btn block" data-bk="lite">⚡ שמור גיבוי מהיר</button></div>
    <div class="card bk-opt"><h3>🗂️ גיבוי ידני מלא</h3>
      <p class="small">קובץ אחד שכולל <b>הכול</b>: כל מה שבגיבוי המהיר, ובנוסף כל התמונות, הסרטונים וההקלטות. גדול יותר ולוקח קצת יותר זמן.<br>רק הגיבוי המלא מסיר את ההתראה "יש שינויים שטרם גובו".</p>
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
          if (r.done) { close(); toast(full ? 'הגיבוי המלא נשמר ✅' : 'הגיבוי המהיר נשמר ✅'); if (full) onFull(); }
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

  // loved songs (picked for home, or 5 stars) that have words but no chords yet
  const loved = st.rows.map((r) => r.song).filter((s) => !s.removed && (picks.includes(s.id) || s.rating === 5));
  const noChords = loved.filter((s) => String(s.sheet || '').trim() && !hasChordsIn(playText(s)));
  let sug = [], sugDone = false, sugKnown = false, S = null;
  const state = { backup: !needsBackup(), chords: !noChords.length };
  const subs = {
    backup: () => (state.backup ? 'הכול מגובה ✓' : 'יש שינויים שטרם גובו. שומרים עותק בקבצים'),
    sug: () => (!sugKnown ? 'מחפשים שירים לפי הטעם שלכם…' : sug.length ? `${sug.length} שירים להיום, לפי הטעם שלכם` : sugDone ? 'סיימתם לעבור על השירים להיום 🎉 הקישו לעוד הצעות' : 'אין המלצות כרגע, ננסה שוב מחר'),
    chords: () => (state.chords ? 'לכל השירים האהובים יש אקורדים ✓' : `${noChords.length} ${noChords.length === 1 ? 'שיר אהוב בלי' : 'שירים אהובים בלי'} אקורדים`),
  };
  const draw = () => {
    state.sug = sugKnown && !sug.length;
    box.innerHTML = ['backup', 'sug', 'chords'].map((k) => row(k, state[k], subs[k]())).join('');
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
    if (k === 'backup') backupSheet(() => { state.backup = true; if (alive()) draw(); });
    else if (k === 'sug') {
      if (!sugKnown) return;
      if (!sug.length && sugDone) { // all of today's batch is done: "עוד הצעות" brings 15 more
        toast('מחפשים עוד שירים בשבילכם…'); sug = await S.moreSuggestions().catch(() => []);
        if (!sug.length) { toast('אין עוד הצעות כרגע. ננסה שוב מאוחר יותר'); return; }
      }
      if (!sug.length) { toast('אין המלצות כרגע. ננסה שוב מחר'); return; }
      const { openSuggestionGallery } = await import('./views/sugsheet.js');
      await openSuggestionGallery(sug, { isNew: (id) => !st.per.get(id) || st.per.get(id).song.removed, onDone: (n) => { if (n) toast(n === 1 ? 'שיר אחד נוסף ✓' : `${n} שירים נוספו ✓`); refresh(); } });
    } else if (k === 'chords') {
      if (state.chords) { toast('לכל השירים האהובים יש כבר אקורדים ✓'); return; }
      const { quickFill } = await import('./views/quickfill.js');
      quickFill(noChords, (n) => { if (n) refresh(); });
    }
  };
}
