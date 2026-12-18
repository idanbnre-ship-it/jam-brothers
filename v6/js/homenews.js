// ✅ Home: "מה כדאי לעשות עכשיו" – one list of action rows under the main card, in a fixed order of importance:
//   1. גיבוי (tag "חשוב", red icon) → the app's own backup · 2. הוסיפו שירים חדשים → the suggestions gallery (batches of 15) ·
//   3. השלימו אקורדים → quick fill over loved songs that have words but no chords.
// An orange dot marks what is waiting. A row with nothing to do is not shown, and with no rows the whole section is hidden.
import { esc, refresh, toast } from './ui.js';
import { ic } from './icons.js';
import { needsBackup, backupNow } from './backup.js';
import { hasChordsIn, playText } from './sheet.js';

const row = (key, icon, title, sub, { warn = false, tag = '' } = {}) => `<button type="button" class="nw-row" data-nw="${key}"><span class="nw-ic${warn ? ' warn' : ''}">${ic(icon)}</span><span class="grow"><b>${esc(title)}${tag ? `<span class="nw-tag">${esc(tag)}</span>` : ''}</b><small>${esc(sub)}</small></span><i class="nw-dot" aria-label="מחכה"></i><span class="nw-go" aria-hidden="true">←</span></button>`;

export function newsHTML() {
  return `<section class="home-news" data-news hidden><div class="tp-hd"><b>מה כדאי לעשות עכשיו</b></div><div class="nw-list" data-nw-list></div></section>`;
}

/** fills the list: backup and chords at once, the suggestions when they arrive (their search can take a moment) */
export async function mountNews(sec, st, picks) {
  if (!sec) return;
  const box = sec.querySelector('[data-nw-list]'), rows = {};
  const draw = () => { box.innerHTML = ['backup', 'sug', 'chords'].map((k) => rows[k] || '').join(''); sec.hidden = !box.children.length; };
  const alive = () => sec.isConnected;

  if (needsBackup()) rows.backup = row('backup', 'cloud', 'גיבוי', 'יש שינויים שטרם גובו. שומרים עותק בקבצים', { warn: true, tag: 'חשוב' });

  // loved songs (picked for home, or 5 stars) that have words but no chords yet
  const loved = st.rows.map((r) => r.song).filter((s) => !s.removed && (picks.includes(s.id) || s.rating === 5));
  const noChords = loved.filter((s) => String(s.sheet || '').trim() && !hasChordsIn(playText(s)));
  if (noChords.length) rows.chords = row('chords', 'guitar', 'השלימו אקורדים', `${noChords.length} ${noChords.length === 1 ? 'שיר אהוב בלי' : 'שירים אהובים בלי'} אקורדים`);
  draw();

  let sug = [];
  const S = await import('./suggest.js');
  sug = await S.suggestions().catch(() => []);
  if (alive() && (sug.length || S.dayInfo.finished)) {
    rows.sug = row('sug', 'music-note-03', 'הוסיפו שירים חדשים', sug.length ? `${sug.length} שירים להיום, לפי הטעם שלכם` : 'סיימתם לעבור על השירים להיום 🎉 הקישו לעוד הצעות');
    draw();
  }

  sec.onclick = async (e) => {
    const r = e.target.closest('[data-nw]'); if (!r) return;
    const k = r.dataset.nw;
    if (k === 'backup') {
      if (r.dataset.busy) return; r.dataset.busy = '1';
      try { const res = await backupNow(true); if (res.done) { toast('הגיבוי נשמר ✅'); delete rows.backup; draw(); } }
      catch (err) { toast('שגיאה בגיבוי: ' + err.message); }
      delete r.dataset.busy;
    } else if (k === 'sug') {
      if (!sug.length) { // all of today's batch is done: "עוד הצעות" brings 15 more
        toast('מחפשים עוד שירים בשבילכם…'); sug = await S.moreSuggestions().catch(() => []);
        if (!sug.length) { toast('אין עוד הצעות כרגע. ננסה שוב מאוחר יותר'); return; }
      }
      const { openSuggestionGallery } = await import('./views/sugsheet.js');
      await openSuggestionGallery(sug, { isNew: (id) => !st.per.get(id) || st.per.get(id).song.removed, onDone: (n) => { if (n) toast(n === 1 ? 'שיר אחד נוסף ✓' : `${n} שירים נוספו ✓`); refresh(); } });
    } else if (k === 'chords') {
      const { quickFill } = await import('./views/quickfill.js');
      quickFill(noChords, (n) => { if (n) refresh(); });
    }
  };
}
