import * as db from '../db.js';
import { computeStats } from '../store.js';
import { loadDraft } from '../jamdraft.js';
import { esc } from '../ui.js';
import { spinPick } from './spin.js';

export async function renderRandom(el, _p, query) {
  const st = await computeStats();
  const opts = { from: query.get('from') || 'all', skipToday: true };
  const jam = (await loadDraft()).ses;

  el.innerHTML = `
    <div class="slot"><div><div class="t">🎲</div><div class="s">מה ננגן עכשיו?</div></div></div>
    <button class="btn primary big block" data-spin>🎲 הגרילו לנו שיר!</button>
    <div class="card" style="margin-top:14px"><h2>⚙️ מאיפה להגריל</h2>
      <select class="input" data-from>
        <option value="all">כל הרפרטואר שלנו (${st.songs.length})</option>
        <option value="favorites">❤️ המועדפים (${st.songs.filter((s) => s.favorite).length})</option>
        ${st.playlists.map((p) => `<option value="${p.id}">${p.forNext ? '📌 ' : ''}${esc(p.name)} (${p.songIds.length})</option>`).join('')}
      </select>
      <label class="toggle"><input type="checkbox" data-o="skipToday" checked> בלי שירים שכבר ניגנו בג׳אם או שנמצאים בתור</label>
      <p class="muted small" style="margin-bottom:0">עדיפות לשירים עם יותר כוכבים, מועדפים, שירים עם מילים ושירים שמזמן לא ניגנתם.</p>
    </div>`;
  const $ = (s) => el.querySelector(s);
  $('[data-from]').value = [...$('[data-from]').options].some((o) => o.value === opts.from) ? opts.from : 'all';
  opts.from = $('[data-from]').value;
  $('[data-from]').onchange = (e) => { opts.from = e.target.value; };
  el.querySelectorAll('[data-o]').forEach((c) => c.onchange = () => { opts[c.dataset.o] = c.checked; });

  function candidates() {
    let ids;
    if (opts.from === 'all') ids = st.songs.map((s) => s.id);
    else if (opts.from === 'favorites') ids = st.songs.filter((s) => s.favorite).map((s) => s.id);
    else ids = st.playlists.find((p) => p.id === opts.from)?.songIds || [];
    const playedToday = new Set([...jam.entries.map((e) => e.songId), ...jam.queue.map((q) => q.songId), jam.now?.songId]);
    let rows = ids.map((id) => st.per.get(id)).filter(Boolean);
    if (opts.skipToday && rows.some((r) => !playedToday.has(r.song.id))) rows = rows.filter((r) => !playedToday.has(r.song.id));
    return rows;
  }

  $('[data-spin]').onclick = () => spinPick(candidates(), { empty: 'אין שירים במקור הזה – הוסיפו שירים קודם' });
  void db;
}
