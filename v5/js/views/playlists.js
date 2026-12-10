import * as db from '../db.js';
import * as spotify from '../spotify.js';
import { computeStats, ensureSong } from '../store.js';
import { esc, songArt, songSearch, toast, confirmDialog, modal, daysAgo, fillToBottom } from '../ui.js';
import { ic } from '../icons.js';
import { openSettings } from './settings.js';
import { openSong } from './song.js';
import { spinPick } from './spin.js';

const FAV = 'favorites';

async function createPlaylist(name, songIds = []) {
  return db.put('playlists', { id: db.uid(), name, songIds, forNext: false, createdAt: new Date().toISOString() });
}

/** Smart playlist for the next session: top-rated + forgotten favourites + a couple of fresh ones. */
/** A set for the next jam: loved songs, favorites not played lately, a couple of new ones. */
export function pickNextSet(st, size = 10) {
  const pick = new Set();
  const add = (rows, n) => { for (const r of rows) { if (n <= 0) break; if (!pick.has(r.song.id)) { pick.add(r.song.id); n--; } } };
  const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
  add(shuffle(st.rows.filter((r) => (r.song.rating || 0) >= 4)), Math.round(size * .4));
  add(shuffle(st.rows.filter((r) => r.song.favorite && (!r.last || daysAgo(r.last) > 21))), 3);
  add(shuffle(st.rows.filter((r) => !r.plays)), 2);
  add(shuffle(st.rows), size - pick.size);
  return [...pick];
}

async function buildNextSession(preset) {
  const st = await computeStats();
  const pick = new Set(preset?.length ? preset : pickNextSet(st));
  if (!pick.size) { toast('הוסיפו קודם שירים לרפרטואר (במפגש או במועדפים)'); return null; }
  for (const p of st.playlists) if (p.forNext) { p.forNext = false; await db.put('playlists', p); }
  const pl = await createPlaylist(`למפגש הבא · ${new Date().toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' })}`, [...pick]);
  pl.forNext = true;
  await db.put('playlists', pl);
  return pl;
}

export async function renderPlaylists(el) {
  const st = await computeStats();
  const favCount = st.songs.filter((s) => s.favorite).length;
  const set = pickNextSet(st);
  const setSongs = set.map((id) => st.per.get(id)?.song).filter(Boolean);
  const minis = (list) => list.slice(0, 5).map((s) => songArt(s)).join('') + (list.length > 5 ? `<span class="art hb-more">+${list.length - 5}</span>` : '');
  // no playlists and no favourites yet: an invitation and a yellow button, nothing else (like the empty songs page)
  const empty = !st.playlists.length && !favCount;
  if (empty) {
    el.innerHTML = `<div class="first-song" data-first>
      <span class="fs-note" aria-hidden="true">${ic('playlist-01')}</span>
      <p class="fs-text">בוא ניצור יחד את הפלייליסט הראשון🙂</p>
      <button class="fs-cta" data-new type="button"><span aria-hidden="true">＋</span> צור פלייליסט</button>
      <button class="btn ghost small fs-alt" data-firstimport type="button">או ייבוא מהספוטיפיי שלי</button>
    </div>`;
    fillToBottom(el.querySelector('[data-first]'));
    el.querySelector('[data-new]').onclick = newPlaylist;
    el.querySelector('[data-firstimport]').addEventListener('click', () => {
      if (spotify.isConnected()) return importFromSpotify();
      toast('קודם מחברים את ספוטיפיי בהגדרות');
      openSettings();
    });
    return;
  }
  el.innerHTML = `
    ${setSongs.length ? `<div class="card hero hero-big hb-set">
      <div class="hb-top"><span class="hb-kicker">✨ לג׳אם הבא</span><span class="hb-streak">${setSongs.length} שירים</span></div>
      <b class="hb-title">סט מוכן בלחיצה</b><small>שירים שאתם אוהבים, מועדפים שלא ניגנתם מזמן ועוד כמה חדשים</small>
      <button class="hb-mini" data-reshuffle aria-label="סט אחר">${minis(setSongs)}<span class="hb-shuf">🎲</span></button>
      <button class="btn primary hb-go" data-smart>בנה סט למפגש הבא</button></div>` : ''}
    <div class="row hb-quiet" style="margin-bottom:14px"><button class="btn grow" data-new><span class="plus">+</span> פלייליסט חדש</button></div>
    <div class="list">
      <a class="item" href="#/playlist/${FAV}"><span class="art">❤️</span><span class="grow"><span class="t">המועדפים שלנו</span><span class="s">${favCount} שירים</span></span></a>
      ${st.playlists.sort((a, b) => (b.forNext - a.forNext) || b.createdAt.localeCompare(a.createdAt)).map((p) => `<a class="item" href="#/playlist/${p.id}"><span class="art">${p.forNext ? '📌' : '📜'}</span><span class="grow"><span class="t">${esc(p.name)}</span><span class="s">${p.songIds.length} שירים${p.spotifyId ? ' · מסונכרן לספוטיפיי' : ''}</span></span>${p.forNext ? '<span class="badge gold">למפגש הבא</span>' : ''}</a>`).join('')}
    </div>
    <div class="card" style="margin-top:14px"><h2>🟢 ספוטיפיי</h2>
      ${spotify.isConnected() ? '<button class="btn block" data-import>⬇️ ייבוא פלייליסט מהספוטיפיי שלי</button>' : '<p class="muted small" style="margin:0">חברו את ספוטיפיי בהגדרות (⚙️) כדי לייבא ולייצא פלייליסטים.</p>'}
    </div>`;

  el.querySelector('[data-new]').onclick = newPlaylist;
  let cur = set;
  el.querySelector('[data-smart]')?.addEventListener('click', async () => { const pl = await buildNextSession(cur); if (pl) { toast('נבנה פלייליסט למפגש הבא ✨'); location.hash = '#/playlist/' + pl.id; } });
  // tap the covers for a different set
  el.querySelector('[data-reshuffle]')?.addEventListener('click', (e) => {
    cur = pickNextSet(st);
    const b = e.currentTarget;
    b.innerHTML = minis(cur.map((id) => st.per.get(id)?.song).filter(Boolean)) + '<span class="hb-shuf">🎲</span>';
    b.classList.remove('shuf'); void b.offsetWidth; b.classList.add('shuf');
  });
  el.querySelector('[data-import]')?.addEventListener('click', importFromSpotify);
}

