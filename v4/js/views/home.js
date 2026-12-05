// 🏠 בית – quick look: 3 stats, top 10 most played (2 columns, ▶ play), latest recordings, back-to-jam card.
import * as db from '../db.js';
import { computeStats } from '../store.js';
import { loadDraft, hasContent } from '../jamdraft.js';
import { esc, songArt, fmtDate } from '../ui.js';
import { openSong } from './song.js';
import { K } from '../config.js';
import { mountBackupBanner } from './backup-banner.js';

export async function renderHome(el) {
  const st = await computeStats();
  const names = await db.kvGet('names', { me: 'אני', partner: 'אסף' });
  const t = st.totals;
  const draft = await loadDraft();
  const live = hasContent(draft);
  const urls = [];
  const sesDate = new Map(st.sessions.map((s) => [s.id, s.date]));

  const top = st.rows.filter((r) => r.plays).sort((a, b) => b.plays - a.plays || (b.song.rating || 0) - (a.song.rating || 0)).slice(0, 10);
  const recs = st.recordings.slice(0, 4);
  const row = (r, i) => `<div class="top-row" data-song="${r.song.id}"><span class="top-n">${i + 1}</span>${songArt(r.song, 'sm')}
    <span class="grow top-t"><b>${esc(r.song.title)}</b><small>${esc(r.song.artist)}</small></span>
    <span class="top-plays">${r.plays}×${r.recs ? ' 🎙️' : ''}</span></div>`;
  let topOpen = true;
  try { topOpen = localStorage.getItem(K('homeTopOpen')) !== '0'; } catch {}

  el.innerHTML = `
  ${live ? `<a class="card live-card" href="#/jam"><span class="live-dot"></span><span class="grow"><b>ג׳אם בעיצומו</b><span class="muted small"> · ${draft.ses.entries.length + (draft.ses.now ? 1 : 0)} שירים · ${draft.ses.queue.length} בתור</span></span><span class="btn small primary">חזרה לג׳אם ←</span></a>`
    : `<div class="card hero hero-compact"><div class="grow"><b>היי ${esc(names.me)} ו${esc(names.partner)} 🎶</b><small>${t.sessions ? 'ממשיכים לנגן?' : 'מוכנים לג׳אם הראשון?'}</small></div><a class="btn primary small" href="#/jam">🎉 התחל ג׳אם</a></div>`}
  <div data-backup-banner></div>

  <div class="tiles tiles3">
    <div class="tile"><b>${t.sessions}</b><span>מפגשים</span></div>
    <div class="tile"><b>${t.plays}</b><span>שירים שניגנו</span></div>
    <div class="tile"><b>${t.recordings}</b><span>ביצועים מוקלטים</span></div>
  </div>

  <details class="card top-card" data-topcard ${topOpen ? 'open' : ''}><summary><h2>🔥 הכי מנוגנים${top.length ? ` (${top.length})` : ''}</h2><a class="top-all" href="#/songs?sort=plays">לכל השירים ←</a><span class="chev" aria-hidden="true">▾</span></summary>
    ${top.length ? `<div class="top-scroll">${top.map(row).join('')}</div>`
      : '<p class="muted small" style="margin:0">אחרי הג׳אם הראשון יופיעו כאן השירים שהכי ניגנתם.</p>'}
  </details>

  <div class="card"><h2>🎙️ הקלטות אחרונות</h2>
    ${recs.length ? `<div class="list">${recs.map((m) => {
      const s = m.songId && st.per.get(m.songId)?.song;
      const u = URL.createObjectURL(m.blob); urls.push(u);
      return `<div class="rec-card">${s ? songArt(s, 'sm') : '<span class="art sm">🎙️</span>'}<span class="grow"><b>${esc(s ? s.title : m.name.replace(/\.(webm|m4a|mp3|wav)$/i, ''))}</b><small class="muted">${fmtDate(sesDate.get(m.sessionId) || m.createdAt.slice(0, 10), false)}</small>
        <audio src="${u}" controls preload="none"></audio></span></div>`;
    }).join('')}</div>` : '<p class="muted small" style="margin:0">בזמן ג׳אם לוחצים 🎙️ ליד השיר שמנגנים, וההקלטה תופיע כאן.</p>'}
  </div>`;

  mountBackupBanner(el.querySelector('[data-backup-banner]'));
  const sc = el.querySelector('.top-scroll');
  if (sc) { const end = () => sc.classList.toggle('at-end', sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2); sc.addEventListener('scroll', end, { passive: true }); end(); }
  el.querySelector('[data-topcard]').addEventListener('toggle', (e) => { try { localStorage.setItem(K('homeTopOpen'), e.target.open ? '1' : '0'); } catch {} });
  el.onclick = async (e) => {
    const all = e.target.closest('.top-all');
    if (all) { e.preventDefault(); location.hash = all.getAttribute('href'); return; } // don't fold the section
    const s = e.target.closest('[data-song]'); if (s) openSong(s.dataset.song);
  };
  return () => urls.forEach((u) => URL.revokeObjectURL(u));
}
