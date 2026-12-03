import * as db from '../db.js';
import { computeStats, getTodaySession, addSongToSession, todayISO } from '../store.js';
import { esc, toast, daysAgo } from '../ui.js';
import { openSong } from './song.js';

export async function renderRandom(el, _p, query) {
  const st = await computeStats();
  const opts = { from: query.get('from') || 'all', blend: true, stale: true, skipToday: true };
  const today = st.sessions.find((s) => s.date === todayISO());
  let last = null;

  el.innerHTML = `
    <div class="slot" data-slot><div><div class="t">🎲</div><div class="s">מה ננגן עכשיו?</div></div></div>
    <button class="btn primary big block" data-spin>🎲 הגרילו לנו שיר!</button>
    <div class="row" data-after style="margin-top:10px;display:none">
      <button class="btn grow" data-played>✅ ניגנו! הוסף למפגש של היום</button><button class="btn" data-info>ℹ️</button>
    </div>
    <div class="card" style="margin-top:14px"><h2>⚙️ מאיפה להגריל</h2>
      <select class="input" data-from>
        <option value="all">כל הרפרטואר שלנו (${st.songs.length})</option>
        <option value="favorites">❤️ המועדפים (${st.songs.filter((s) => s.favorite).length})</option>
        ${st.playlists.map((p) => `<option value="${p.id}">${p.forNext ? '📌 ' : ''}${esc(p.name)} (${p.songIds.length})</option>`).join('')}
      </select>
      <label class="toggle"><input type="checkbox" data-o="blend" checked> העדף שירים שהקולות שלנו משתלבים בהם</label>
      <label class="toggle"><input type="checkbox" data-o="stale" checked> העדף שירים שמזמן לא ניגנו</label>
      <label class="toggle"><input type="checkbox" data-o="skipToday" checked> בלי שירים שכבר ניגנו היום</label>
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
    const playedToday = new Set((today?.entries || []).map((e) => e.songId));
    let rows = ids.map((id) => st.per.get(id)).filter(Boolean);
    if (opts.skipToday && rows.some((r) => !playedToday.has(r.song.id))) rows = rows.filter((r) => !playedToday.has(r.song.id));
    return rows.map((r) => {
      let w = 1;
      if (opts.blend && r.blendN) w += (r.blendAvg - 2.5) * 0.8;
      if (opts.stale) w += r.last ? Math.min(daysAgo(r.last) / 14, 3) : 1.5;
      if (r.song.favorite) w += 0.7;
      if (r.song.rating) w += (r.song.rating - 3) * 0.5;
      return { r, w: Math.max(0.2, w) };
    });
  }

  $('[data-spin]').onclick = () => {
    const c = candidates();
    if (!c.length) { toast('אין שירים במקור הזה – הוסיפו שירים קודם'); return; }
    const total = c.reduce((a, x) => a + x.w, 0);
    let x = Math.random() * total, pick = c[0];
    for (const it of c) { x -= it.w; if (x <= 0) { pick = it; break; } }
    const slot = $('[data-slot]');
    slot.classList.remove('done'); slot.classList.add('spin');
    $('[data-after]').style.display = 'none';
    $('[data-spin]').disabled = true;
    let n = 0;
    const frames = 18;
    const tick = () => {
      const s = n < frames ? c[Math.floor(Math.random() * c.length)].r.song : pick.r.song;
      slot.innerHTML = `<div><div class="t">${esc(s.title)}</div><div class="s">${esc(s.artist)}</div></div>`;
      if (n++ < frames) setTimeout(tick, 50 + n * 9);
      else {
        slot.classList.remove('spin'); slot.classList.add('done');
        last = pick.r.song;
        const r = pick.r;
        slot.firstElementChild.insertAdjacentHTML('beforeend', `<div class="s small">${r.plays ? `ניגנו ${r.plays} פעמים${r.blendN ? ` · ${r.blendAvg.toFixed(1)}★` : ''}` : 'עוד לא ניגנו במפגש 🌱'}</div>`);
        $('[data-after]').style.display = 'flex';
        $('[data-spin]').disabled = false;
        navigator.vibrate?.(60);
      }
    };
    tick();
  };
  $('[data-played]').onclick = async () => {
    if (!last) return;
    const ses = await getTodaySession(true);
    await addSongToSession(ses.id, last.id);
    toast(`נוסף למפגש של היום 🎶`);
    $('[data-after]').style.display = 'none';
    Object.assign(st, await computeStats());
  };
  $('[data-info]').onclick = () => last && openSong(last.id);
  void db;
}