// new playlist: name it (the field is focused right inside the tap, so the iPhone keyboard opens)
function newPlaylist() {
  modal(`<h2>פלייליסט חדש</h2><input class="input" data-name placeholder="למשל: שירי מדורה" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" style="margin-bottom:10px"><button class="btn primary block" data-ok>יצירה</button>`, (m, close) => {
    const inp = m.querySelector('[data-name]'); inp.focus();
    const go = async () => { if (!inp.value.trim()) return; const p = await createPlaylist(inp.value.trim()); close(); location.hash = '#/playlist/' + p.id; };
    m.querySelector('[data-ok]').onclick = go;
    inp.onkeydown = (e) => e.key === 'Enter' && go();
  });
}

async function importFromSpotify() {
  let lists;
  try { lists = await spotify.myPlaylists(); } catch (e) { toast('שגיאה מספוטיפיי: ' + e.message); return; }
  modal(`<h2>ייבוא מספוטיפיי</h2><div class="list">${lists.map((p, i) => `<button class="item result" data-i="${i}">${p.image ? `<img class="art" src="${esc(p.image)}">` : '<span class="art">🎵</span>'}<span class="r-text"><b>${esc(p.name)}</b><small>${p.total ?? ''} שירים</small></span></button>`).join('')}</div>`, (m, close) => {
    m.onclick = async (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      const p = lists[+b.dataset.i];
      b.querySelector('small').textContent = 'מייבא…';
      try {
        const tracks = await spotify.playlistTracks(p.id);
        const ids = [];
        for (const t of tracks) ids.push((await ensureSong(t)).id);
        const pl = await createPlaylist(p.name, [...new Set(ids)]);
        pl.spotifyId = p.id; await db.put('playlists', pl);
        close(); toast(`יובאו ${ids.length} שירים`); location.hash = '#/playlist/' + pl.id;
      } catch (err) { toast('שגיאה: ' + err.message); }
    };
  });
}

