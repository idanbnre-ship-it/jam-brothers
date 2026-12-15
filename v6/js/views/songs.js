// "השירים שלנו" – the whole repertoire in one place: filter, sort, playlists.
import * as db from '../db.js';
import { computeStats, allSongs as allSongsList, lyricHit } from '../store.js';
import { assignToJam } from './assign.js';
import { loadDraft } from '../jamdraft.js';
import { esc, songArt, songSearch, toast, stars, setTopSlot, refresh, fillToBottom } from '../ui.js';
import { renderPlaylists } from './playlists.js';
import { K } from '../config.js';
import { openSong, playMode, deleteSong } from './song.js';
import { swipeHint } from '../motion.js';
import { setupSwipe, collapseRow } from '../swipe.js';
import { artistPic } from '../artists.js';
import { ic } from '../icons.js';
import { nameStartsLike } from '../translit.js';

const FILTERS = [
  ['all', 'הכל'], ['fav', '❤️ מועדפים'], ['r5', '★★★★★'], ['r4', '★4+'], ['r3', '★3+'], ['rec', '🎙️ הוקלטו'],
  ['sheet', '📜 עם מילים'], ['he', '🇮🇱 עברית'], ['en', '🌍 לועזית'], ['new', '🌱 עוד לא ניגנו'],
];
const SORTS = [['plays', 'הכי מנוגנים'], ['rating', 'כוכבים'], ['recent', 'נוספו לאחרונה'], ['abc', 'א–ב']];
const LS_KEY = K('songsView');

const TABS = (pl, anchor = false) => `<div class="seg"${anchor ? ' data-top-anchor' : ''}><a href="#/songs" class="${pl ? '' : 'on'}">🎵 השירים שלנו</a><a href="#/songs?tab=pl" class="${pl ? 'on' : ''}">📜 פלייליסטים</a></div>`;

