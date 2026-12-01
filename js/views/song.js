// Song detail modal: stats, favourite, chords editor, add to playlist.
import * as db from '../db.js';
import { computeStats, toggleFavorite } from '../store.js';
import { modal, esc, songArt, fmtDate, toast, refresh, confirmDialog } from '../ui.js';
import { parseProgression, progName, keyFromChords, keyName } from '../music.js';

const sectionsToText = (secs) => (secs || []).map((s) => (s.name ? `${s.name}: ` : '') + s.chords).join('\n');
function textToSections(txt) {
  return txt.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^([^:]+):\s*(.+)$/);
    const name = m ? m[1].trim() : '';
    const chords = progName(parseProgression(m ? m[2] : l));
    return { name, chords };
  }).filter((s) => s.chords);
}

export async function openSong(id) {
  const song = await db.get('songs', id);
  if (!song) return;
  const st = await computeStats();
  const p = st.per.get(id);
  const playlists = st.playlists;
  const allSeq = (song.sections || []).flatMap((s) => parseProgression(s.chords));
  const q = encodeURIComponent(`${song.title} ${song.artist}`);

  modal(`
    <div class="row nowrap" style="margin-bottom:12px">${songArt(song, 'lg')}
      <div class="grow"><h2 style="margin:0">${esc(song.title)}</h2><div class="muted">${esc(song.artist)}</div>
      <button class="fav ${song.favorite ? 'on' : ''}" data-fav style="font-size:1.6rem">❤️</button></div></div>
    <div class="tiles" style="grid-template-columns:repeat(3,1fr)">
      <div class="tile"><b>${p?.plays || 0}</b><span>פעמים ניגנו</span></div>
      <div class="tile"><b>${p?.blendN ? p.blendAvg.toFixed(1) + '★' : '–'}</b><span>שילוב קולות</span></div>
      <div class="tile"><b style="font-size:1rem">${p?.last ? fmtDate(p.last, false) : '–'}</b><span>פעם אחרונה</span></div>
    </div>
    <div class="card"><h2>🎸 אקורדים<span class="spacer"></span>${allSeq.length ? `<span class="badge">${keyName(keyFromChords(allSeq))}</span>` : ''}</h2>
      <p class="muted small">שורה לכל חלק. למשל: <span class="chords-ltr">פזמון: C G Am F</span>. שירים עם אקורדים נכנסים אוטומטית למנוע המאשאפ.</p>
      <textarea class="input chords-ltr" rows="3" data-chords placeholder="בית: Am F C G&#10;פזמון: C G Am F" style="direction:ltr;text-align:left">${esc(sectionsToText(song.sections))}</textarea>
      <div class="row" style="margin-top:8px"><button class="btn primary" data-save>שמירת אקורדים</button>
      <a class="btn ghost" target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent('אקורדים ')}${q}">🔎 חפש אקורדים</a></div>
    </div>
    <div class="card"><h2>➕ הוספה לפלייליסט</h2>
      ${playlists.length ? `<div class="row">${playlists.map((pl) => `<button class="btn" data-pl="${pl.id}">${pl.songIds.includes(id) ? '✓ ' : ''}${esc(pl.name)}</button>`).join('')}</div>` : '<p class="muted small">אין עדיין פלייליסטים – צרו אחד בלשונית פלייליסטים.</p>'}
    </div>
    <div class="row">
      ${song.spotifyId ? `<a class="btn" target="_blank" rel="noopener" href="https://open.spotify.com/track/${esc(song.spotifyId)}">🟢 פתח בספוטיפיי</a>` : `<a class="btn" target="_blank" rel="noopener" href="https://open.spotify.com/search/${q}">🟢 חפש בספוטיפיי</a>`}
      <a class="btn" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${q}">▶️ יוטיוב</a>
      <button class="btn danger" data-del>מחיקה מהרפרטואר</button>
    </div>`, (m, close) => {
    m.querySelector('[data-fav]').onclick = async (e) => { const on = await toggleFavorite(id); e.currentTarget.classList.toggle('on', on); toast(on ? 'נוסף למועדפים ❤️' : 'הוסר מהמועדפים'); refresh(); };
    m.querySelector('[data-save]').onclick = async () => {
      song.sections = textToSections(m.querySelector('[data-chords]').value);
      await db.put('songs', song);
      m.querySelector('[data-chords]').value = sectionsToText(song.sections);
      toast('האקורדים נשמרו 🎸');
    };
    m.querySelectorAll('[data-pl]').forEach((b) => b.onclick = async () => {
      const pl = await db.get('playlists', b.dataset.pl);
      if (pl.songIds.includes(id)) { pl.songIds = pl.songIds.filter((x) => x !== id); b.textContent = pl.name; }
      else { pl.songIds.push(id); b.textContent = '✓ ' + pl.name; }
      await db.put('playlists', pl);
      refresh();
    });
    m.querySelector('[data-del]').onclick = async () => {
      if (!(await confirmDialog(`למחוק את "${song.title}" מהרפרטואר? הוא יוסר גם מהמפגשים והפלייליסטים.`))) return;
      await db.del('songs', id);
      for (const s of st.sessions) if ((s.entries || []).some((e) => e.songId === id)) { s.entries = s.entries.filter((e) => e.songId !== id); await db.put('sessions', s); }
      for (const pl of playlists) if (pl.songIds.includes(id)) { pl.songIds = pl.songIds.filter((x) => x !== id); await db.put('playlists', pl); }
      close(); refresh(); toast('נמחק');
    };
  });
}
