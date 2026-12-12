// 🏠 בית – quick look: 3 stats, top 10 most played (2 columns, ▶ play), latest recordings, back-to-jam card.
import * as db from '../db.js';
import { computeStats } from '../store.js';
import { loadDraft, hasContent } from '../jamdraft.js';
import { esc, songArt, fmtDate, daysAgo, agoText, refresh } from '../ui.js';
import { streakWeeks } from '../celebrate.js';
import { openSong } from './song.js';
import { recRow, mountRecs, baseName } from '../recplayer.js';
import { K } from '../config.js';
import { mountBackupBanner } from './backup-banner.js';
import { loadAllMedia, jamLabels, isVisual, tile, wireTiles, openViewer } from '../media.js';
import { getY, setY } from '../scroller.js';


export async function renderHome(el) {
  const st = await computeStats();
  const names = await db.kvGet('names', { me: 'אני', partner: 'אסף' });
  const t = st.totals;
  const draft = await loadDraft();
  const live = hasContent(draft);
  const urls = [];
  const sesDate = new Map(st.sessions.map((s) => [s.id, s.date]));
  const last = st.sessions[0];
  const nowSong = live && draft.ses.now ? st.per.get(draft.ses.now.songId)?.song : null;
  // a streak is still alive if this week has no jam yet but last week did
  const dates = st.sessions.map((x) => x.date), wk = new Date(); wk.setDate(wk.getDate() - 7);
  const streak = Math.max(streakWeeks(dates, new Date().toISOString().slice(0, 10)), streakWeeks(dates, wk.toISOString().slice(0, 10)));

  const top = st.rows.filter((r) => r.plays).sort((a, b) => b.plays - a.plays || (b.song.rating || 0) - (a.song.rating || 0)).slice(0, 10);
  const recs = st.recordings.filter((m) => m.blob).slice(0, 4);
  const pics = await loadAllMedia(isVisual), PICS = 8;
  const row = (r, i) => `<div class="top-row" data-song="${r.song.id}"><span class="top-n">${i + 1}</span>${songArt(r.song, 'sm')}
    <span class="grow top-t"><b>${esc(r.song.title)}</b><small>${esc(r.song.artist)}</small></span>
    <span class="top-plays">${r.plays}×${r.recs ? ' 🎙️' : ''}</span></div>`;
  let topOpen = true;
  try { topOpen = localStorage.getItem(K('homeTopOpen')) !== '0'; } catch {}

  el.innerHTML = `
  ${live ? `<a class="card hero hero-big hb-live" href="#/jam"><span class="hb-beams" aria-hidden="true"><i class="bm a"></i><i class="bm b"></i></span><div class="hb-top"><span class="hb-kicker"><span class="live-dot"></span>ג׳אם בעיצומו</span></div>
    <b class="hb-title">${nowSong ? esc(nowSong.title) : 'חוזרים לנגן?'}</b><small>${nowSong ? 'מנגנים עכשיו · ' : ''}${draft.ses.entries.length + (draft.ses.now ? 1 : 0)} שירים · ${draft.ses.queue.length} בתור</small>
    <span class="btn primary hb-go">🎸 חזרה לג׳אם</span></a>`
    : `<div class="card hero hero-big"><div class="hb-top"><span class="hb-kicker">היי ${esc(names.me)} ו${esc(names.partner)}</span>${streak > 1 ? `<span class="hb-streak">🔥 ${streak} שבועות ברצף</span>` : ''}</div>
    <b class="hb-title">${t.sessions ? 'מוכנים לעלות?' : 'מוכנים לג׳אם הראשון?'}</b>
    ${last ? `<small>ג׳אם אחרון ${agoText(daysAgo(last.date))} · ${(last.entries || []).length} שירים</small>` : '<small>מוסיפים כמה שירים ומתחילים</small>'}
    ${t.sessions ? `<div class="hb-stats"><span><b>${t.sessions}</b>ג׳אמים</span><span><b>${t.plays}</b>שירים שניגנו</span><span><b>${t.recordings}</b>הקלטות</span></div>` : ''}
    <a class="btn primary hb-go" href="#/jam">🎸 התחל ג׳אם</a></div>`}
  <div data-backup-banner></div>

  <details class="card top-card" data-topcard ${topOpen ? 'open' : ''}><summary><h2>🔥 הכי מנוגנים${top.length ? ` (${top.length})` : ''}</h2><a class="top-all" href="#/songs?sort=plays">לכל השירים ←</a><span class="chev" aria-hidden="true">▾</span></summary>
    ${top.length ? `<div class="top-scroll">${top.map(row).join('')}</div>`
      : '<p class="muted small" style="margin:0">אחרי הג׳אם הראשון יופיעו כאן השירים שהכי ניגנתם.</p>'}
  </details>

  <div class="card"><h2>🎙️ הקלטות אחרונות</h2>
    ${recs.length ? `<div class="home-recs" data-hrecs>${recs.map((m, i) => {
      const s = m.songId && st.per.get(m.songId)?.song;
      const u = URL.createObjectURL(m.blob); urls.push(u);
      return recRow(m, i, { url: u, title: s ? s.title : baseName(m), sub: fmtDate(sesDate.get(m.sessionId) || m.createdAt.slice(0, 10), false),
        lead: s ? `<span class="hr-art" data-song="${s.id}">${songArt(s, 'sm')}</span>` : '<span class="art sm">🎙️</span>' });
    }).join('')}</div>` : '<p class="muted small" style="margin:0">בזמן ג׳אם לוחצים 🎙️ ליד השיר שמנגנים, וההקלטה תופיע כאן.</p>'}
  </div>
  ${pics.length ? `<div class="card home-pics"><h2>📸 מהג׳אמים<a class="top-all" href="#/media">לכל המדיה ←</a></h2>
    <div class="hp-strip" data-hpics>${pics.slice(0, PICS).map((m, i) => { const u = URL.createObjectURL(m.blob); urls.push(u); return tile(m, u, `data-pi="${i}" aria-label="פתיחה"`); }).join('')}${pics.length > PICS ? `<a class="mt more" href="#/media">עוד ${pics.length - PICS}</a>` : ''}</div></div>` : ''}`;

  mountBackupBanner(el.querySelector('[data-backup-banner]'));
  wireTiles(el);
  // recordings: the shared player; swipe left deletes, right downloads
  let unRecs = () => {};
  const hr = el.querySelector('[data-hrecs]');
  if (hr) unRecs = mountRecs(hr, { recs: () => recs, changed: async () => { const y = getY(); await refresh(); setY(y); } });
  const sc = el.querySelector('.top-scroll');
  if (sc) { const end = () => sc.classList.toggle('at-end', sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2); sc.addEventListener('scroll', end, { passive: true }); end(); }
  el.querySelector('[data-topcard]').addEventListener('toggle', (e) => { try { localStorage.setItem(K('homeTopOpen'), e.target.open ? '1' : '0'); } catch {} });
  el.onclick = async (e) => {
    const all = e.target.closest('.top-all');
    if (all) { e.preventDefault(); location.hash = all.getAttribute('href'); return; } // don't fold the section
    const pi = e.target.closest('[data-pi]');
    if (pi) { openViewer([...pics], +pi.dataset.pi, { labels: await jamLabels(), changed: async () => { const y = getY(); await refresh(); setY(y); } }); return; }
    const s = e.target.closest('[data-song]'); if (s) { const box = s.closest('.card') || el; openSong(s.dataset.song, { list: [...new Set([...box.querySelectorAll('[data-song]')].map((x) => x.dataset.song))] }); }
  };
  return () => { unRecs(); urls.forEach((u) => URL.revokeObjectURL(u)); };
}
