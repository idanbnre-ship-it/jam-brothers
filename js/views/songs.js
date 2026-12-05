// "השירים שלנו" – the whole repertoire in one place: filter, sort, playlists, random pick.
import * as db from '../db.js';
import { computeStats, weightedPick } from '../store.js';
import { addToCurrentJam } from '../jamdraft.js';
import { assignToJam } from './assign.js';
import { esc, songArt, songSearch, modal, toast } from '../ui.js';
import { K } from '../config.js';
import { openSong, playMode } from './song.js';

const FILTERS = [
  ['all', 'הכל'], ['fav', '❤️ מועדפים'], ['r5', '★★★★★'], ['r4', '★4+'], ['r3', '★3+'], ['rec', '🎙️ הוקלטו'],
  ['sheet', '📜 עם מילים'], ['he', '🇮🇱 עברית'], ['en', '🌍 לועזית'], ['new', '🌱 עוד לא ניגנו'],
];
const SORTS = [['plays', 'הכי מנוגנים'], ['rating', 'כוכבים'], ['recent', 'נוספו לאחרונה'], ['abc', 'א–ב']];
const LS_KEY = K('songsView');

export async function renderSongs(el) {
  let view = { filter: 'all', sort: 'plays', q: '' };
  try { view = { ...view, ...JSON.parse(localStorage.getItem(LS_KEY) || '{}'), q: '' }; } catch { /* */ }
  let st = await computeStats();
  const fresh = []; // songs added during this visit – shown first

  const visible = () => {
    const q = view.q.trim().toLowerCase();
    let rows = st.rows.filter((r) => {
      const s = r.song;
      if (q && !(s.title + ' ' + s.artist).toLowerCase().includes(q)) return false;
      switch (view.filter) {
        case 'fav': return s.favorite;
        case 'r5': return s.rating === 5;
        case 'r4': return (s.rating || 0) >= 4;
        case 'r3': return (s.rating || 0) >= 3;
        case 'rec': return r.recs > 0;
        case 'sheet': return !!s.sheet;
        case 'he': return s.lang === 'he';
        case 'en': return s.lang !== 'he';
        case 'new': return !r.plays;
        default: return true;
      }
    });
    if (!SORTS.some(([k]) => k === view.sort)) view.sort = 'plays';
    const by = {
      plays: (a, b) => b.plays - a.plays || (b.song.rating || 0) - (a.song.rating || 0),
      rating: (a, b) => (b.song.rating || 0) - (a.song.rating || 0) || b.plays - a.plays,
      recent: (a, b) => (b.song.addedAt || '').localeCompare(a.song.addedAt || ''),
      abc: (a, b) => a.song.title.localeCompare(b.song.title, 'he'),
    }[view.sort];
    rows.sort(by);
    const f = rows.filter((r) => fresh.includes(r.song.id)).sort((a, b) => fresh.indexOf(b.song.id) - fresh.indexOf(a.song.id));
    return [...f, ...rows.filter((r) => !fresh.includes(r.song.id))];
  };

  function drawList() {
    const rows = visible();
    el.querySelector('[data-count]').textContent = `${rows.length} שירים`;
    el.querySelector('[data-list]').innerHTML = rows.length ? rows.map((r) => {
      const s = r.song;
      const isNew = fresh.includes(s.id);
      const meta = [r.plays ? `${r.plays}×` : 'עוד לא ניגנו', s.rating ? `<span style="color:var(--accent)">${'★'.repeat(s.rating)}</span>` : '', s.sheet ? '📜' : '', r.recs ? `🎙️${r.recs > 1 ? r.recs : ''}` : ''].filter(Boolean).join(' · ');
      return `<div class="item ${isNew ? 'fresh' : ''}" data-song="${s.id}">${songArt(s)}<span class="grow"><span class="t">${isNew ? '<span class="badge gold">חדש</span> ' : ''}${s.favorite ? '❤️ ' : ''}${esc(s.title)}</span><span class="s">${esc(s.artist)} · ${meta}</span></span>
        ${s.sheet ? `<button class="x" data-play="${s.id}" aria-label="נגן">▶️</button>` : ''}<button class="x" data-assign="${s.id}" aria-label="שיוך לג׳אם">🎸</button></div>`;
    }).join('') : `<div class="empty"><span class="big">🎵</span>${st.songs.length ? 'אין שירים שמתאימים לסינון.' : 'עוד אין שירים ברפרטואר. הוסיפו שיר ראשון עם ➕'}</div>`;
    try { localStorage.setItem(LS_KEY, JSON.stringify({ filter: view.filter, sort: view.sort })); } catch { /* */ }
  }

  const pls = st.playlists.slice().sort((a, b) => (b.forNext - a.forNext) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  el.innerHTML = `
    <div class="card add-song"><h2>➕ הוספת שיר</h2><div data-addsong></div></div>
    <input class="input" type="search" data-q placeholder="🔎 חיפוש ברפרטואר שלנו…" style="margin-bottom:10px;width:100%">
    <div class="chip-scroll" data-filters>${FILTERS.map(([k, l]) => `<button class="fchip ${view.filter === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    <div class="row nowrap" style="margin:10px 0 12px">
      <select class="input grow" data-sort>${SORTS.map(([k, l]) => `<option value="${k}" ${view.sort === k ? 'selected' : ''}>מיון: ${l}</option>`).join('')}</select>
      <button class="btn" data-random>🎲 הגרל מהרשימה</button>
    </div>
    <div class="card" style="padding:12px">
      <h2 style="margin-bottom:8px">📜 פלייליסטים<span class="spacer"></span><a class="small" href="#/playlists">ניהול</a></h2>
      <div class="chip-scroll">
        ${pls.map((p) => `<a class="plchip ${p.forNext ? 'next' : ''}" href="#/playlist/${p.id}">${p.forNext ? '📌 ' : ''}${esc(p.name)} <small>${p.songIds.length}</small></a>`).join('')}
        <a class="plchip add" href="#/playlists">➕ חדש / ✨ למפגש הבא</a>
      </div>
    </div>
    <div class="muted small" data-count style="margin:0 4px 6px"></div>
    <div class="list" data-list></div>`;

  drawList();
  el.querySelector('[data-q]').oninput = (e) => { view.q = e.target.value; drawList(); };
  el.querySelector('[data-sort]').onchange = (e) => { view.sort = e.target.value; drawList(); };
  el.querySelector('[data-filters]').onclick = (e) => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    view.filter = b.dataset.f;
    el.querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x === b));
    drawList();
  };
  // Quick add: pick a song → it goes straight into the list (edit it later by tapping it).
  const addInput = songSearch(el.querySelector('[data-addsong]'), async (song) => {
    const existed = st.per.has(song.id);
    if (fresh.includes(song.id)) fresh.splice(fresh.indexOf(song.id), 1);
    fresh.push(song.id);
    if (view.filter !== 'all' || view.q) {
      view.filter = 'all'; view.q = ''; el.querySelector('[data-q]').value = '';
      el.querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x.dataset.f === 'all'));
    }
    st = await computeStats();
    drawList();
    const row = el.querySelector(`[data-list] [data-song="${song.id}"]`);
    if (row) { row.classList.remove('just-saved'); void row.offsetWidth; row.classList.add('just-saved'); }
    toast(existed ? `"${song.title}" כבר ברפרטואר` : `"${song.title}" נוסף ✓`);
    addInput.focus();
  }, 'שם שיר או אמן – עברית או לועזית…', { multi: true });
  el.querySelector('[data-random]').onclick = () => randomFrom(visible(), view);
  el.querySelector('[data-list]').onclick = async (e) => {
    const pl = e.target.closest('[data-play]');
    if (pl) { e.stopPropagation(); playMode(await db.get('songs', pl.dataset.play)); return; }
    const as = e.target.closest('[data-assign]');
    if (as) { e.stopPropagation(); assignToJam(await db.get('songs', as.dataset.assign)); return; }
    const it = e.target.closest('[data-song]');
    if (it) openSong(it.dataset.song);
  };
}

/** Random pick from the CURRENT filtered list. */
function randomFrom(rows) {
  if (!rows.length) { toast('אין שירים ברשימה הזו'); return; }
  const spin = () => {
    const r = weightedPick(rows);
    return `<div class="slot done" style="margin-bottom:12px"><div><div class="t">${esc(r.song.title)}</div><div class="s">${esc(r.song.artist)}</div>
      <div class="s small">${r.song.rating ? '★'.repeat(r.song.rating) + ' · ' : ''}${r.plays ? `ניגנו ${r.plays} פעמים` : 'עוד לא ניגנו 🌱'}</div></div></div>
      <div class="row" data-id="${r.song.id}">
        ${r.song.sheet ? '<button class="btn primary grow" data-go="play">▶️ נגן עכשיו</button>' : ''}
        <button class="btn grow" data-go="jam">🔴 לתור של הג׳אם</button>
        <button class="btn" data-go="again">🎲 שוב</button>
        <button class="btn ghost" data-go="info">ℹ️</button>
      </div>`;
  };
  modal(`<h2>🎲 מה ננגן?</h2><div data-r>${spin()}</div><p class="muted small" style="margin-bottom:0">מגריל מתוך ${rows.length} השירים שברשימה המסוננת, עם עדיפות לשירים עם יותר כוכבים, מועדפים, שירים עם מילים ושירים שמזמן לא ניגנתם.</p>`, (m, close) => {
    m.onclick = async (e) => {
      const b = e.target.closest('[data-go]'); if (!b) return;
      const id = b.closest('[data-id]').dataset.id;
      if (b.dataset.go === 'again') { m.querySelector('[data-r]').innerHTML = spin(); navigator.vibrate?.(40); return; }
      if (b.dataset.go === 'info') { close(); openSong(id); return; }
      if (b.dataset.go === 'play') { close(); playMode(await db.get('songs', id)); return; }
      if (b.dataset.go === 'jam') {
        const ok = await addToCurrentJam(id);
        close(); toast(ok ? 'נוסף לתור של הג׳אם 🔴' : 'השיר כבר בתור'); location.hash = '#/jam';
      }
    };
  });
}
