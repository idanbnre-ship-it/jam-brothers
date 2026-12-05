// "השירים שלנו" – the whole repertoire in one place: filter, sort, playlists, random pick.
import * as db from '../db.js';
import { computeStats, weightedPick } from '../store.js';
import { addToCurrentJam } from '../jamdraft.js';
import { assignToJam } from './assign.js';
import { esc, songArt, songSearch, modal, toast, stars, confetti } from '../ui.js';
import { renderPlaylists } from './playlists.js';
import { K } from '../config.js';
import { openSong, playMode } from './song.js';

const FILTERS = [
  ['all', 'הכל'], ['fav', '❤️ מועדפים'], ['r5', '★★★★★'], ['r4', '★4+'], ['r3', '★3+'], ['rec', '🎙️ הוקלטו'],
  ['sheet', '📜 עם מילים'], ['he', '🇮🇱 עברית'], ['en', '🌍 לועזית'], ['new', '🌱 עוד לא ניגנו'],
];
const SORTS = [['plays', 'הכי מנוגנים'], ['rating', 'כוכבים'], ['recent', 'נוספו לאחרונה'], ['abc', 'א–ב']];
const LS_KEY = K('songsView');

const TABS = (pl) => `<div class="seg"><a href="#/songs" class="${pl ? '' : 'on'}">🎵 השירים שלנו</a><a href="#/songs?tab=pl" class="${pl ? 'on' : ''}">📜 פלייליסטים</a></div>`;

