// 🏠 בית – quick look: 3 stats, top 10 most played as a row of covers, latest recordings, back-to-jam card.
import * as db from '../db.js';
import { computeStats } from '../store.js';
import { loadDraft, hasContent } from '../jamdraft.js';
import { esc, songArt, fmtDate, daysAgo, agoText, refresh, songSearch, toast } from '../ui.js';
import { streakWeeks } from '../celebrate.js';
import { openSong } from './song.js';
import { recRow, mountRecs, baseName } from '../recplayer.js';
import { loadAllMedia, jamLabels, isVisual, tile, wireTiles, openViewer } from '../media.js';
import { getY, setY } from '../scroller.js';
import { ic } from '../icons.js';
import { K } from '../config.js';
import { statsHTML, mountStats } from '../homestats.js';
import { newsHTML, mountNews } from '../homenews.js';


export const MAX_PICKS = 10;
const foldOpen = (k) => { try { return localStorage.getItem(K('homeFold:' + k)) !== '0'; } catch { return true; } }; // a folded section stays folded
const pkCell = (s) => `<button type="button" class="pkc" data-song="${s.id}" aria-label="${esc(s.title)}"><i class="xb" data-pk-rm="${s.id}" role="button" aria-label="הסרה מהבחירות">✕</i><span class="tp-art">${songArt(s)}</span></button>`;
const PK_EMPTY = '<button type="button" class="pkc empty" data-pk-add aria-label="הוספת שיר לבחירות שלך"><span class="pk-slot">＋</span></button>';
const TL_KEY = K('homeTopOpen'), TL_PAGE = 5; // "הכי מנוגנים": open or folded, 5 songs a page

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
  // "הבחירות שלך": songs picked by hand for the home screen (ids in kv 'homePicks', in order, up to MAX_PICKS)
  const pickIds = (await db.kvGet('homePicks', [])).filter((id) => st.per.get(id)?.song && !st.per.get(id).song.removed);
  const picked = pickIds.map((id) => st.per.get(id).song);
  let tlOpen = true; try { tlOpen = localStorage.getItem(TL_KEY) !== '0'; } catch { /* */ }
  // "מהג׳אם האחרון": the recordings and photos of the last jam; when it has none, the latest ones
  const inLast = (m) => !!last && m.sessionId === last.id;
  const allRecs = st.recordings.filter((m) => m.blob), allPics = await loadAllMedia(isVisual), PICS = 8;
  const recsLast = allRecs.filter(inLast), picsLast = allPics.filter(inLast);
  const recs = (recsLast.length ? recsLast : allRecs).slice(0, 4), pics = picsLast.length ? picsLast : allPics;
  
  el.innerHTML = `<div class="home-cols"><div class="home-c1">
  ${live ? `<a class="card hero hero-big hb-live" href="#/jam"><span class="hb-beams" aria-hidden="true"><i class="bm a"></i><i class="bm b"></i></span><div class="hb-top"><span class="hb-kicker"><span class="live-dot"></span>ג׳אם בעיצומו</span></div>
    <b class="hb-title">${nowSong ? esc(nowSong.title) : 'חוזרים לנגן?'}</b><small>${nowSong ? 'מנגנים עכשיו · ' : ''}${draft.ses.entries.length + (draft.ses.now ? 1 : 0)} שירים · ${draft.ses.queue.length} בתור</small>
    <span class="btn primary hb-go">🎸 חזרה לג׳אם</span></a>`
    : `<div class="card hero hero-big hb-idle"><span class="hb-beams" aria-hidden="true"><i class="bm a"></i><i class="bm b"></i></span><div class="hb-top"><span class="hb-kicker">היי ${esc(names.me)} ו${esc(names.partner)}</span>${streak > 1 ? `<span class="hb-streak" data-streak="${streak}"><i class="hb-fire">🔥</i> ${streak} שבועות ברצף</span>` : ''}</div>
    <b class="hb-title">${t.sessions ? 'מוכנים לעלות?' : 'מוכנים לג׳אם הראשון?'}</b>
    ${t.sessions ? `<small class="hb-line"><span data-cu="${t.sessions}">${t.sessions}</span> ${t.sessions === 1 ? 'ג׳אם' : 'ג׳אמים'} · <span data-cu="${t.plays}">${t.plays}</span> שירים · <span data-cu="${t.recordings}">${t.recordings}</span> ${t.recordings === 1 ? 'הקלטה' : 'הקלטות'}</small>` : '<small class="hb-line">מוסיפים כמה שירים ומתחילים</small>'}
    <a class="btn primary hb-go" href="#/jam">🎸 התחל ג׳אם</a></div>`}
  ${newsHTML()}

  <section class="tp-strip home-top home-picks"><div class="tp-hd"><b>הבחירות שלך</b><span class="pk-cnt">${picked.length} מתוך ${MAX_PICKS}</span><a class="top-all pk-ed" data-pk-edit role="button" tabindex="0"${picked.length ? '' : ' hidden'}>ערוך</a></div>
    <div class="pk-grid">${Array.from({ length: MAX_PICKS }, (_, i) => picked[i] ? pkCell(picked[i]) : PK_EMPTY).join('')}</div>
    ${picked.length ? '' : '<p class="muted small" style="margin:10px 0 0">לוחצים ＋ ובוחרים עד 10 שירים שיופיעו כאן.</p>'}
    <div class="pk-host" data-pk-search></div>
  </section>
  </div><div class="home-c2">

  <section class="tp-strip home-top home-fold home-toplist${tlOpen ? '' : ' closed'}"><div class="tp-hd"><b>הכי מנוגנים</b><a class="top-all" href="#/songs?sort=plays">לכל השירים ←</a>
    ${top.length ? `<button type="button" class="tl-chv" data-tl-toggle aria-expanded="${tlOpen}" aria-label="קיפול הרשימה">${ic('arrow-down-01')}</button>` : ''}</div>
    ${top.length ? `<div class="tl-body"><div><div class="tl-pages" data-tl-pages>${Array.from({ length: Math.ceil(top.length / TL_PAGE) }, (_, pg) => `<div class="tl-page">${top.slice(pg * TL_PAGE, pg * TL_PAGE + TL_PAGE).map((r, k) => `<button type="button" class="tl-row" data-song="${r.song.id}"><span class="tl-n">${pg * TL_PAGE + k + 1}</span>${songArt(r.song)}<span class="tl-t"><b>${esc(r.song.title)}</b><small>${esc(r.song.artist || '')}</small></span><span class="tl-p" dir="ltr">×${r.plays}</span></button>`).join('')}</div>`).join('')}</div>
      ${top.length > TL_PAGE ? `<div class="tl-dots" data-tl-dots>${Array.from({ length: Math.ceil(top.length / TL_PAGE) }, (_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>` : ''}</div></div>`
      : '<p class="muted small" style="margin:0">אחרי הג׳אם הראשון יופיעו כאן השירים שהכי ניגנתם.</p>'}
  </section>

  <section class="tp-strip home-top home-fold home-lastjam${foldOpen('recs') ? '' : ' closed'}"><div class="tp-hd"><b>הקלטות</b><button type="button" class="tl-chv" data-fold="recs" aria-expanded="${foldOpen('recs')}" aria-label="קיפול האזור">${ic('arrow-down-01')}</button></div>
    <div class="tl-body"><div>
    ${recs.length ? `<div class="home-recs" data-hrecs>${recs.map((m, i) => {
      const s = m.songId && st.per.get(m.songId)?.song;
      const u = URL.createObjectURL(m.blob); urls.push(u);
      return recRow(m, i, { url: u, title: s ? s.title : baseName(m), sub: fmtDate(sesDate.get(m.sessionId) || m.createdAt.slice(0, 10), false),
        lead: s ? `<span class="hr-art" data-song="${s.id}">${songArt(s, 'sm')}</span>` : '<span class="art sm">🎙️</span>' });
    }).join('')}</div>` : '<div class="lj-card"><p class="muted small" style="margin:0">בזמן ג׳אם לוחצים 🎙️ ליד השיר שמנגנים, וההקלטה תופיע כאן.</p></div>'}
    </div></div>
  </section>

  <section class="tp-strip home-top home-fold home-lastjam${foldOpen('pics') ? '' : ' closed'}"><div class="tp-hd"><b>תמונות וסרטונים</b><a class="top-all" href="#/media">לכל המדיה ←</a><button type="button" class="tl-chv" data-fold="pics" aria-expanded="${foldOpen('pics')}" aria-label="קיפול האזור">${ic('arrow-down-01')}</button></div>
    <div class="tl-body"><div>
    <div class="lj-card">${pics.length ? `<div class="hp-strip" data-hpics>${pics.slice(0, PICS).map((m, i) => { const u = URL.createObjectURL(m.blob); urls.push(u); return tile(m, u, `data-pi="${i}" aria-label="פתיחה"`); }).join('')}${pics.length > PICS ? `<a class="mt more" href="#/media">עוד ${pics.length - PICS}</a>` : ''}</div>`
      : '<p class="muted small" style="margin:0">תמונות וסרטונים מהג׳אמים יופיעו כאן. מוסיפים אותם ב„לכל המדיה”.</p>'}</div>
    </div></div>
  </section>

  ${statsHTML(st)}
  </div></div>`;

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
  mountNews(el.querySelector('[data-news]'), st, pickIds);
  const unStats = mountStats(el.querySelector('[data-stats]'), st);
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
  // "הבחירות שלך" edit mode: the covers wiggle and show ✕; removing is in place, and "סיום" redraws the grid compactly
  const pkSec = el.querySelector('.home-picks'); let pkDirty = false;
  const pkSetEdit = (on) => { pkSec.classList.toggle('pk-edit', on); pkSec.querySelector('[data-pk-edit]').textContent = on ? 'סיום' : 'ערוך'; };
  const pkRemove = async (id) => {
    const cell = pkSec.querySelector(`.pkc[data-song="${id}"]`); if (!cell) return;
    await db.kvSet('homePicks', (await db.kvGet('homePicks', [])).filter((x) => x !== id));
    cell.outerHTML = PK_EMPTY; pkDirty = true;
    pkSec.querySelector('.pk-cnt').textContent = `${pkSec.querySelectorAll('.pkc:not(.empty)').length} מתוך ${MAX_PICKS}`;
  };
  // the folded/open top list: dots follow the sideways swipe
  const tlPages = el.querySelector('[data-tl-pages]'), tlDots = el.querySelectorAll('[data-tl-dots] i');
  tlPages?.addEventListener('scroll', () => { const i = Math.round(Math.abs(tlPages.scrollLeft) / (tlPages.clientWidth || 1)); tlDots.forEach((d, k) => d.classList.toggle('on', k === i)); }, { passive: true });
  el.onclick = async (e) => {
    const rm = e.target.closest('[data-pk-rm]'); if (rm) { e.stopPropagation(); pkRemove(rm.dataset.pkRm); return; }
    const ed = e.target.closest('[data-pk-edit]');
    if (ed) { const on = !pkSec.classList.contains('pk-edit'); pkSetEdit(on); if (!on && pkDirty) { pkDirty = false; const y = getY(); await refresh(); setY(y); } return; }
    if (pkSec.classList.contains('pk-edit') && e.target.closest('.pkc:not(.empty)')) return; // editing: a tap on a cover doesn't open the song
    const tg = e.target.closest('[data-tl-toggle], [data-fold]');
    if (tg) { // fold / unfold a home section; the choice is remembered
      const sec = tg.closest('.home-fold, .home-toplist'), closed = sec.classList.toggle('closed'), key = tg.dataset.fold;
      tg.setAttribute('aria-expanded', !closed);
      try { localStorage.setItem(key ? K('homeFold:' + key) : TL_KEY, closed ? '0' : '1'); } catch { /* */ }
      if (!closed) sec.dispatchEvent(new Event('fold-open'));
      return;
    }
    if (tg) { const sec = tg.closest('.home-toplist'), closed = sec.classList.toggle('closed'); tg.setAttribute('aria-expanded', !closed); try { localStorage.setItem(TL_KEY, closed ? '0' : '1'); } catch { /* */ } return; }
    if (e.target.closest('[data-pk-add]')) { pkInput.focus(); return; }
    const all = e.target.closest('.top-all');
    if (all) { e.preventDefault(); location.hash = all.getAttribute('href'); return; } // don't fold the section
    const pi = e.target.closest('[data-pi]');
    if (pi) { openViewer([...pics], +pi.dataset.pi, { labels: await jamLabels(), changed: async () => { const y = getY(); await refresh(); setY(y); } }); return; }
    const s = e.target.closest('[data-song]'); if (s) { const box = s.closest('.card, .tp-strip') || el; openSong(s.dataset.song, { list: [...new Set([...box.querySelectorAll('[data-song]')].map((x) => x.dataset.song))] }); }
  };
  return () => { unStats(); unRecs(); urls.forEach((u) => URL.revokeObjectURL(u)); };
}