export async function renderPlaylist(el, id) {
  const isFav = id === FAV;
  async function draw() {
    const songs = new Map((await db.getAll('songs')).map((s) => [s.id, s]));
    const pl = isFav ? { name: 'המועדפים שלנו', songIds: [...songs.values()].filter((s) => s.favorite && !s.removed).sort((a, b) => (b.rating || 0) - (a.rating || 0) || a.title.localeCompare(b.title)).map((s) => s.id) } : await db.get('playlists', id);
    if (!pl) { el.innerHTML = '<div class="card">לא נמצא</div>'; return; }
    document.getElementById('page-title').textContent = pl.name;
    const list = pl.songIds.map((sid) => songs.get(sid)).filter(Boolean);
    const prevSearch = el.querySelector('[data-search]');
    el.innerHTML = `
      <div class="row" style="margin-bottom:12px">
        <button class="btn primary" data-spinpl>🎲 הגרל מכאן</button>
        ${spotify.isConnected() ? '<button class="btn" data-export>⬆️ שמור בספוטיפיי</button>' : ''}
        ${!isFav ? `<button class="btn" data-next>${pl.forNext ? '📌 מסומן למפגש הבא' : '📌 סמן למפגש הבא'}</button><button class="btn" data-rename>✏️</button><button class="btn danger" data-del>🗑️</button>` : ''}
      </div>
      <div class="card"><div data-search style="margin-bottom:10px"></div>
      <div class="list">${list.map((s, i) => `<div class="item">${songArt(s)}<span class="grow" data-open="${s.id}"><span class="t">${esc(s.title)}</span><span class="s">${esc(s.artist)}${s.rating ? ` · <span style="color:var(--accent)">${'★'.repeat(s.rating)}</span>` : ''}${s.sheet ? ' · 📜' : ''}</span></span>
        ${!isFav ? `<button class="x" data-up="${i}" aria-label="למעלה">▲</button>` : ''}<button class="x" data-rm="${s.id}" aria-label="הסר">✕</button></div>`).join('') || '<p class="muted small">חפשו שירים כדי להוסיף.</p>'}</div></div>`;

    if (prevSearch) el.querySelector('[data-search]').replaceWith(prevSearch);
    else songSearch(el.querySelector('[data-search]'), async (song) => {
      if (isFav) { song.favorite = true; await db.put('songs', song); }
      else { const cur = await db.get('playlists', id); if (!cur.songIds.includes(song.id)) { cur.songIds.push(song.id); await db.put('playlists', cur); } }
      toast(`"${song.title}" נוסף 🎶`); await draw();
    }, undefined, { multi: true, takenLabel: isFav ? 'כבר במועדפים' : 'כבר בפלייליסט',
      taken: async () => isFav ? new Set((await db.getAll('songs')).filter((x) => x.favorite && !x.removed).map((x) => x.id)) : new Set((await db.get('playlists', id))?.songIds || []) });

    el.onclick = async (e) => {
      const t = e.target;
      if (t.closest('[data-spinpl]')) {
        const st = await computeStats();
        return spinPick(list.map((s) => st.per.get(s.id)).filter(Boolean), { empty: 'אין שירים בפלייליסט הזה', note: `מגריל מתוך ${list.length} השירים של "${pl.name}", עם עדיפות לשירים עם יותר כוכבים, מועדפים, שירים עם מילים ושירים שמזמן לא ניגנתם.` });
      }
      if (t.closest('[data-open]')) { const o = t.closest('[data-open]'), box = o.closest('.card, .list') || o.parentElement; return openSong(o.dataset.open, { list: [...new Set([...box.querySelectorAll('[data-open]')].map((x) => x.dataset.open))] }); }
      if (t.closest('[data-rm]')) {
        const sid = t.closest('[data-rm]').dataset.rm;
        if (isFav) { const s = songs.get(sid); s.favorite = false; await db.put('songs', s); }
        else { pl.songIds = pl.songIds.filter((x) => x !== sid); await db.put('playlists', pl); }
        return draw();
      }
      if (t.closest('[data-up]')) {
        const i = +t.closest('[data-up]').dataset.up;
        if (i > 0) { [pl.songIds[i - 1], pl.songIds[i]] = [pl.songIds[i], pl.songIds[i - 1]]; await db.put('playlists', pl); draw(); }
        return;
      }
      if (t.closest('[data-next]')) {
        const all = await db.getAll('playlists');
        for (const p of all) if (p.forNext && p.id !== id) { p.forNext = false; await db.put('playlists', p); }
        pl.forNext = !pl.forNext; await db.put('playlists', pl); return draw();
      }
      if (t.closest('[data-rename]')) {
        const n = prompt('שם חדש לפלייליסט', pl.name);
        if (n?.trim()) { pl.name = n.trim(); await db.put('playlists', pl); draw(); }
        return;
      }
      if (t.closest('[data-del]')) {
        if (await confirmDialog(`למחוק את "${pl.name}"? (השירים עצמם נשארים)`)) { await db.del('playlists', id); location.hash = '#/songs?tab=pl'; }
        return;
      }
      if (t.closest('[data-export]')) {
        const b = t.closest('[data-export]'); b.disabled = true; b.textContent = 'שומר…';
        try {
          const uris = [];
          for (const s of list) {
            if (s.spotifyUri) { uris.push(s.spotifyUri); continue; }
            const r = (await spotify.search(`${s.title} ${s.artist}`))[0];
            if (r) { s.spotifyId = r.spotifyId; s.spotifyUri = r.spotifyUri; s.artwork ||= r.artwork; await db.put('songs', s); uris.push(r.spotifyUri); }
          }
          const sp = await spotify.createPlaylist(`🎸 ${pl.name}`, uris);
          toast(`נשמר בספוטיפיי (${uris.length} שירים) ✅`);
          window.open(sp.external_urls?.spotify, '_blank');
        } catch (err) { toast('שגיאה: ' + err.message); }
        b.disabled = false; b.textContent = '⬆️ שמור בספוטיפיי';
      }
    };
  }
  await draw();
}
