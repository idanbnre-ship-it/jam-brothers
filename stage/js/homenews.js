// 🔔 Home: "חדשות ועדכונים" – one list of action rows under the main card. An orange dot marks what is new.
//   מילים שנוספו → the lyrics banner's sheet · המלצות להוספה → the suggestions gallery ·
//   אקורדים לשירים אהובים → quick fill over loved songs that have words but no chords · עדכון → the "מה חדש" page
import { esc, refresh, toast } from './ui.js';
import { ic } from './icons.js';
import { K, BUILD } from './config.js';
import { hasChordsIn, playText } from './sheet.js';

const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* this time only */ } },
};
const SUG_SEEN = K('homeSugSeen'), NEWS_SEEN = K('homeNewsSeen');
const sigOf = (list) => list.slice(0, 5).map((x) => x.id || x.title).join('|');

const row = (key, icon, title, sub, dot) => `<button type="button" class="nw-row" data-nw="${key}"><span class="nw-ic">${ic(icon)}</span><span class="grow"><b>${esc(title)}</b><small>${esc(sub)}</small></span>${dot ? '<i class="nw-dot" aria-label="חדש"></i>' : ''}<span class="nw-go" aria-hidden="true">←</span></button>`;

export function newsHTML() {
  return `<section class="home-news" data-news><div class="tp-hd"><b>חדשות ועדכונים</b></div><div class="nw-list" data-nw-list></div></section>`;
}

/** fills the list: the update row at once, the others as their data arrives (only rows with something to do show) */
export async function mountNews(sec, st, picks) {
  if (!sec) return;
  const box = sec.querySelector('[data-nw-list]'), rows = {};
  const draw = () => { box.innerHTML = ['lyrics', 'sug', 'chords', 'upd'].map((k) => rows[k] || '').join(''); };
  const newsDot = ls.get(NEWS_SEEN) !== BUILD;
  rows.upd = row('upd', 'sparkles', 'עדכון האפליקציה', `מה חדש ב${BUILD}`, newsDot);
  draw();
  const alive = () => sec.isConnected;

  // loved songs (picked for home, or 5 stars) that have words but no chords yet
  const loved = st.rows.map((r) => r.song).filter((s) => !s.removed && (picks.includes(s.id) || s.rating === 5));
  const noChords = loved.filter((s) => String(s.sheet || '').trim() && !hasChordsIn(playText(s)));
  if (noChords.length) { rows.chords = row('chords', 'guitar', 'אקורדים לשירים אהובים', `${noChords.length} ${noChords.length === 1 ? 'שיר אהוב בלי' : 'שירים אהובים בלי'} אקורדים`, false); draw(); }

  // the suggestions row is always there: "looking…" while they load, and a short note if there are none right now
  rows.sug = row('sug', 'music-note-03', 'המלצות להוספה', 'מחפשים שירים לפי הטעם שלכם…', false); draw();
  const A = await import('./autolyrics.js');
  const found = await A.recentFound().catch(() => []);
  const fresh = found.filter((r) => r.at > A.foundSeen());
  if (alive() && found.length) { rows.lyrics = row('lyrics', 'note-edit', 'מילים שנוספו', fresh.length ? `${fresh.length} ${fresh.length === 1 ? 'שיר קיבל' : 'שירים קיבלו'} מילים` : 'מילים שנמצאו לאחרונה', fresh.length > 0); draw(); }

  let sug = [];
  const S = await import('./suggest.js');
  sug = await S.suggestions().catch(() => []);
  if (alive()) { rows.sug = row('sug', 'music-note-03', 'המלצות להוספה', sug.length ? `${sug.length} שירים להיום, שאולי תאהבו לנגן` : S.dayInfo.finished ? 'סיימתם לעבור על השירים להיום 🎉 הקישו לעוד הצעות' : 'אין המלצות כרגע, ננסה שוב מחר', sug.length > 0 && ls.get(SUG_SEEN) !== sigOf(sug)); draw(); }

  sec.onclick = async (e) => {
    const r = e.target.closest('[data-nw]'); if (!r) return;
    const k = r.dataset.nw, dot = r.querySelector('.nw-dot');
    if (k === 'lyrics') { dot?.remove(); A.hideFound(); A.showFound(); }
    else if (k === 'sug') {
      if (!sug.length && S.dayInfo.finished) { // all of today's batch is done: "עוד הצעות" brings 15 more
        toast('מחפשים עוד שירים בשבילכם…'); sug = await S.moreSuggestions().catch(() => []);
        if (!sug.length) { toast('אין עוד הצעות כרגע. ננסה שוב מאוחר יותר'); return; }
      }
      if (!sug.length) { toast('אין המלצות כרגע. ננסה שוב מחר'); return; }
      ls.set(SUG_SEEN, sigOf(sug)); dot?.remove();
      const { openSuggestionGallery } = await import('./views/sugsheet.js');
      await openSuggestionGallery(sug, { isNew: (id) => !st.per.get(id) || st.per.get(id).song.removed, onDone: (n) => { if (n) toast(n === 1 ? 'שיר אחד נוסף ✓' : `${n} שירים נוספו ✓`); refresh(); } });
    } else if (k === 'chords') {
      const { quickFill } = await import('./views/quickfill.js');
      quickFill(noChords, (n) => { if (n) refresh(); });
    } else if (k === 'upd') {
      ls.set(NEWS_SEEN, BUILD); dot?.remove();
      const { openWelcome } = await import('./welcome.js');
      openWelcome('news');
    }
  };
}