export async function renderSongs(el, _p, query) {
  if (query?.get('tab') === 'pl') {
    el.innerHTML = TABS(true) + '<div data-pl></div>';
    await renderPlaylists(el.querySelector('[data-pl]'));
    return;
  }
  let view = { filter: 'all', sort: 'plays', q: '', open: false };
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
    const fl = view.filter !== 'all' ? FILTERS.find(([k]) => k === view.filter)?.[1] : '';
    const active = !!(fl || view.q.trim() || view.sort !== 'plays');
    el.querySelector('[data-summary]').textContent = `· ${rows.length} שירים${fl ? ' · ' + fl : ''}${view.q.trim() ? ' · "' + view.q.trim() + '"' : ''}`;
    el.querySelector('[data-tools]').classList.toggle('active', active);
    el.querySelector('[data-list]').innerHTML = rows.length ? rows.map((r) => {
      const s = r.song;
      const isNew = fresh.includes(s.id);
      const meta = [r.plays ? `${r.plays}×` : 'עוד לא ניגנו', s.sheet ? '📜' : '', r.recs ? `🎙️${r.recs > 1 ? r.recs : ''}` : ''].filter(Boolean).join(' · ');
      return `<div class="item song-row ${isNew ? 'fresh' : ''}" data-song="${s.id}">${songArt(s)}<span class="grow"><span class="t">${isNew ? '<span class="badge gold">חדש</span> ' : ''}${esc(s.title)}</span><span class="s">${esc(s.artist)} · ${meta}</span>${stars(s.rating || 0, `data-rate="${s.id}"`)}</span>
        <button class="fav ${s.favorite ? 'on' : ''}" data-fav="${s.id}" aria-label="מועדף">❤️</button>
        ${s.sheet ? `<button class="x" data-play="${s.id}" aria-label="נגן">▶️</button>` : ''}<button class="x" data-assign="${s.id}" aria-label="שיוך לג׳אם">🎸</button></div>`;
    }).join('') : `<div class="empty"><span class="big">🎵</span>${st.songs.length ? 'אין שירים שמתאימים לסינון.' : 'עוד אין שירים ברפרטואר. הוסיפו שיר ראשון עם ➕'}</div>`;
    try { localStorage.setItem(LS_KEY, JSON.stringify({ filter: view.filter, sort: view.sort, open: view.open })); } catch { /* */ }
  }

  el.innerHTML = TABS(false) + `
    <div class="card add-song"><h2>➕ הוספת שיר</h2><div data-addsong></div></div>
    <div class="row nowrap list-tools">
      <button class="btn grow tools-toggle" data-tools aria-expanded="${view.open}"><span>🔎 חיפוש וסינון <span class="muted small" data-summary></span></span><span class="caret">▾</span></button>
      <button class="btn" data-random aria-label="הגרלה מהרשימה">🎲</button>
    </div>
    <div class="card tools-box" data-toolsbox ${view.open ? '' : 'hidden'}>
      <input class="input" type="search" data-q placeholder="🔎 חיפוש ברפרטואר שלנו…" style="width:100%">
      <div class="chip-scroll" data-filters style="margin:10px 0">${FILTERS.map(([k, l]) => `<button class="fchip ${view.filter === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
      <select class="input" data-sort style="width:100%">${SORTS.map(([k, l]) => `<option value="${k}" ${view.sort === k ? 'selected' : ''}>מיון: ${l}</option>`).join('')}</select>
    </div>
    <div class="list" data-list></div>`;
  el.querySelector('[data-tools]').onclick = () => {
    view.open = !view.open;
    el.querySelector('[data-toolsbox]').hidden = !view.open;
    el.querySelector('[data-tools]').setAttribute('aria-expanded', view.open);
    if (view.open) el.querySelector('[data-q]').focus({ preventScroll: true });
    drawList();
  };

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
    const star = e.target.closest('[data-star]');
    if (star && star.closest('[data-rate]')) {
      e.stopPropagation();
      const id = star.closest('[data-rate]').dataset.rate, v = +star.dataset.star;
      const s = await db.get('songs', id);
      s.rating = s.rating === v ? 0 : v;
      await db.put('songs', s);
      st.per.get(id).song.rating = s.rating;
      star.closest('[data-rate]').querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.star <= s.rating));
      navigator.vibrate?.(15);
      return;
    }
    const fav = e.target.closest('[data-fav]');
    if (fav) {
      e.stopPropagation();
      const s = await db.get('songs', fav.dataset.fav);
      s.favorite = !s.favorite;
      await db.put('songs', s);
      st.per.get(s.id).song.favorite = s.favorite;
      fav.classList.toggle('on', s.favorite);
      toast(s.favorite ? 'נוסף למועדפים ❤️' : 'הוסר מהמועדפים');
      return;
    }
    const pl = e.target.closest('[data-play]');
    if (pl) { e.stopPropagation(); playMode(await db.get('songs', pl.dataset.play)); return; }
    const as = e.target.closest('[data-assign]');
    if (as) { e.stopPropagation(); assignToJam(await db.get('songs', as.dataset.assign)); return; }
    const it = e.target.closest('[data-song]');
    if (it) openSong(it.dataset.song);
  };
}

/** Random pick from the CURRENT filtered list – slot-machine spin through song names, then gentle confetti. */
function randomFrom(rows) {
  if (!rows.length) { toast('אין שירים ברשימה הזו'); return; }
  modal(`<h2>🎲 מה ננגן?</h2>
    <div class="slot" data-slot style="margin-bottom:12px"><div><div class="t">🎲</div><div class="s">מגרילים…</div></div></div>
    <div class="row" data-after hidden></div>
    <p class="muted small" style="margin-bottom:0">מגריל מתוך ${rows.length} השירים שברשימה המסוננת, עם עדיפות לשירים עם יותר כוכבים, מועדפים, שירים עם מילים ושירים שמזמן לא ניגנתם.</p>`, (m, close) => {
    let pick = null, timer = 0;
    const slot = m.querySelector('[data-slot]'), after = m.querySelector('[data-after]');
    const spin = () => {
      clearTimeout(timer);
      pick = weightedPick(rows);
      after.hidden = true;
      slot.classList.remove('done'); slot.classList.add('spin');
      const frames = 20;
      let n = 0;
      const tick = () => {
        if (!m.isConnected) return;
        const s = n < frames ? rows[Math.floor(Math.random() * rows.length)].song : pick.song;
        slot.innerHTML = `<div><div class="t">${esc(s.title)}</div><div class="s">${esc(s.artist)}</div></div>`;
        if (n++ < frames) { timer = setTimeout(tick, 45 + n * n * 0.7); return; }
        slot.classList.remove('spin'); slot.classList.add('done');
        const r = pick;
        slot.firstElementChild.insertAdjacentHTML('beforeend', `<div class="s small">${r.song.rating ? '★'.repeat(r.song.rating) + ' · ' : ''}${r.plays ? `ניגנו ${r.plays} פעמים` : 'עוד לא ניגנו 🌱'}</div>`);
        after.innerHTML = `${r.song.sheet ? '<button class="btn primary grow" data-go="play">▶️ נגן עכשיו</button>' : ''}
          <button class="btn grow" data-go="jam">🔴 לתור של הג׳אם</button>
          <button class="btn" data-go="again">🎲 שוב</button>
          <button class="btn ghost" data-go="info">ℹ️</button>`;
        after.hidden = false;
        navigator.vibrate?.(60);
        confetti(slot);
      };
      tick();
    };
    spin();
    m.onclick = async (e) => {
      const b = e.target.closest('[data-go]'); if (!b || !pick) return;
      const id = pick.song.id;
      if (b.dataset.go === 'again') { spin(); return; }
      if (b.dataset.go === 'info') { close(); openSong(id); return; }
      if (b.dataset.go === 'play') { close(); playMode(await db.get('songs', id)); return; }
      if (b.dataset.go === 'jam') {
        const ok = await addToCurrentJam(id);
        close(); toast(ok ? 'נוסף לתור של הג׳אם 🔴' : 'השיר כבר בתור'); location.hash = '#/jam';
      }
    };
  });
}
