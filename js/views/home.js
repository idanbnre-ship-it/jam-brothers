// 🏠 בית – quick look: 3 stats, top 10 most played as a row of covers, latest recordings, back-to-jam card.
import * as db from '../db.js';
import { computeStats } from '../store.js';
import { loadDraft, hasContent } from '../jamdraft.js';
import { esc, songArt, fmtDate, daysAgo, agoText, refresh, songSearch, toast } from '../ui.js';
import { streakWeeks } from '../celebrate.js';
import { openSong } from './song.js';
import { recRow, mountRecs, baseName } from '../recplayer.js';
import { mountBackupBanner } from './backup-banner.js';
import { loadAllMedia, jamLabels, isVisual, tile, wireTiles, openViewer } from '../media.js';
import { getY, setY } from '../scroller.js';


export const MAX_PICKS = 10;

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
  const five = st.rows.filter((r) => r.song.rating === 5).sort((a, b) => b.plays - a.plays || a.song.title.localeCompare(b.song.title, 'he')).slice(0, 10);
  // "הבחירות שלך": songs picked by hand for the home screen (ids in kv 'homePicks', in order, up to MAX_PICKS)
  const pickIds = (await db.kvGet('homePicks', [])).filter((id) => st.per.get(id)?.song && !st.per.get(id).song.removed);
  const picked = pickIds.map((id) => st.per.get(id).song);
  const recs = st.recordings.filter((m) => m.blob).slice(0, 4);
  const pics = await loadAllMedia(isVisual), PICS = 8;

  el.innerHTML = `
  ${live ? `<a class="card hero hero-big hb-live" href="#/jam"><span class="hb-beams" aria-hidden="true"><i class="bm a"></i><i class="bm b"></i></span><div class="hb-top"><span class="hb-kicker"><span class="live-dot"></span>ג׳אם בעיצומו</span></div>
    <b class="hb-title">${nowSong ? esc(nowSong.title) : 'חוזרים לנגן?'}</b><small>${nowSong ? 'מנגנים עכשיו · ' : ''}${draft.ses.entries.length + (draft.ses.now ? 1 : 0)} שירים · ${draft.ses.queue.length} בתור</small>
    <span class="btn primary hb-go">🎸 חזרה לג׳אם</span></a>`
    : `<div class="card hero hero-big hb-idle"><span class="hb-beams" aria-hidden="true"><i class="bm a"></i><i class="bm b"></i></span><div class="hb-top"><span class="hb-kicker">היי ${esc(names.me)} ו${esc(names.partner)}</span>${streak > 1 ? `<span class="hb-streak" data-streak="${streak}"><i class="hb-fire">🔥</i> ${streak} שבועות ברצף</span>` : ''}</div>
    <b class="hb-title">${t.sessions ? 'מוכנים לעלות?' : 'מוכנים לג׳אם הראשון?'}</b>
    ${t.sessions ? `<small class="hb-line"><span data-cu="${t.sessions}">${t.sessions}</span> ${t.sessions === 1 ? 'ג׳אם' : 'ג׳אמים'} · <span data-cu="${t.plays}">${t.plays}</span> שירים · <span data-cu="${t.recordings}">${t.recordings}</span> ${t.recordings === 1 ? 'הקלטה' : 'הקלטות'}</small>` : '<small class="hb-line">מוסיפים כמה שירים ומתחילים</small>'}
    <a class="btn primary hb-go" href="#/jam">🎸 התחל ג׳אם</a></div>`}
  <div data-backup-banner></div>

  <section class="tp-strip home-top home-picks"><div class="tp-hd"><b>הבחירות שלך</b><span class="pk-cnt">${picked.length} מתוך ${MAX_PICKS}</span></div>
    <div class="tp-row">${picked.map((s, i) => `<button type="button" class="tp-tile" style="--i:${i}" data-song="${s.id}"><span class="tp-art">${songArt(s)}</span><b>${esc(s.title)}</b><small>${esc(s.artist || '')}</small></button>`).join('')}${picked.length < MAX_PICKS ? `<button type="button" class="tp-tile tp-add" data-pk-add aria-label="הוספת שיר לבחירות שלך"><span class="tp-art"><span class="art">＋</span></span><b>הוסף שיר</b><small>${picked.length ? '&nbsp;' : 'עד ' + MAX_PICKS + ' שירים'}</small></button>` : ''}</div>
    <div class="pk-host" data-pk-search></div>
  </section>

  <section class="tp-strip home-top"><div class="tp-hd"><b>הכי מנוגנים</b><a class="top-all" href="#/songs?sort=plays">לכל השירים ←</a></div>
    ${top.length ? `<div class="tp-row">${top.map((r, i) => `<button type="button" class="tp-tile" style="--i:${i}" data-song="${r.song.id}"><span class="tp-art">${songArt(r.song)}<i class="tp-n">${i + 1}</i></span><b>${esc(r.song.title)}</b><small>${esc(r.song.artist || '')} · <span dir="ltr">×${r.plays}</span></small></button>`).join('')}</div>`
      : '<p class="muted small" style="margin:0">אחרי הג׳אם הראשון יופיעו כאן השירים שהכי ניגנתם.</p>'}
  </section>

  ${five.length ? `<section class="tp-strip home-top home-five"><div class="tp-hd"><b>5 כוכבים</b><a class="top-all" href="#/songs?filter=r5">לכולם ←</a></div>
    <div class="tp-row">${five.map((r, i) => `<button type="button" class="tp-tile" style="--i:${i}" data-song="${r.song.id}"><span class="tp-art">${songArt(r.song)}</span><b>${esc(r.song.title)}</b><small>${esc(r.song.artist || '')}</small></button>`).join('')}</div>
  </section>` : ''}

  <div class="card"><h2>🎙️ הקלטות אחרונות</h2>
    ${recs.length ? `<div class="home-recs" data-hrecs>${recs.map((m, i) => {
      const s = m.songId && st.per.get(m.songId)?.song;
      const u = URL.createObjectURL(m.blob); urls.push(u);
      return recRow(m, i, { url: u, title: s ? s.title : baseName(m), sub: fmtDate(sesDate.get(m.sessionId) || m.createdAt.slice(0, 10), false),
        lead: s ? `<span class="hr-art" data-song="${s.id}">${songArt(s, 'sm')}</span>` : '<span class="art sm">🎙️</span>' });
    }).join('')}</div>` : '<p class="muted small" style="margin:0">בזמן ג׳אם לוחצים 🎙️ ליד השיר שמנגנים, וההקלטה תופיע כאן.</p>'}
  </div>
  <div class="card home-pics"><h2>📸 מהג׳אמים<a class="top-all" href="#/media">לכל המדיה ←</a></h2>
    ${pics.length ? `<div class="hp-strip" data-hpics>${pics.slice(0, PICS).map((m, i) => { const u = URL.createObjectURL(m.blob); urls.push(u); return tile(m, u, `data-pi="${i}" aria-label="פתיחה"`); }).join('')}${pics.length > PICS ? `<a class="mt more" href="#/media">עוד ${pics.length - PICS}</a>` : ''}</div>`
      : '<p class="muted small" style="margin:0">תמונות וסרטונים מהג׳אמים יופיעו כאן. מוסיפים אותם ב„לכל המדיה”.</p>'}</div>`;

  mountBackupBanner(el.querySelector('[data-backup-banner]'));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // the hero's numbers run up from 0 the first time home opens in a visit
  let firstVisit = false; try { firstVisit = !sessionStorage.getItem('homeCU'); sessionStorage.setItem('homeCU', '1'); } catch { /* */ }
  if (firstVisit && !still) el.querySelectorAll('[data-cu]').forEach((n) => {
    const to = +n.dataset.cu, t0 = performance.now() + 200;
    const tick = (now) => { const p = Math.min(1, Math.max(0, (now - t0) / 900)); n.textContent = String(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(tick); };
    n.textContent = '0'; requestAnimationFrame(tick);
  });
  if (firstVisit && !still) el.querySelectorAll('.tp-row').forEach((r) => r.classList.add('enter')); // the covers come in one after another
  // the streak grew since it was last seen: the flame flares once
  const sk = el.querySelector('[data-streak]');
  if (sk) { let seen = 0; try { seen = +localStorage.getItem('seenStreak') || 0; localStorage.setItem('seenStreak', sk.dataset.streak); } catch { /* */ }
    if (+sk.dataset.streak > seen && seen > 0) sk.classList.add('flare'); }
  wireTiles(el);
  // the ＋ tile opens the app's own full-screen song search; each song tapped joins the picks (and ✓ again takes it out)
  const livePicks = async () => { const ok = new Set((await db.getAll('songs')).filter((x) => !x.removed).map((x) => x.id)); return (await db.kvGet('homePicks', [])).filter((id) => ok.has(id)); }; // drops songs deleted since
  const pkInput = songSearch(el.querySelector('[data-pk-search]'), async (song) => {
    const cur = await livePicks();
    if (cur.includes(song.id)) return;
    if (cur.length >= MAX_PICKS) { toast(`הבחירות מלאות · ${MAX_PICKS} מתוך ${MAX_PICKS}`); return; }
    await db.kvSet('homePicks', [...cur, song.id]);
    toast(`"${song.title}" נוסף לבחירות שלך · ${cur.length + 1} מתוך ${MAX_PICKS}`);
    refresh(); // waits until the search closes
  }, undefined, { multi: true, taken: async () => new Set(await livePicks()), takenLabel: 'כבר בבחירות שלך',
    onRemove: async (song) => { await db.kvSet('homePicks', (await livePicks()).filter((id) => id !== song.id)); refresh(); } });
  // recordings: the shared player; swipe left deletes, right downloads
  let unRecs = () => {};
  const hr = el.querySelector('[data-hrecs]');
  if (hr) unRecs = mountRecs(hr, { recs: () => recs, changed: async () => { const y = getY(); await refresh(); setY(y); } });
  el.onclick = async (e) => {
    if (e.target.closest('[data-pk-add]')) { pkInput.focus(); return; }
    const all = e.target.closest('.top-all');
    if (all) { e.preventDefault(); location.hash = all.getAttribute('href'); return; } // don't fold the section
    const pi = e.target.closest('[data-pi]');
    if (pi) { openViewer([...pics], +pi.dataset.pi, { labels: await jamLabels(), changed: async () => { const y = getY(); await refresh(); setY(y); } }); return; }
    const s = e.target.closest('[data-song]'); if (s) { const box = s.closest('.card, .tp-strip') || el; openSong(s.dataset.song, { list: [...new Set([...box.querySelectorAll('[data-song]')].map((x) => x.dataset.song))] }); }
  };
  return () => { unRecs(); urls.forEach((u) => URL.revokeObjectURL(u)); };
}