let sugNow = []; // the latest suggestions, also offered at the top of the ＋ search
export async function renderSongs(el, _p, query) {
  if (query?.get('tab') === 'pl') {
    setTopSlot(TABS(true)); el.innerHTML = TABS(true, true) + '<div data-pl></div>';
    await renderPlaylists(el.querySelector('[data-pl]'));
    return;
  }
  let view = { filter: 'all', sort: 'plays', q: '', open: false, group: false };
  const closedArtists = new Set(); // collapsed artist groups (this visit only)
  let allArtists = [];
  try { view = { ...view, ...JSON.parse(localStorage.getItem(LS_KEY) || '{}'), q: '' }; } catch { /* */ }
  // a link like #/songs?sort=plays shows ALL songs in that order (e.g. "לכל השירים" on the home page)
  if (query?.get('sort')) { view.sort = query.get('sort'); view.filter = 'all'; }
  // #/songs?filter=r5 shows only the 5-star songs (e.g. "לכולם" on the home page's 5 stars strip)
  if (query?.get('filter') && FILTERS.some(([k]) => k === query.get('filter'))) { view.filter = query.get('filter'); view.sort = 'plays'; }
  let st = await computeStats();
  // the jam that's on: songs already in its queue light their 🎸, the one playing shows the equalizer
  const jd = await loadDraft();
  const jam = { q: new Set(jd.ses.queue.map((x) => x.songId)), now: jd.ses.now?.songId || '' };
  const fresh = []; // songs added during this visit – shown first

  const jamBtn = (id) => jam.now === id
    ? `<button class="x x-jam now" data-assign="${id}" aria-label="מנגנים עכשיו"><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span></button>`
    : jam.q.has(id)
      ? `<button class="x x-jam on" data-assign="${id}" aria-pressed="true" aria-label="בתור של הג׳אם · הקשה מוציאה">🎸<i class="x-ck" aria-hidden="true">${ic('tick-02')}</i></button>`
      : `<button class="x x-jam" data-assign="${id}" aria-pressed="false" aria-label="לתור של הג׳אם">🎸</button>`;
  const visible = () => {
    const q = view.q.trim().toLowerCase();
    let rows = st.rows.filter((r) => {
      const s = r.song;
      r.hit = '';
      // by name or artist, or by words from the lyrics (shown under the title)
      if (q && !(s.title + ' ' + s.artist + ' ' + (s.artistAlt || '') + ' ' + (s.titleAlt || '')).toLowerCase().includes(q) && !nameStartsLike(q, s.artist) && !nameStartsLike(q, s.artistAlt) && !(r.hit = lyricHit(s, q))) return false;
      switch (view.filter) {
        case 'fav': return s.favorite;
        case 'r5': return s.rating === 5;
        case 'r4': return (s.rating || 0) >= 4;
        case 'r3': return (s.rating || 0) >= 3;
        case 'rec': return r.recs > 0;
        case 'sheet': return !!(s.sheet || s.chords);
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
    rows.sort((a, b) => !!a.hit - !!b.hit || by(a, b)); // name matches first, then lyrics matches
    const f = rows.filter((r) => fresh.includes(r.song.id)).sort((a, b) => fresh.indexOf(b.song.id) - fresh.indexOf(a.song.id));
    return [...f, ...rows.filter((r) => !fresh.includes(r.song.id))];
  };

  async function loadArtistPics() {
    for (const av of el.querySelectorAll('[data-av]')) {
      const name = av.dataset.av; if (name === 'בלי אמן') continue;
      artistPic(name).then((url) => {
        if (!url || !av.isConnected) return;
        const img = new Image(); img.alt = ''; img.onload = () => { if (av.isConnected) av.replaceChildren(img); }; img.src = url;
      });
    }
  }

  // rows that stay slide to their new place, new ones fade in (search / filter / sort), instead of the list jumping
  // 🎯 a slim row above the first song: "N שירים שאולי תאהבו לנגן"; ✕ hides it until the suggestions change (rebuilt daily)
  const sugSig = () => sugNow.length + ':' + sugNow.slice(0, 5).map((x) => x.id).join('|');
  function drawSugRow() {
    const h = el.querySelector('[data-sugrow]'); if (!h) return;
    let off = ''; try { off = localStorage.getItem(K('sugRowOff')) || ''; } catch (e) { /* shown */ }
    const show = sugNow.length && view.filter === 'all' && !view.q.trim() && off !== sugSig();
    h.innerHTML = show ? `<div class="sug-row"><button type="button" class="sug-row-go" data-sugopen><span class="sug-stk" aria-hidden="true">${sugNow.slice(0, 3).map((x) => songArt(x, 'sug-art')).join('')}</span><span class="grow">${sugNow.length} שירים שאולי תאהבו</span><b>גלה ←</b></button><button type="button" class="x" data-sugoff aria-label="הסתר עד שיהיו הצעות חדשות">✕</button></div>` : '';
    if (!show) return;
    h.querySelector('[data-sugopen]').onclick = () => openSuggestions(sugNow);
    h.querySelector('[data-sugoff]').onclick = () => { try { localStorage.setItem(K('sugRowOff'), sugSig()); } catch (e) { /* this time only */ } h.innerHTML = ''; };
  }
  function drawList() {
    drawSugRow();
    const box = el.querySelector('[data-list]');
    if (!box.childElementCount || matchMedia('(prefers-reduced-motion: reduce)').matches) { paintList(); return; }
    const vh = innerHeight, before = new Map();
    box.querySelectorAll('[data-swipe]').forEach((r) => { const b = r.getBoundingClientRect(); if (b.bottom > -80 && b.top < vh + 80) before.set(r.dataset.swipe, b.top); });
    paintList();
    let n = 0;
    box.querySelectorAll('[data-swipe]').forEach((r) => {
      const b = r.getBoundingClientRect(); if (b.bottom < -80 || b.top > vh + 80) return;
      const was = before.get(r.dataset.swipe);
      if (was != null) { if (Math.abs(was - b.top) > 1) r.animate([{ transform: `translateY(${was - b.top}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' }); }
      else r.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: Math.min(n++, 8) * 25, easing: 'ease-out', fill: 'backwards' });
    });
  }
  function paintList() {
    const rows = visible();
    const fl = view.filter !== 'all' ? FILTERS.find(([k]) => k === view.filter)?.[1] : '';
    const active = !!(fl || view.sort !== 'plays' || view.group);
    el.querySelector('[data-summary]').textContent = `${rows.length === st.songs.length ? rows.length : `${rows.length} מתוך ${st.songs.length}`} שירים${view.group ? ' · לפי אמן' : ''}${fl ? ' · ' + fl : ''}`;
    el.querySelector('[data-tools]').classList.toggle('active', active);
    const rowHtml = (r) => {
      const s = r.song;
      const isNew = fresh.includes(s.id);
      // the row stays light: no play count, no heart (favorite is in the right swipe), delete in the left swipe
      // each piece in its own <bdi>, so an English artist name can't drag the Hebrew/number parts out of order
      // stage side version: one quiet meta line – artist · ★N · played N (the tappable stars live in the song's card)
      const meta = [view.group ? '' : `<bdi>${esc(s.artist || '')}</bdi>`, s.rating ? `<b class="st-r">★${s.rating}</b>` : '', r.plays ? `<bdi>ניגנו ${r.plays === 1 ? 'פעם אחת' : r.plays}</bdi>` : '']
        .filter((x) => x && x !== '<bdi></bdi>').join(' · ');
      return `<div class="swipe" data-swipe="${s.id}">
        <div class="sw-act sw-start"><button class="sw-btn sw-fav ${s.favorite ? 'on' : ''}" data-fav="${s.id}">${s.favorite ? '💔' : '❤️'}<small>${s.favorite ? 'הסר' : 'מועדף'}</small></button></div>
        <div class="sw-act sw-end"><button class="sw-btn sw-del" data-swdel="${s.id}">🗑️<small>מחק</small></button></div>
        <div class="item song-row sw-row ${isNew ? 'fresh' : ''}" data-song="${s.id}">${songArt(s)}<span class="grow"><span class="t${isNew ? ' t-new' : ''}">${isNew ? '<span class="badge gold">חדש</span>' : ''}<bdi class="tt">${esc(s.title)}</bdi></span><span class="s">${meta}</span>${r.hit ? `<span class="s lyr-hit" dir="auto">🎤 ${esc(r.hit)}</span>` : ''}${stars(s.rating || 0, `data-rate="${s.id}"`)}</span>
        ${s.sheet || s.chords ? `<button class="x x-play" data-play="${s.id}" aria-label="נגן">${ic('play-circle-02')}</button>` : `<span class="x x-play x-ph" aria-hidden="true">${ic('play-circle-02')}</span>`}${jamBtn(s.id)}</div></div>`;
    };
    const NO_ARTIST = 'בלי אמן';
    // small round photo: Wikipedia (loaded after render) → else one of the artist's album covers → else the initial
    const avatar = (a, list) => {
      const cover = list.find((r) => r.song.artwork)?.song.artwork;
      const initial = esc([...a][0] || '?');
      const hue = [...a].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;
      return `<span class="artist-av" data-av="${esc(a)}" style="--h:${hue}">${cover ? `<img src="${esc(cover)}" alt="" loading="lazy">` : `<b>${initial}</b>`}</span>`;
    };
    const grouped = () => {
      const g = new Map();
      for (const r of rows) { const a = (r.song.artist || '').trim() || NO_ARTIST; if (!g.has(a)) g.set(a, []); g.get(a).push(r); }
      const groups = [...g.entries()].sort(([a], [b]) => (a === NO_ARTIST) - (b === NO_ARTIST) || a.localeCompare(b, 'he'));
      allArtists = groups.map(([a]) => a);
      const allClosed = allArtists.every((a) => closedArtists.has(a));
      return `<div class="group-bar"><span class="muted small">${groups.length} אמנים</span><button class="btn small" data-allgroups="${allClosed ? 'open' : 'close'}">${allClosed ? '⊞ פתח הכל' : '⊟ סגור הכל'}</button></div>` + groups
        .map(([a, list]) => { const closed = closedArtists.has(a); return `<div class="artist-group ${closed ? 'closed' : ''}">
          <button class="artist-head" data-artist="${esc(a)}" aria-expanded="${!closed}">${avatar(a, list)}<span class="grow">${esc(a)}</span><span class="badge">${list.length}</span><span class="caret">▾</span></button>
          ${closed ? '' : `<div class="list artist-songs">${list.map(rowHtml).join('')}</div>`}</div>`; }).join('');
    };
    el.querySelector('[data-list]').innerHTML = rows.length ? (view.group ? grouped() : rows.map(rowHtml).join('')) : st.songs.length ? `<div class="empty"><span class="big">🎵</span>אין שירים שמתאימים לסינון.${view.q.trim() ? `<button class="btn primary empty-add" data-addq type="button">${ic('add-01')}<span>חפש את "${esc(view.q.trim())}"</span></button>` : ''}${view.filter !== 'all' ? '<p class="empty-unf">נקה עבורי פילטרים פעילים ו<button type="button" class="linkish" data-unfilter>נסה שוב</button></p>' : ''}</div>` : '';
    try { localStorage.setItem(LS_KEY, JSON.stringify({ filter: view.filter, sort: view.sort, open: view.open, group: view.group })); } catch { /* */ }
    if (view.group) loadArtistPics();
  }

  setTopSlot(TABS(false));
  // nothing in the library yet: no purple card and no tools, just an invitation and a yellow button
  // that turns into the search field (and the search opens full screen, keyboard up)
  const empty = !st.songs.length;
  // the banner asks only about songs the search already tried and missed (the rest are still being looked up quietly)
  const { askUser } = await import('../autolyrics.js');
  const noLyr = st.rows.filter((r) => askUser(r.song)).length;
  // the banners sit at the top, above the search bar, and scroll away with the page (not part of the sticky bar)
  el.innerHTML = TABS(false, true) + `<div class="song-bans">
    <button class="qf-ban lf-ban ar-ban" data-art type="button" hidden><span class="lj-ic" aria-hidden="true"></span><span class="grow" data-artn></span><b>פרטים ←</b></button>
    <button class="qf-ban" data-qf type="button" hidden><span aria-hidden="true">📜</span><span class="grow">ל-${noLyr} ${noLyr === 1 ? 'שיר' : 'שירים'} עדיין אין מילים</span><b>השלמה מהירה ←</b></button>
    <button class="qf-ban lf-ban lj-ban" data-lj type="button" hidden><span class="lj-ic" aria-hidden="true">${ic('idea-01')}</span><span class="grow" data-ljn></span><b>פרטים ←</b></button>
    <button class="qf-ban lf-ban sug-ban" data-sug type="button" hidden><span class="sug-stk" data-sugart aria-hidden="true"></span><span class="grow" data-sugn></span><b>גלה ←</b></button>
    <div class="qf-ban lf-ban" data-lf role="button" tabindex="0" hidden><span aria-hidden="true">${ic('idea-01')}</span><span class="grow" data-lfn></span><b>הצג ←</b><button type="button" class="x lf-x" data-lfoff aria-label="הסתר עד שיתווספו מילים לשירים חדשים">✕</button></div>
    </div>` + (empty ? `
    <div class="first-song" data-first>
      <span class="fs-note" aria-hidden="true">🎵</span>
      <p class="fs-text">בוא נוסיף יחד את השיר הראשון🙂</p>
      <button class="fs-cta" data-firstbtn type="button"><span aria-hidden="true">＋</span> הוסף שיר</button>
      <div class="fs-search" data-firstsearch></div>
    </div>` : '') + `
    <div class="song-bar" data-sticky ${empty ? 'hidden' : ''}>
      <label class="sb-field">${ic('search-01')}<input type="search" data-q autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="שם, אמן או מילים מהשיר" aria-label="חיפוש בשירים שלנו לפי שם, אמן או מילים"><button type="button" class="search-clear sb-clear" data-qclear aria-label="ניקוי" hidden>✕</button></label>
      <button class="sb-btn" data-tools type="button" aria-label="סינון ומיון" aria-expanded="false"><svg class="hi" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><i class="sb-dot"></i></button>
      <button class="sb-btn sb-add" data-add type="button" aria-label="הוסף שיר">${ic('add-01')}</button>
      <div class="sb-menu" data-toolsbox hidden>
        <div class="sb-label">הצג</div>
        <div class="chip-scroll wrap" data-filters>${FILTERS.map(([k, l]) => `<button class="fchip ${view.filter === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
        <div class="sb-label">מיון</div>
        <select class="input" data-sort style="width:100%">${SORTS.map(([k, l]) => `<option value="${k}" ${view.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <div class="seg group-seg" data-group style="margin-top:10px"><button class="${view.group ? '' : 'on'}" data-g="0">📃 רשימה</button><button class="${view.group ? 'on' : ''}" data-g="1">🎤 לפי אמן</button></div>
      </div>
      <div class="sb-search" data-addsong></div>
    </div>
    <div class="sb-count muted small" data-summary ${empty ? 'hidden' : ''}></div>
    <div class="sug-row-h" data-sugrow></div>
    <div class="list" data-list></div>`;
  // songs just added: "looking for lyrics" in place of the quick-fill banner, live, with details per song
  const LJ = import('../autolyrics.js');
  // the quick-fill banner's count, fresh (songs were added since the page was drawn)
  // ONE lyrics banner at a time:
  //  1. a search for just-added songs is running → its progress ("מחפש מילים (2/3)…" · פרטים)
  //  2. else songs got words lately → "ל-18 שירים נוספו מילים לאחרונה · 3 עכשיו" (opens the sheet with both tabs)
  //  3. else songs the search missed → "ל-N שירים עדיין אין מילים" · השלמה מהירה
  // and the song suggestions ("12 שירים שאולי תאהבו לנגן") take turns with 2 and 3: one visit each (suggest.js)
  LJ.then(({ lyricsJob, onLyricsJob, jobLine, showJob, recentFound, showFound, foundSeen, hideFound }) => {
    const lj = el.querySelector('[data-lj]'), lf = el.querySelector('[data-lf]'), qf = el.querySelector('[data-qf]'), sb = el.querySelector('[data-sug]');
    if (!lj || !lf || !qf || !sb) return;
    lj.onclick = showJob;
    // ✕ hides the banner until lyrics are found for songs added after it; the sheet keeps the earlier ones in a tab
    lf.onclick = (e) => { if (e.target.closest('[data-lfoff]')) { e.stopPropagation(); hideFound(); sync(); return; } showFound(); };
    lf.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showFound(); } };
    let sug = [];
    sb.onclick = () => openSuggestions(sug);
    import('../suggest.js').then(async (m) => { sug = sugNow = await m.suggestions().catch(() => []); if (el.isConnected) { drawSugRow(); sync(); } });
    let n = 0;
    const sync = async () => {
      if (!el.isConnected) return off();
      const j = lyricsJob(), my = ++n;
      if (j?.running) {
        lj.hidden = false; lf.hidden = qf.hidden = sb.hidden = true;
        lj.querySelector('.lj-ic').outerHTML = '<span class="lj-ic lj-spin" aria-hidden="true"></span>';
        lj.querySelector('[data-ljn]').textContent = jobLine(j);
        return;
      }
      lj.hidden = true;
      const { allSongs } = await import('../store.js');
      const [found, songs] = await Promise.all([recentFound(), allSongs()]);
      if (my !== n || !el.isConnected) return;
      const seen = foundSeen(), c = found.filter((x) => x.at > seen).length, miss = songs.filter(askUser).length;
      // the songs the last search just found, while it's fresh
      const now = j && Date.now() - j.at < 10 * 60e3 ? j.items.filter((x) => x.st === 'found').length : 0;
      // the top banner keeps to lyrics: the suggestions have the slim row above the list and the ＋ search
      const showSug = false;
      lf.hidden = showSug || !c; qf.hidden = showSug || !!c || !miss; sb.hidden = !showSug;
      if (showSug) {
        sb.querySelector('[data-sugn]').textContent = `${sug.length} שירים שאולי תאהבו לנגן`;
        sb.querySelector('[data-sugart]').innerHTML = sug.slice(0, 3).map((x) => songArt(x, 'sug-art')).join('');
      }
      if (c) lf.querySelector('[data-lfn]').textContent = (c === 1 ? 'לשיר אחד נוספו מילים לאחרונה' : `ל-${c} שירים נוספו מילים לאחרונה`) + (now ? ` · ${now} עכשיו` : '');
      if (miss) qf.querySelector('.grow').textContent = `ל-${miss} ${miss === 1 ? 'שיר' : 'שירים'} עדיין אין מילים`;
    };
    const off = onLyricsJob(sync);
    const onChecked = () => { if (!el.isConnected) { window.removeEventListener('lyrics:checked', onChecked); return; } sync(); };
    window.addEventListener('lyrics:checked', onChecked);
    sync();
  });
  // the run that gives Hebrew songs their artist's Hebrew name: progress while it runs, then the result (for 10 minutes)
  LJ.then(({ artistJob, onArtistJob, artistLine, showArtists, artistsLeft, namesLeft }) => {
    const b = el.querySelector('[data-art]'); if (!b) return;
    b.onclick = showArtists;
    // always there while Hebrew songs still have a Latin-letter artist; progress while the names are looked up
    let n = 0;
    const sync = async () => {
      if (!el.isConnected) return off();
      const j = artistJob(), my = ++n;
      const { allSongs } = await import('../store.js');
      const all = await allSongs(), left = artistsLeft(all).reduce((t, x) => t + x.n, 0) + namesLeft(all).length;
      if (my !== n || !el.isConnected) return;
      const recent = j && !j.running && Date.now() - j.at < 10 * 60e3;
      b.hidden = !j?.running && !left && !recent;
      if (b.hidden) return;
      b.querySelector('.lj-ic').innerHTML = j?.running ? '<span class="lj-spin"></span>' : left ? ic('alert-02') : ic('checkmark-circle-02');
      b.querySelector('[data-artn]').textContent = j?.running ? artistLine(j) : left ? `${left === 1 ? 'שיר אחד' : `${left} שירים`} בעברית עם שם באנגלית` : artistLine(j);
      b.querySelector('b').textContent = left && !j?.running ? 'תיקון ←' : 'פרטים ←';
    };
    const off = onArtistJob(sync); sync();
  });
  // filter & sort: a small menu hanging from the bar; tapping outside closes it
  const toolsBtn = el.querySelector('[data-tools]'), toolsBox = el.querySelector('[data-toolsbox]');
  const setTools = (open) => { toolsBox.hidden = !open; toolsBtn.setAttribute('aria-expanded', open); };
  toolsBtn.onclick = (e) => { e.stopPropagation(); setTools(toolsBox.hidden); };
  const outside = (e) => { if (!el.isConnected) { document.removeEventListener('pointerdown', outside); return; } if (!toolsBox.hidden && !e.target.closest('[data-toolsbox], [data-tools]')) setTools(false); };
  document.addEventListener('pointerdown', outside);
  // the yellow + opens the full-screen add search (its own field stays out of sight in the bar)
  // with words in the songs search, ＋ searches them right away (as if typed in the add search)
  el.querySelector('[data-add]').onclick = () => { setTools(false); addSearch(view.q.trim()); };

  el.querySelector('[data-qf]')?.addEventListener('click', async () => {
    const { quickFill } = await import('./quickfill.js');
    const { allSongs } = await import('../store.js');
    // every song the search couldn't find, most played first (fresh: some may have been found since the page was drawn)
    const plays = new Map(st.rows.map((r) => [r.song.id, r.plays || 0]));
    quickFill((await allSongs()).filter(askUser).sort((a, b) => (plays.get(b.id) || 0) - (plays.get(a.id) || 0)), (n) => { if (n) refresh(); });
  });
  drawList();
  const qIn = el.querySelector('[data-q]'), qClear = el.querySelector('[data-qclear]');
  qIn.oninput = () => { view.q = qIn.value; qClear.hidden = !qIn.value; drawList(); };
  // ✕ empties the field; pointerdown + preventDefault keeps the keyboard up (as in the add search)
  qClear.addEventListener('pointerdown', (e) => e.preventDefault());
  qClear.onclick = (e) => { e.preventDefault(); qIn.value = ''; qIn.dispatchEvent(new Event('input')); qIn.focus({ preventScroll: true }); };
  // nothing in our songs matches: search the same words in the add search (full screen, keyboard up)
  el.querySelector('[data-list]').addEventListener('click', (e) => {
    if (e.target.closest('[data-addq]')) addSearch(view.q.trim());
    // "נקה עבורי פילטרים פעילים ונסה שוב": back to all songs, same search
    if (e.target.closest('[data-unfilter]')) {
      view.filter = 'all';
      el.querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x.dataset.f === 'all'));
      drawList();
    }
  });
  el.querySelector('[data-sort]').onchange = (e) => { view.sort = e.target.value; drawList(); };
  el.querySelector('[data-group]').onclick = (e) => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    view.group = b.dataset.g === '1';
    el.querySelectorAll('[data-group] [data-g]').forEach((x) => x.classList.toggle('on', x === b));
    drawList();
  };
  el.querySelector('[data-filters]').onclick = (e) => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    view.filter = b.dataset.f;
    el.querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x === b));
    drawList();
  };
  // open the add search (full screen, keyboard up), already searching q when given
  function addSearch(q) {
    if (q) addInput.value = q;
    addInput.focus({ preventScroll: true });
    if (q) addInput.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // songs added in this search; when it closes they get their lyrics looked up (the banner shows it)
  let pending = [];
  const flush = async () => {
    if (!pending.length) return;
    const list = pending; pending = [];
    const { startLyricsJob } = await import('../autolyrics.js');
    const started = startLyricsJob(list);
    if (!(await started.catch(() => false))) toast(list.length === 1 ? `"${list[0].title}" נוסף ✓` : `${list.length} שירים נוספו ✅`);
  };
  // 🎯 the suggestions, as the gallery of the jam screen: ✓ = into our songs (with "חדש" at the top), ✕ = not for us
  async function openSuggestions(sug) {
    if (!sug.length) return;
    const [{ openGallery }, { turnDown }, { isHebrew, ensureSong }] = await Promise.all([import('./gallery.js'), import('../suggest.js'), import('../store.js')]);
    const made = new Map(); // suggestion id → our song (and whether we created it)
    const heOf = (r) => isHebrew(r.song.title + ' ' + r.song.artist);
    const both = sug.some((x) => isHebrew(x.title + x.artist)) && sug.some((x) => !isHebrew(x.title + x.artist));
    await openGallery({
      source: {
        rows: sug.map((song) => ({ song })), title: 'שירים בשבילכם', count: 'נוספו', tray: 'נוספו', out: 'מהשירים שלנו',
        yes: 'לשירים שלנו ✓', no: 'לא בשבילנו ✕', empty: 'אין עוד הצעות כרגע',
        filters: both ? [['all', 'הכול'], ['he', 'עברית'], ['en', 'לועזית']] : [['all', 'הכול']],
        filter: (rows, k) => (k === 'all' ? rows : rows.filter((r) => heOf(r) === (k === 'he'))),
        sub: (r) => `<span>✨ ${esc(r.song.why || '')}</span>`,
        onSkip: (song, on) => turnDown(song, on),
      },
      onAdd: async (cand) => {
        const { title, artist, artwork, preview } = cand;
        const song = await ensureSong({ title, artist, artwork, preview });
        made.set(cand.id, { id: song.id, isNew: !st.rows.some((r) => r.song.id === song.id) });
        return true;
      },
      onUndo: async (cand) => {
        const m = made.get(cand.id); made.delete(cand.id);
        if (!m?.isNew) return;
        const f = await db.get('songs', m.id); if (f) { f.removed = true; f.removedAt = new Date().toISOString(); await db.put('songs', f); }
      },
      onDone: async (n) => {
        if (!n || !el.isConnected) return;
        for (const m of made.values()) { if (fresh.includes(m.id)) fresh.splice(fresh.indexOf(m.id), 1); fresh.push(m.id); }
        if (view.filter !== 'all' || view.q) {
          view.filter = 'all'; view.q = ''; el.querySelector('[data-q]').value = ''; el.querySelector('[data-qclear]').hidden = true;
          el.querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x.dataset.f === 'all'));
        }
        st = await computeStats(); drawList();
        el.querySelector('[data-sug]').hidden = true;
        toast(n === 1 ? 'שיר אחד נוסף ✓' : `${n} שירים נוספו ✓`);
      },
    });
  }
  // Quick add: pick a song → it goes straight into the list (edit it later by tapping it).
  const addInput = songSearch(el.querySelector(empty ? '[data-firstsearch]' : '[data-addsong]'), async (song, meta = {}) => {
    const existed = !!st.per.get(song.id) && !st.per.get(song.id).song.removed;
    if (fresh.includes(song.id)) fresh.splice(fresh.indexOf(song.id), 1);
    fresh.push(song.id);
    if (view.filter !== 'all' || view.q) {
      view.filter = 'all'; view.q = ''; el.querySelector('[data-q]').value = ''; el.querySelector('[data-qclear]').hidden = true;
      el.querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x.dataset.f === 'all'));
    }
    st = await computeStats();
    drawList();
    const row = el.querySelector(`[data-list] [data-song="${song.id}"]`);
    if (row) { row.classList.remove('just-saved'); void row.offsetWidth; row.classList.add('just-saved'); }
    if (existed) toast(`"${song.title}" כבר ברפרטואר`);
    else {
      if (!pending.some((x) => x.id === song.id)) pending.push(song);
      if (meta.keep) toast(`"${song.title}" נוסף ✓`);
      else flush(); // a single pick: the search is already closed
    }
    // a single pick closes the search; the first song of all turns the page into the regular one
    if (empty && !meta.keep) refresh();
  }, 'חפש שיר או אמן', { multi: true, taken: async () => new Set((await allSongsList()).map((x) => x.id)), takenLabel: 'כבר באוסף', foldLabel: 'כבר ברשימת השירים שלך', onDone: () => {}, onClose: () => setTimeout(flush),
    // 🎯 a steady way in to the suggestions: the first thing in the ＋ search, before typing
    extra: () => (sugNow.length ? `<button type="button" class="qf-ban lf-ban sug-ban sx-sug" data-sx><span class="sug-stk" aria-hidden="true">${sugNow.slice(0, 3).map((x) => songArt(x, 'sug-art')).join('')}</span><span class="grow">${sugNow.length} שירים שאולי תאהבו לנגן</span><b>גלה ←</b></button>` : ''),
    onExtra: () => openSuggestions(sugNow), onRemove: (song) => { pending = pending.filter((x) => x.id !== song.id); } });
  if (empty) { setupFirstSong(); fillToBottom(el.querySelector('[data-first]')); }
  function setupFirstSong() {
    const box = el.querySelector('[data-first]'), btn = box.querySelector('[data-firstbtn]'), holder = box.querySelector('[data-firstsearch]');
    const search = holder.querySelector('.search');
    btn.onclick = () => {
      const from = btn.getBoundingClientRect();
      box.classList.add('searching');
      // focus right inside the tap, or iPhone won't open the keyboard; no scrolling the page to it
      addInput.focus({ preventScroll: true });
      const row = holder.querySelector('.search-row'), to = row?.getBoundingClientRect();
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || !to?.width) return;
      // the yellow button stretches into the search field: a stand-in flies from the button to the field,
      // the real field (already focused) never moves under the finger
      const ghost = document.createElement('div');
      ghost.className = 'fs-ghost';
      Object.assign(ghost.style, { left: from.left + 'px', top: from.top + 'px', width: from.width + 'px', height: from.height + 'px' });
      document.body.appendChild(ghost);
      ghost.animate([
        { left: from.left + 'px', top: from.top + 'px', width: from.width + 'px', height: from.height + 'px', opacity: 1, borderRadius: '18px' },
        { left: to.left + 'px', top: to.top + 'px', width: to.width + 'px', height: to.height + 'px', opacity: 0, borderRadius: '14px' },
      ], { duration: 340, easing: 'cubic-bezier(.2,.9,.3,1)' }).onfinish = () => ghost.remove();
    };
    // search closed: with songs now → the regular page; still empty → the button comes back
    new MutationObserver(() => {
      if (search.classList.contains('full') || !box.isConnected) return;
      if (st.songs.length) refresh(); else box.classList.remove('searching');
    }).observe(search, { attributes: true, attributeFilter: ['class'] });
  }
  const removeSong = async (id, wrap) => {
    const r = st.per.get(id); if (!r) return false;
    if (!(await deleteSong(r.song))) return false;
    await collapseRow(wrap);
    st.rows = st.rows.filter((x) => x.song.id !== id); st.songs = st.songs.filter((x) => x.id !== id); st.per.delete(id);
    if (!st.songs.length) { refresh(); return true; } // that was the last song: back to the empty page with the yellow button
    drawList();
    return true;
  };
  const swipe = setupSwipe(el.querySelector('[data-list]'), { onFullLeft: (id, wrap) => removeSong(id, wrap) });
  swipeHint(el.querySelector('[data-list]'));
  el.querySelector('[data-list]').onclick = async (e) => {
    const ag = e.target.closest('[data-allgroups]');
    if (ag) { if (ag.dataset.allgroups === 'close') allArtists.forEach((a) => closedArtists.add(a)); else closedArtists.clear(); drawList(); return; }
    const ah = e.target.closest('[data-artist]');
    if (ah) { const a = ah.dataset.artist; closedArtists.has(a) ? closedArtists.delete(a) : closedArtists.add(a); drawList(); return; }
    const del = e.target.closest('[data-swdel]');
    if (del) { e.stopPropagation(); await removeSong(del.dataset.swdel, del.closest('.swipe')); return; }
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
      el.querySelectorAll(`.song-row [data-fav="${s.id}"]`).forEach((b) => b.classList.toggle('on', s.favorite));
      el.querySelectorAll(`.sw-fav[data-fav="${s.id}"]`).forEach((b) => { b.classList.toggle('on', s.favorite); b.innerHTML = `${s.favorite ? '💔' : '❤️'}<small>${s.favorite ? 'הסר' : 'מועדף'}</small>`; });
      toast(s.favorite ? 'נוסף למועדפים ❤️' : 'הוסר מהמועדפים');
      return;
    }
    const pl = e.target.closest('[data-play]');
    if (pl) { e.stopPropagation(); playMode(await db.get('songs', pl.dataset.play)); return; }
    const as = e.target.closest('[data-assign]');
    if (as) { e.stopPropagation(); assignToJam(await db.get('songs', as.dataset.assign)); return; }
    const it = e.target.closest('[data-song]');
    if (it) openSong(it.dataset.song, { list: [...el.querySelectorAll('[data-list] [data-song]')].map((x) => x.dataset.song) });
  };
  return () => swipe.destroy();
}
