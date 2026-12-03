import { computeStats } from '../store.js';
import { kvGet } from '../db.js';
import { loadDraft, hasContent } from '../jamdraft.js';
import { esc, songArt, fmtDate, daysAgo } from '../ui.js';
import { openSong } from './song.js';
import { mountBackupBanner } from './backup-banner.js';

export async function renderHome(el) {
  const st = await computeStats();
  const names = await kvGet('names', { me: 'אני', partner: 'אסף' });
  const t = st.totals;
  const next = st.playlists.find((p) => p.forNext);
  const draft = await loadDraft();
  const live = hasContent(draft);

  const hero = `<div class="card hero">
    <h2>היי ${esc(names.me)} ו${esc(names.partner)} 🎶</h2>
    <p>${t.sessions ? `${t.sessions} מפגשים, ${t.plays} שירים מנוגנים. ממשיכים?` : 'מוכנים לג׳אם הראשון? פתחו מפגש ותתחילו לתעד.'}</p>
    <div class="row"><a class="btn primary" href="#/jam">${live ? `🔴 חזרה לג׳אם (${draft.ses.entries.length} שירים)` : '▶️ מתחילים ג׳אם'}</a><a class="btn" href="#/songs">🎵 השירים שלנו</a></div>
  </div>`;

  if (!t.sessions && !st.songs.length) {
    el.innerHTML = hero + `<div class="card"><div class="empty"><span class="big">🎸🎤</span>
      כאן יופיע הדשבורד שלכם: השירים שהכי ניגנתם, איפה הקולות שלכם הכי משתלבים, ומה מזמן לא ניגנתם.<br><br>
      <b>איך מתחילים?</b><br>1. פותחים מפגש ומוסיפים שירים.<br>2. מדרגים בכוכבים כמה הקולות השתלבו.<br>3. מעלים תמונות, וידאו או הקלטה.</div></div>`;
    return;
  }

  const top = st.rows.filter((r) => r.plays).sort((a, b) => b.plays - a.plays || b.blendAvg - a.blendAvg).slice(0, 6);
  const maxPlays = top[0]?.plays || 1;
  const blend = st.rows.filter((r) => r.blendN).sort((a, b) => b.blendAvg - a.blendAvg || b.plays - a.plays).slice(0, 6);
  const forgotten = st.rows
    .filter((r) => r.song.favorite && (!r.last || daysAgo(r.last) > 30))
    .sort((a, b) => (a.last || '').localeCompare(b.last || '')).slice(0, 5);
  const recent = st.sessions.slice(0, 3);
  const heP = t.he + t.en ? Math.round((t.he / (t.he + t.en)) * 100) : 0;

  el.innerHTML = hero + `
  <div data-backup-banner></div>
  <div class="tiles">
    <div class="tile"><b>${t.sessions}</b><span>מפגשים</span></div>
    <div class="tile"><b>${t.unique}</b><span>שירים שונים</span></div>
    <div class="tile"><b>${t.plays}</b><span>ניגונים בסה״כ</span></div>
    <div class="tile"><b>${t.avgBlend ? t.avgBlend.toFixed(1) + '★' : '–'}</b><span>ממוצע שילוב קולות</span></div>
  </div>
  ${next ? `<a class="card item" href="#/playlist/${next.id}" style="display:flex"><span class="art">📌</span><span class="grow"><span class="t">${esc(next.name)}</span><span class="s">${next.songIds.length} שירים מחכים</span></span><span>←</span></a>` : ''}
  <div class="card"><h2>🔥 הכי מנוגנים</h2>
    ${top.length ? `<div class="bars">${top.map((r) => `<div class="bar-row" data-song="${r.song.id}"><span class="label">${esc(r.song.title)} <span class="muted small">· ${esc(r.song.artist)}</span></span><span class="val">${r.plays}×</span><div class="track"><div class="fill" style="width:${(r.plays / maxPlays) * 100}%"></div></div></div>`).join('')}</div>` : '<p class="muted">עוד לא ניגנתם שירים במפגשים.</p>'}
  </div>
  <div class="card"><h2>🎤 הקולות שלנו הכי משתלבים</h2>
    ${blend.length ? `<div class="bars">${blend.map((r) => `<div class="bar-row" data-song="${r.song.id}"><span class="label">${esc(r.song.title)}</span><span class="val">${r.blendAvg.toFixed(1)}★</span><div class="track"><div class="fill" style="width:${(r.blendAvg / 5) * 100}%"></div></div></div>`).join('')}</div>` : '<p class="muted small">דרגו בכוכבים כל שיר במפגש – כמה הקולות השתלבו – והרשימה תתמלא.</p>'}
  </div>
  ${t.he + t.en ? `<div class="card"><h2>🌍 עברית מול לועזית</h2>
    <div class="split"><div style="width:${heP}%"></div><div style="width:${100 - heP}%"></div></div>
    <div class="row small" style="justify-content:space-between;margin-top:6px"><span>🇮🇱 עברית ${t.he} (${heP}%)</span><span>לועזית ${t.en} (${100 - heP}%)</span></div></div>` : ''}
  <div class="card"><h2>📅 מפגשים אחרונים<span class="spacer"></span><a class="small" href="#/sessions">הכל</a></h2>
    <div class="list">${recent.length ? recent.map((s) => `<a class="item" href="#/session/${s.id}"><span class="art">🎸</span><span class="grow"><span class="t">${fmtDate(s.date)}${s.location ? ' · ' + esc(s.location) : ''}</span><span class="s">${(s.entries || []).map((e) => st.per.get(e.songId)?.song.title).filter(Boolean).slice(0, 4).map(esc).join(' · ') || 'אין שירים עדיין'}</span></span><span class="badge">${(s.entries || []).length} שירים</span></a>`).join('') : '<p class="muted">אין מפגשים עדיין.</p>'}</div>
  </div>
  ${forgotten.length ? `<div class="card"><h2>💤 מועדפים שמזמן לא ניגנו</h2><div class="list">${forgotten.map((r) => `<div class="item" data-song="${r.song.id}">${songArt(r.song)}<span class="grow"><span class="t">${esc(r.song.title)}</span><span class="s">${r.last ? `לפני ${daysAgo(r.last)} ימים` : 'עוד לא ניגנו במפגש'}</span></span></div>`).join('')}</div></div>` : ''}
  `;
  mountBackupBanner(el.querySelector('[data-backup-banner]'));
  el.onclick = (e) => { const s = e.target.closest('[data-song]'); if (s) openSong(s.dataset.song); };
}
