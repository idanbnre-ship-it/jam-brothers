// 🏠 בית – quick look: 3 stats, top 10 most played (2 columns, ▶ play), latest recordings, back-to-jam card.
import * as db from '../db.js';
import { computeStats } from '../store.js';
import { loadDraft, hasContent } from '../jamdraft.js';
import { esc, songArt, fmtDate, daysAgo, agoText } from '../ui.js';
import { streakWeeks } from '../celebrate.js';
import { openSong, waveBars, fmtSec } from './song.js';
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
  const last = st.sessions[0];
  const nowSong = live && draft.ses.now ? st.per.get(draft.ses.now.songId)?.song : null;
  // a streak is still alive if this week has no jam yet but last week did
  const dates = st.sessions.map((x) => x.date), wk = new Date(); wk.setDate(wk.getDate() - 7);
  const streak = Math.max(streakWeeks(dates, new Date().toISOString().slice(0, 10)), streakWeeks(dates, wk.toISOString().slice(0, 10)));

  const top = st.rows.filter((r) => r.plays).sort((a, b) => b.plays - a.plays || (b.song.rating || 0) - (a.song.rating || 0)).slice(0, 10);
  const recs = st.recordings.slice(0, 4);
  const row = (r, i) => `<div class="top-row" data-song="${r.song.id}"><span class="top-n">${i + 1}</span>${songArt(r.song, 'sm')}
    <span class="grow top-t"><b>${esc(r.song.title)}</b><small>${esc(r.song.artist)}</small></span>
    <span class="top-plays">${r.plays}×${r.recs ? ' 🎙️' : ''}</span></div>`;
  let topOpen = true;
  try { topOpen = localStorage.getItem(K('homeTopOpen')) !== '0'; } catch {}

  el.innerHTML = `
  ${live ? `<a class="card hero hero-big hb-live" href="#/jam"><div class="hb-top"><span class="hb-kicker"><span class="live-dot"></span>ג׳אם בעיצומו</span></div>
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
    ${recs.length ? `<div class="home-recs">${recs.map((m, i) => {
      const s = m.songId && st.per.get(m.songId)?.song;
      const u = URL.createObjectURL(m.blob); urls.push(u);
      const title = s ? s.title : m.name.replace(/\.(webm|m4a|mp3|wav)$/i, '');
      const bars = waveBars(m.id, 34).map((h) => `<i style="height:${h}%"></i>`).join('');
      // the same row as the recordings in the song sheet: art, name, date · length, a small waveform, round ▶
      return `<div class="sm-rp home-rp" data-rp="${i}"><audio preload="metadata" src="${u}"></audio>
        ${s ? `<span class="hr-art" data-song="${s.id}">${songArt(s, 'sm')}</span>` : '<span class="art sm">🎙️</span>'}
        <span class="grow sm-rmid"><b>${esc(title)}</b><small class="muted">${fmtDate(sesDate.get(m.sessionId) || m.createdAt.slice(0, 10), false)} · <span data-cur dir="ltr">–:––</span></small><span class="sm-wave sm" data-wave>${bars}</span></span>
        <button class="sm-play sm" data-pp aria-label="ניגון"><span class="pi">▶</span><span class="pa">❚❚</span></button></div>`;
    }).join('')}</div>` : '<p class="muted small" style="margin:0">בזמן ג׳אם לוחצים 🎙️ ליד השיר שמנגנים, וההקלטה תופיע כאן.</p>'}
  </div>`;

  mountBackupBanner(el.querySelector('[data-backup-banner]'));
  // recordings: one plays at a time; the waveform fills as it plays and a tap on it jumps there
  el.querySelectorAll('.home-rp').forEach((rp) => {
    const au = rp.querySelector('audio'), bars = [...rp.querySelectorAll('[data-wave] i')], cur = rp.querySelector('[data-cur]');
    const paint = () => {
      const d = au.duration, k = Number.isFinite(d) && d > 0 ? Math.round(bars.length * au.currentTime / d) : 0;
      bars.forEach((b, j) => b.classList.toggle('on', j < k));
      cur.textContent = au.currentTime > 0 && !au.ended ? `${fmtSec(au.currentTime)} / ${fmtSec(d)}` : fmtSec(d);
    };
    ['timeupdate', 'loadedmetadata', 'durationchange'].forEach((ev) => au.addEventListener(ev, paint));
    au.addEventListener('play', () => { el.querySelectorAll('.home-rp audio').forEach((o) => o !== au && o.pause()); rp.classList.add('on'); });
    au.addEventListener('pause', () => rp.classList.remove('on'));
    au.addEventListener('ended', () => { rp.classList.remove('on'); au.currentTime = 0; paint(); });
    rp.querySelector('[data-pp]').onclick = (e) => { e.stopPropagation(); au.paused ? au.play() : au.pause(); };
    rp.querySelector('[data-wave]').onclick = (e) => { e.stopPropagation(); const d = au.duration; if (!Number.isFinite(d)) return; const r = e.currentTarget.getBoundingClientRect(); au.currentTime = d * Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); paint(); };
  });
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
