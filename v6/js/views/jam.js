// 🎸 ג׳אם – the main page. Two tabs: "ג׳אם עכשיו" (live) and "ג׳אמים קודמים" (archive).
// Live: now playing (quick buttons + "סיים ועבור לשיר הבא"), what to play (random / search), the queue (drag to reorder,
// who suggested, share link), already played, and documentation. One button at the end saves everything.
import * as db from '../db.js';
import { getY, setY, scrollByY } from '../scroller.js';
import { computeStats } from '../store.js';
import { jamShow, showIn, wrapped } from '../celebrate.js';
import { startLive, resend as resendLive, qrSvg } from '../live.js';
import { loadDraft, saveDraft, commitDraft, discardDraft, hasContent, startJam, finishCurrent, playNow, enqueue, settleTryOuts, TRY_MS } from '../jamdraft.js';
import { toastUndo } from '../recplayer.js';
import { coverTint, glowOf, fitViz, startViz } from '../nowviz.js';
import { searching, onLyricsJob, LS_ICON } from '../autolyrics.js';
import { startRec as bgStart, stopRec as bgStop, recording, onRec, elapsed as recSecs, fmt as recFmt } from '../bgrec.js';
import { setTopSlot, artSize, esc, songArt, stars, songSearch, toast, confirmDialog, fmtDate, refresh, modal, daysAgo, agoText } from '../ui.js';
import { streakWeeks } from '../celebrate.js';
import { pickNextSet } from './playlists.js';
import { spinPick } from './spin.js';
import { hanukkahBanner, hideHanukkah, saveHanukkahPlaylist, hanukkahSongIds } from '../hanukkah.js';

// "מי הציע" (אני / אסף / אורח) – hidden for now; comes back in stage 2 when the jam is shared live.
const SHOW_BY = false;
import { openSong, playMode } from './song.js';
import { renderPastJams } from './sessions.js';
import { tile, wireTiles, openViewer, jamLabels } from '../media.js';

const BY = ['', 'me', 'partner', 'guest'];
const SHORT_MIN = 10; // a jam open less than this can be closed without saving (closing after trying things out)


/** Now-playing cover: playing (breathing halo + equalizer) ↔ paused. */
function spin(card, on) { card.classList.toggle('playing', on); }

let glowFor = ''; // the song whose cover light last spilled in (a redraw of the same song doesn't replay it)
export async function renderJam(el, _p, query) {
  const tabs = (past, anchor = false) => `<div class="seg"${anchor ? ' data-top-anchor' : ''}><a href="#/jam" class="${past ? '' : 'on'}">🔴 ג׳אם עכשיו</a><a href="#/jam?tab=past" class="${past ? 'on' : ''}">📚 ג׳אמים קודמים</a></div>`;
  if (query.get('tab') === 'past') {
    setTopSlot(tabs(true)); el.innerHTML = tabs(true, true) + '<div data-past></div>';
    await renderPastJams(el.querySelector('[data-past]'), query.get('saved'));
    return;
  }

  const d = await loadDraft();
  const ses = d.ses;
  settleTryOuts(d).catch(() => {}); // a song tried out last time and played a minute joins the collection
  const names = await db.kvGet('names', { me: 'אני', partner: 'אסף' });
  const byLabel = (b) => ({ me: names.me || 'אני', partner: names.partner || 'אסף', guest: 'אורח' }[b] || 'מי הציע?');
  let alive = true, tick = null, closed = false, moreOpen = false, docOpen = false, playedOpen = false, swapping = false, busy = false;
  // recording goes through the app's one recorder (bgrec), so the strip, the song sheet and play mode all show it
  const rec = { get mr() { return !!recording(); } };
  const urls = [];

  const elapsed = () => {
    if (!ses.startedAt) return '';
    const m = Math.floor((Date.now() - new Date(ses.startedAt)) / 60000);
    return m < 60 ? `${m} דק׳` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  };
  const fmtSaved = (iso) => {
    const t = iso ? new Date(iso) : null;
    if (!t || isNaN(t)) return 'עוד לא';
    const p = (n) => String(n).padStart(2, '0');
    return `${p(t.getDate())}/${p(t.getMonth() + 1)}/${t.getFullYear()}, ${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`;
  };
  const save = async () => {
    if (closed) return;
    d.savedAt = new Date().toISOString();
    await saveDraft(d);
    const ls = el.querySelector('[data-lastsave]');
    if (ls) ls.textContent = fmtSaved(d.savedAt);
  };

  // the words of a song, full screen; a song without words gets them looked up on the spot, else its sheet opens to paste
  const openLyrics = async (id) => {
    const s = await db.get('songs', id); if (!s) return;
    if (s.sheet || s.chords || s.sections?.length) { playMode(s); return; }
    toast('מחפש מילים…');
    let txt = '';
    try { txt = await (await import('../autolyrics.js')).findLyrics(s); } catch { /* offline */ }
    const f = await db.get('songs', id);
    if (txt && f && !String(f.sheet || '').trim()) { f.sheet = txt; f.lyricsOnly = true; f.lyrS = 1; await db.put('songs', f); playMode(f); }
    else openSong(id, { focus: 'lyrics' });
  };
  // "אסף התחיל לנגן": tapping a song in the search plays it now and opens its words. Undo puts everything back.
  // A song that wasn't in the collection joins it only after a minute of playing (settleTryOuts).
  const playFromSearch = async (song, isNew) => {
    if (ses.now?.songId === song.id) { await openLyrics(song.id); return; }
    const before = { now: ses.now ? { ...ses.now } : null, entries: ses.entries.length, queue: ses.queue.map((x) => ({ ...x })) };
    if (isNew) { const f = await db.get('songs', song.id); if (f) { f.removed = true; f.removedAt = new Date().toISOString(); f.tryOut = Date.now(); await db.put('songs', f); } }
    if (rec.mr) stopRec();
    playNow(d, song.id, 'me'); await save(); await draw(); setY(0, true);
    setTimeout(() => settleTryOuts().catch(() => {}), TRY_MS + 1500);
    await openLyrics(song.id);
    toastUndo(`מנגנים עכשיו: ${song.title}`, async () => {
      document.querySelector('.play-mode [data-x]')?.click();
      document.querySelector('.song-modal [data-close]')?.click();
      ses.now = before.now; ses.entries.length = before.entries; ses.queue = before.queue;
      if (isNew) { const f = await db.get('songs', song.id); if (f?.tryOut) { delete f.tryOut; await db.put('songs', f); } } // stays out of the list
      await save(); await draw(); toast('בוטל, חזרנו לשיר הקודם');
    }, 7000);
  };

  async function draw() {
    if (!alive) return;
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const url = (m) => { const u = URL.createObjectURL(m.blob); urls.push(u); return u; };
    const docMedia = d.media.filter((m) => m.blob).map((m) => ({ ...m, inDraft: true })).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    // ---------- not started yet
    if (!hasContent(d)) {
      const st0 = await computeStats();
      const last = st0.sessions[0];
      const dates = st0.sessions.map((x) => x.date), wk = new Date(); wk.setDate(wk.getDate() - 7);
      const streak = Math.max(streakWeeks(dates, new Date().toISOString().slice(0, 10)), streakWeeks(dates, wk.toISOString().slice(0, 10)));
      const sub = last ? `ג׳אם אחרון ${agoText(daysAgo(last.date))}${streak > 1 ? ` · <b>🔥 ${streak} שבועות ברצף</b>` : ` · ${(last.entries || []).length} שירים`}` : 'הג׳אם הראשון שלכם';
      el.innerHTML = tabs(false) + `
        <div class="jam-start">
          <div class="jam-start-logo-wrap"><img class="jam-start-logo duo" src="assets/jam-duo.webp" alt="Jam Brothers – שנינו, עם מיקרופון וגיטרה" width="597" height="720">
            <span class="js-note" aria-hidden="true">♪</span><span class="js-note" aria-hidden="true">♫</span><span class="js-note" aria-hidden="true">♪</span></div>
          <h2 class="jam-start-title">יאללה מתחילים?</h2>
          <p class="jam-start-sub">${sub}</p>
          <button class="btn primary jam-go" data-start>🎸 התחל ג׳אם</button>
          ${st0.rows.length ? `<div class="jam-quick-t">או להתחיל עם תור מוכן:</div>
          <div class="jam-quick"><button class="jq" data-quick="fav">❤️ מהמועדפים</button><button class="jq" data-quick="set">✨ סט מוכן</button><button class="jq" data-quick="rnd">🎲 אקראי</button></div>` : ''}
        </div>
        ${await hanukkahBanner()}`;
      return;
    }

    const st = await computeStats();
    const songs = new Map((await db.getAll('songs')).map((s) => [s.id, s]));
    const now = ses.now && songs.get(ses.now.songId);
    const recorded = new Set(d.media.filter((m) => m.songId).map((m) => m.songId));
    const queue = ses.queue.map((q, i) => ({ ...q, i, s: songs.get(q.songId) })).filter((x) => x.s);
    const played = ses.entries.map((e, i) => ({ ...e, i, s: songs.get(e.songId) })).filter((x) => x.s).reverse();
    const prevSearch = el.querySelector('[data-search]');
    const people = ses.people || [];
    const knownPeople = [...new Set([names.partner, ...st.sessions.flatMap((x) => x.people || [])].filter(Boolean))].filter((n) => !people.includes(n)).slice(0, 8);
    const docCounts = () => `<span class="muted small">${[['image', '📷'], ['video', '🎥'], ['audio', '🎙️']].map(([t, ic]) => { const n = docMedia.filter((m) => m.type === t).length; return n ? `${ic} ${n}` : ''; }).filter(Boolean).join(' · ')}</span>`;
    const moreSummary = () => { const bits = [people.length ? `👥 ${people.length}` : '', ses.notes.trim() ? '📝' : '']; const t = bits.filter(Boolean).join(' · '); return t ? ` <span class="muted small">${t}</span>` : ''; };

    setTopSlot(tabs(false));
    // "מילים לכולם" sits in the top bar, in place of the settings gear (hidden on this screen)
    const tbEnd = document.querySelector('.tb-end');
    if (tbEnd && !tbEnd.querySelector('.tb-live')) tbEnd.insertAdjacentHTML('afterbegin', '<button class="amber-chip tb-live" data-tb-extra aria-label="מילים לכולם">📲 <span class="tb-live-l">מילים לכולם</span></button>');
    const tbLive = document.querySelector('.tb-live'); if (tbLive) tbLive.onclick = () => openLive();
    el.innerHTML = tabs(false, true) + `

    ${now ? `<div class="card now-card ns${ses.now.paused ? '' : ' playing'}">
      <div class="row nowrap ns-top"><span class="muted small grow now-label"><span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>מנגנים עכשיו${SHOW_BY && ses.now.by ? ' · הציע/ה: ' + esc(byLabel(ses.now.by)) : ''}</span>${recorded.has(now.id) ? '<span class="badge gold">🎙️ הוקלט</span>' : ''}<button class="x now-x" data-unplay aria-label="בטל והחזר לראש התור" title="בטל והחזר לראש התור">✕</button></div>
      <div class="ns-hd"><button class="ns-art" data-spin aria-label="נגן / עצור">${songArt(now, 'lg')}</button>
        <div class="grow ns-tt"><div class="now-title" data-open="${now.id}">${esc(now.title)}</div><div class="muted" data-open="${now.id}">${esc(now.artist)}</div>
          <div class="ns-rate">${stars(now.rating || 0, `data-rate="${now.id}"`)}</div></div>
      </div>
      <div class="ns-foot"><button class="ns-info" data-open="${now.id}" aria-label="פרטי השיר">ℹ️</button><button class="btn primary ns-next" data-next>✅ לשיר הבא</button></div>
      ${queue.length ? `<div class="muted small ns-upnext">הבא בתור: <b>${esc(queue[0].s.title)}</b></div>` : ''}
    </div>

    ${queue.length ? '' : `<div class="card now-empty"><div class="now-empty-title">🎶 מה מנגנים אחר כך?</div>
      <div class="muted small" style="margin:4px 0 12px">התור ריק. הגרילו, בחרו מהגלריה או מפלייליסט, או חפשו שיר למטה ⬇️</div>
      <div class="row nowrap now-pick3"><button class="btn big grow" data-random>🎲 תגריל</button><button class="btn big grow gal-shine" data-galopen>🖼 מגלריה</button><button class="btn big grow" data-frompl>📜 מפלייליסט</button></div>
    </div>`}` : `<div class="card now-empty"><div class="now-empty-title">🎶 מה מנגנים?</div>
      ${queue.length ? `<div class="next-preview" data-open="${queue[0].s.id}">${songArt(queue[0].s, 'lg')}
          <div class="np-text"><div class="np-label">ראשון בתור</div><div class="np-title">${esc(queue[0].s.title)}</div><div class="muted np-artist">${esc(queue[0].s.artist)}</div></div>
          <button class="np-play" data-next aria-label="נגן עכשיו" title="נגן עכשיו"><svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M8 6.6v10.8a1.1 1.1 0 0 0 1.68.93l8.55-5.4a1.1 1.1 0 0 0 0-1.86L9.68 5.67A1.1 1.1 0 0 0 8 6.6z" fill="currentColor"/></svg></button></div>`
        : `<div class="muted small" style="margin:4px 0 12px">התור ריק. הגרילו, בחרו מהגלריה או מפלייליסט, או חפשו שיר למטה ⬇️</div>
      <div class="row nowrap now-pick3"><button class="btn big grow" data-random>🎲 תגריל</button><button class="btn big grow gal-shine" data-galopen>🖼 מגלריה</button><button class="btn big grow" data-frompl>📜 מפלייליסט</button></div>`}
    </div>`}

    <div class="card"><h2 class="q-hd">⏭️ הבאים בתור (${queue.length})${queue.length ? '<button type="button" class="q-add" data-addmenu aria-haspopup="menu">＋ הוסף</button>' : ''}</h2>
      <div data-search style="margin-bottom:10px"></div>
      ${queue.length ? `<div class="list queue" data-queue>${queue.map((q) => `<div class="item" data-qi="${q.i}" data-sid="${q.s.id}">
        <span class="drag" data-drag aria-label="גרירה">⠿</span>${songArt(q.s)}
        <span class="grow"><span class="t" data-open="${q.s.id}">${esc(q.s.title)}${recorded.has(q.s.id) ? ' 🎙️' : ''}</span>
          <span class="s">${esc(q.s.artist)}${q.s.sheet || q.s.chords ? ' · 📜' : ''}</span>
          ${SHOW_BY ? `<button class="by-chip ${q.by ? 'set' : ''}" data-by="${q.i}">🙋 ${esc(byLabel(q.by))}</button>` : ''}</span>
        <button class="q-play${searching(q.s.id) ? ' lsearching' : ''}" data-playq="${q.i}" aria-label="נגן עכשיו"><i class="qp-look" title="מחפש מילים…">${LS_ICON}</i><svg class="qp-ic" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 6.6v10.8a1.1 1.1 0 0 0 1.68.93l8.55-5.4a1.1 1.1 0 0 0 0-1.86L9.68 5.67A1.1 1.1 0 0 0 8 6.6z" fill="currentColor"/></svg></button>
        <button class="x" data-rmq="${q.i}" aria-label="הסר">✕</button></div>`).join('')}</div>
        <div class="muted small" style="margin-top:6px">גוררים בעזרת ⠿, או לחיצה ארוכה על שיר, כדי לשנות את הסדר</div>`
        : '<p class="muted small" style="margin:0">התור ריק. חפשו שירים למעלה (＋ מוסיף כמה ברצף).</p>'}
    </div>

    ${played.length ? `<details class="card more-details" data-playedfold ${playedOpen ? 'open' : ''}><summary>✅ ניגנו כבר (${played.length})</summary>
      <div class="list">${played.map((p) => `<div class="item">${songArt(p.s)}
        <span class="grow"><span class="t" data-open="${p.s.id}">${esc(p.s.title)}${recorded.has(p.s.id) ? ' 🎙️' : ''}</span>
          <span class="s">${esc(p.s.artist)}${p.s.sheet || p.s.chords ? ' · 📜' : ''}</span></span>
        <button class="x more-btn" data-pmore="${p.i}" aria-label="עוד פעולות" aria-haspopup="menu">⋮</button></div>`).join('')}</div></details>` : ''}

    ${docMedia.length ? `<details class="card doc-card more-details" data-docfold ${docOpen || rec.mr ? 'open' : ''}><summary>📎 תיעוד ${docCounts()}<a class="top-all" href="#/media?s=${esc(ses.id)}">לכל התיעוד ←</a></summary>` : '<div class="card doc-card"><h2>📎 תיעוד – תמונות, וידאו והקלטות</h2>'}
      <input type="file" accept="image/*" multiple data-file data-pick="image" hidden><input type="file" accept="video/*" multiple data-file data-pick="video" hidden><input type="file" accept="audio/*" multiple data-file data-pick="audio" hidden>
      ${docMedia.length ? `<div class="doc-thumbs">${docMedia.slice(0, 4).map((m, i) => tile(m, url(m), `data-di="${i}" aria-label="פתיחה"`)).join('')}</div>
      <div class="doc-sum"><span></span>
        ${rec.mr ? '<button class="btn small rec-on" data-rec>⏹️ <span data-rectime>${recFmt(recSecs())}</span></button>' : '<button class="btn primary small" data-docadd><span class="plus">+</span> הוספה</button>'}</div>`
      : `<div class="doc-acts">
        <button class="btn" data-pickbtn="image">📷 תמונה</button>
        <button class="btn" data-pickbtn="video">🎥 וידאו</button>
        <button class="btn" data-pickbtn="audio">🎵 קובץ אודיו</button>
        <button class="btn ${rec.mr ? 'rec-on' : ''}" data-rec>${rec.mr ? '⏹️ <span data-rectime>${recFmt(recSecs())}</span>' : '🎙️ הקלטה עכשיו'}</button>
      </div>
      <p class="muted small" style="margin:8px 0 0">הכל נשמר על הטלפון שלכם.</p>`}
    ${docMedia.length ? '</details>' : '</div>'}

    <details class="card more-details" data-more ${moreOpen ? 'open' : ''}><summary>📋 פרטים נוספים${moreSummary()}</summary>
      <div class="field-block"><div class="lbl">📍 איפה מנגנים?</div>
        <div class="row nowrap"><input class="input grow" data-f="location" value="${esc(ses.location)}" placeholder="אצל אסף / בים…"><button class="btn" data-geo>📍 מיקום נוכחי</button></div></div>
      <div class="field-block"><div class="lbl">👥 מי הגיע?</div>
        <div class="people">${(ses.people || []).map((n, i) => `<span class="pchip">${esc(n)}<button data-rmperson="${i}" aria-label="הסר">✕</button></span>`).join('')}
          <input class="input pinput" data-person placeholder="שם ואז Enter" enterkeyhint="done"></div>
        ${knownPeople.length ? `<div class="psugg">${knownPeople.map((n) => `<button class="fchip" data-sugg="${esc(n)}">＋ ${esc(n)}</button>`).join('')}</div>` : ''}</div>
      <div class="field-block"><div class="lbl">📝 הערות</div>
        <textarea class="input" rows="2" data-f="notes" placeholder="מה היה הכי כיף? מה לנסות בפעם הבאה?">${esc(ses.notes)}</textarea></div>
    </details>

    <div class="jam-close">
      <button class="btn primary big" data-finish>🏁 סגור ג׳אם</button>
      <p class="jam-close-note">💾 כל המידע של ה-JAM נשמר באופן אוטומטי ברקע.<br>(שמירה אחרונה: <b data-lastsave>${fmtSaved(d.savedAt)}</b>)</p>
    </div>`;

    wireTiles(el);
    if (prevSearch) el.querySelector('[data-search]').replaceWith(prevSearch);
    else songSearch(el.querySelector('[data-search]'), async (song, how = {}) => {
      if (!how.keep) { await playFromSearch(song, how.isNew); return; } // tap on the song itself: play it now (＋ = queue)
      if (!enqueue(d, song.id, 'me')) { toast(ses.now?.songId === song.id ? 'זה השיר שמנגנים עכשיו' : 'השיר כבר בתור'); return; }
      await save(); await draw();
    }, 'שם, אמן או מילים…', {
      multi: true, hintTitle: 'מה מנגנים?', hint: 'לחיצה על שיר: מנגנים אותו עכשיו והמילים נפתחות · ＋ מוסיף לתור',
      taken: () => new Set([ses.now?.songId, ...ses.queue.map((q) => q.songId)].filter(Boolean)), takenLabel: 'כבר בג׳אם',
      onRemove: async (song) => { ses.queue = ses.queue.filter((x) => x.songId !== song.id); await save(); await draw(); },
    });
    // the other way to fill the queue: browse the songs as a stack of cards (gallery.js)
    const srow = el.querySelector('[data-search] .search-field');
    if (srow && !srow.querySelector('[data-gallery]')) {
      srow.insertAdjacentHTML('beforeend', '<button type="button" class="sr-gal" data-gallery aria-label="בנה מגלריה"><span aria-hidden="true">🖼</span> גלריה</button>');
    }
    // "מה מנגנים?" with nothing playing: the same gallery from its middle button
    const galOpen = el.querySelector('[data-galopen]');
    if (galOpen) galOpen.onclick = () => srow?.querySelector('[data-gallery]')?.click();
    const galBtn = srow?.querySelector('[data-gallery]');
    if (galBtn) galBtn.onclick = async () => {
      const { openGallery } = await import('./gallery.js');
      const exclude = new Set([ses.now?.songId, ...ses.queue.map((q) => q.songId)].filter(Boolean));
      openGallery({
        exclude,
        onAdd: async (song) => { const ok = enqueue(d, song.id, 'me', true); if (ok) await save(); return ok; },
        onUndo: async (song) => { ses.queue = ses.queue.filter((x) => x.songId !== song.id); await save(); },
        onDone: async (n) => { await draw(); if (n) toast(`${n} ${n === 1 ? 'שיר נוסף' : 'שירים נוספו'} לתור ✅`); },
      });
    };
    el.querySelector('[data-more]').addEventListener('toggle', (ev) => { moreOpen = ev.target.open; });
    el.querySelector('[data-docfold]')?.addEventListener('toggle', (ev) => { docOpen = ev.target.open; });
    el.querySelector('[data-playedfold]')?.addEventListener('toggle', (ev) => { playedOpen = ev.target.open; }); // played songs start folded
    setupDrag(el.querySelector('[data-queue]'));
    const nowCard = el.querySelector('.now-card');
    if (nowCard) {
      // v5's colours: the cover itself, blurred and saturated, fills the card behind a dark veil (see .now-card.ns.cg)
      if (now.artwork) { nowCard.style.setProperty('--cover', `url('${artSize(now.artwork, 300)}')`); nowCard.classList.add('cg'); }
      if (now.artwork) coverTint(artSize(now.artwork, 300)).then((c) => { if (c) { nowCard.style.setProperty('--spot', glowOf(c)); nowCard.style.setProperty('--tint', c); if (glowFor !== now.id) { glowFor = now.id; nowCard.classList.add('spot-in'); } } });
      fitViz(nowCard, '.ns-rate'); startViz(); // the faint equalizer along the card's bottom, moving while the song plays
    }
  }

  // Drag to reorder: the row lifts and follows the finger, the others glide aside to open a gap,
  // and on release the row settles into its new slot. Starts from the ⠿ handle (wide touch zone) at once,
  // or from a long press anywhere else on the row (held still ~0.4s; moving earlier scrolls as usual).
  function setupDrag(list) {
    if (!list) return;
    let dragging = false, swallowClick = false;
    // once a long-press drag runs, keep iPhone from turning the finger's move into a scroll
    list.addEventListener('touchmove', (e) => { if (dragging) e.preventDefault(); }, { passive: false });
    list.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-qi]')) e.preventDefault(); });
    list.addEventListener('click', (e) => { if (swallowClick) { swallowClick = false; e.stopPropagation(); e.preventDefault(); } }, true);
    list.addEventListener('pointerdown', (e) => {
      const item = e.target.closest('[data-qi]'); if (!item || dragging) return;
      if (e.target.closest('[data-drag]')) { e.preventDefault(); begin(item, e); return; }
      if (e.target.closest('button, a, input') || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const x0 = e.clientX, y0 = e.clientY, id = e.pointerId;
      item.classList.add('pressing');
      const cancel = () => { clearTimeout(timer); item.classList.remove('pressing'); window.removeEventListener('pointermove', watch); window.removeEventListener('pointerup', cancel); window.removeEventListener('pointercancel', cancel); };
      const watch = (ev) => { if (ev.pointerId === id && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) cancel(); };
      const timer = setTimeout(() => { cancel(); swallowClick = true; begin(item, { clientY: y0 }); }, 420);
      window.addEventListener('pointermove', watch); window.addEventListener('pointerup', cancel); window.addEventListener('pointercancel', cancel);
    });

    function begin(item, e) {
      dragging = true;
      const rows = [...list.querySelectorAll('[data-qi]')];
      const from = rows.indexOf(item);
      const rects = rows.map((r) => r.getBoundingClientRect());
      const step = rows.length > 1 ? rects[1].top - rects[0].top : rects[0].height;
      const centers = rects.map((r) => r.top + r.height / 2);
      const startY = e.clientY, startScroll = getY();
      let y = e.clientY, target = from, raf = 0, done = false;
      list.classList.add('is-dragging');
      item.classList.add('dragging');
      navigator.vibrate?.(12);
      const layout = () => {
        const dy = y - startY + (getY() - startScroll);
        const minDy = rects[0].top - rects[from].top, maxDy = rects[rows.length - 1].top - rects[from].top;
        const cdy = Math.max(minDy - 12, Math.min(maxDy + 12, dy));
        item.style.transform = `translateY(${cdy}px) scale(1.04) rotate(-.6deg)`;
        const c = centers[from] + cdy;
        let t = 0;
        rows.forEach((r, j) => { if (j !== from && centers[j] < c) t++; });
        if (t !== target) { target = t; navigator.vibrate?.(8); }
        rows.forEach((r, j) => {
          if (j === from) return;
          const shift = from < target && j > from && j <= target ? -step : target < from && j >= target && j < from ? step : 0;
          r.style.transform = shift ? `translateY(${shift}px)` : '';
        });
      };
      const autoScroll = () => {
        if (done) return;
        const bottomEdge = window.innerHeight - 150, v = y < 90 ? -(90 - y) / 6 : y > bottomEdge ? (y - bottomEdge) / 6 : 0;
        if (v) { scrollByY(v); layout(); }
        raf = requestAnimationFrame(autoScroll);
      };
      raf = requestAnimationFrame(autoScroll);
      const move = (ev) => { ev.preventDefault(); y = ev.clientY; layout(); };
      const up = () => {
        done = true; dragging = false; cancelAnimationFrame(raf);
        setTimeout(() => { swallowClick = false; }, 400);
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        // settle into the slot
        item.classList.remove('dragging'); item.classList.add('settling');
        item.style.transform = `translateY(${(target - from) * step}px)`;
        setTimeout(async () => {
          list.classList.remove('is-dragging');
          if (target !== from) {
            const order = rows.filter((r) => r !== item); order.splice(target, 0, item);
            const old = ses.queue.slice(), shown = new Set(rows.map((r) => +r.dataset.qi));
            ses.queue = [...order.map((r) => old[+r.dataset.qi]), ...old.filter((x, i) => !shown.has(i))];
            navigator.vibrate?.(20);
            await save();
          }
          await draw();
          if (target !== from) el.querySelector(`[data-queue] [data-qi="${target}"]`)?.classList.add('dropped');
        }, 220);
      };
      window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }
  }

  async function addPerson(name) {
    name = (name || '').trim().replace(/,$/, '').trim();
    if (!name) return;
    ses.people = ses.people || [];
    if (!ses.people.includes(name)) ses.people.push(name);
    await save(); await draw();
    el.querySelector('[data-person]')?.focus({ preventScroll: true });
  }
  async function addLocation(btn) {
    if (!navigator.geolocation) { toast('אין גישה למיקום במכשיר הזה'); return; }
    btn.disabled = true; btn.textContent = '⏳ מאתר…';
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude: lat, longitude: lon } = pos.coords;
      ses.geo = { lat, lon };
      let place = '';
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&accept-language=he&lat=${lat}&lon=${lon}`);
        const j = await r.json();
        const a = j.address || {};
        place = [a.road || a.neighbourhood || a.suburb, a.city || a.town || a.village].filter(Boolean).join(', ') || j.name || '';
      } catch { /* offline – keep coordinates */ }
      ses.location = place || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
      await save(); toast('📍 המיקום נוסף'); draw();
    }, () => { btn.disabled = false; btn.textContent = '📍 מיקום נוכחי'; toast('לא הצלחנו לאתר מיקום – אפשר לכתוב ידנית'); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
  }

  el.onkeydown = (e) => {
    if (e.target.matches('[data-person]') && (e.key === 'Enter' || e.key === ',')) { e.preventDefault(); addPerson(e.target.value); }
  };
  el.onfocusout = (e) => { if (e.target.matches?.('[data-person]') && e.target.value.trim()) addPerson(e.target.value); };
  el.oninput = (e) => { const f = e.target.dataset.f; if (f) { ses[f] = e.target.value; clearTimeout(el._t); el._t = setTimeout(() => { el._t = null; save(); }, 400); } };
  el.onchange = async (e) => {
    if (!e.target.matches('[data-file]')) return;
    for (const f of e.target.files) {
      const type = f.type.split('/')[0];
      d.media.push({ id: db.uid(), sessionId: ses.id, type: ['image', 'video', 'audio'].includes(type) ? type : 'file', name: f.name, mime: f.type, size: f.size, blob: f, createdAt: new Date().toISOString() });
    }
    await save(); toast('נוסף לתיעוד 📎'); draw();
  };
  el.onclick = async (e) => {
    const t = e.target;
    const q = (sel) => t.closest(sel);
    const star = q('[data-star]');
    if (star && star.closest('[data-rate]')) {
      const id = star.closest('[data-rate]').dataset.rate, v = +star.dataset.star;
      const s = await db.get('songs', id);
      s.rating = s.rating === v ? 0 : v;
      await db.put('songs', s);
      el.querySelectorAll(`[data-rate="${id}"] button`).forEach((b) => b.classList.toggle('on', +b.dataset.star <= s.rating));
      return;
    }
    if (q('[data-start]')) {
      if (busy) return; busy = true;
      startJam(d); await save();
      await jamShow({ view: el });
      await draw(); setY(0); showIn(el); busy = false;
      // right after the fireworks: the usual draw picks the first song of the night
      if (!ses.queue.length && !ses.now) setTimeout(() => { if (el.isConnected && !ses.now) randomPick(true); }, 650);
      return;
    }
    if (q('[data-hk-x]')) { const b = q('.hk'); b.classList.add('bye'); await hideHanukkah(); setTimeout(() => b.remove(), 300); return; }
    if (q('[data-hk-add]')) {
      const b = q('[data-hk-add]'); b.disabled = true;
      await saveHanukkahPlaylist();
      const a = document.createElement('a'); a.className = 'btn hk-add done'; a.href = '#/songs?tab=pl'; a.textContent = '✓ בפלייליסטים';
      b.replaceWith(a); toast('פלייליסט החנוכה נוסף לפלייליסטים שלך 🕎'); return;
    }
    if (q('[data-hk-jam]')) {
      if (busy) return; busy = true;
      const ids = await hanukkahSongIds();
      startJam(d); ids.forEach((id) => enqueue(d, id, '', true)); await save();
      await jamShow({ view: el, from: q('[data-hk-jam]'), count: ids.length, sub: `ג׳אם חנוכה · ${ids.length} שירים בתור 🕎` });
      await draw(); setY(0); showIn(el); busy = false; return;
    }
    if (q('[data-quick]')) {
      const kind = q('[data-quick]').dataset.quick, st = await computeStats();
      const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
      const ids = kind === 'set' ? pickNextSet(st, 8)
        : shuffle(st.rows.filter((r) => kind === 'rnd' || r.song.favorite)).slice(0, 8).map((r) => r.song.id);
      if (!ids.length) { toast(kind === 'fav' ? 'עוד אין מועדפים. סמנו ❤️ על שירים שאתם אוהבים' : 'הוסיפו קודם כמה שירים'); return; }
      if (busy) return; busy = true;
      startJam(d); ids.forEach((id) => enqueue(d, id, '', true)); await save();
      const label = { fav: 'מהמועדפים', set: 'מהסט המוכן', rnd: 'אקראיים' }[kind];
      await jamShow({ view: el, from: q('[data-quick]'), count: ids.length, sub: `${ids.length} שירים ${label} בתור` });
      await draw(); setY(0); showIn(el); busy = false; return;
    }
    if (q('[data-geo]')) return addLocation(q('[data-geo]'));
    if (q('[data-rmperson]')) { ses.people.splice(+q('[data-rmperson]').dataset.rmperson, 1); await save(); return draw(); }
    if (q('[data-sugg]')) return addPerson(q('[data-sugg]').dataset.sugg);
    if (q('[data-next]')) {
      if (swapping) return;
      swapping = true;
      if (rec.mr) stopRec();
      navigator.vibrate?.(30);
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      // fade the current song out (the equalizer freezes for a beat) …
      const oldCard = el.querySelector('.now-card');
      if (oldCard && !reduce) { oldCard.classList.add('eq-hold', 'swap-out'); await new Promise((r) => setTimeout(r, 220)); }
      finishCurrent(d); await save();
      await draw();
      // … and the next one in, then let the equalizer play again
      const card = el.querySelector('.now-card');
      if (card && !reduce) {
        card.classList.add('eq-hold', 'swap-in', 'cg-in');
        setTimeout(() => card.classList.remove('swap-in'), 400);
        setTimeout(() => card.classList.remove('cg-in'), 750);
        setTimeout(() => card.classList.remove('eq-hold'), 650);
      }
      swapping = false;
      setY(0, true); return;
    }
    if (q('[data-lyrics]')) { await openLyrics(q('[data-lyrics]').dataset.lyrics); return; }
    if (q('[data-by]')) {
      const i = +q('[data-by]').dataset.by;
      ses.queue[i].by = BY[(BY.indexOf(ses.queue[i].by || '') + 1) % BY.length];
      await save(); q('[data-by]').textContent = '🙋 ' + byLabel(ses.queue[i].by); q('[data-by]').classList.toggle('set', !!ses.queue[i].by); return;
    }
    if (q('[data-spin]') && ses.now) {
      const card = q('[data-spin]').closest('.now-card'), on = !card.classList.contains('playing');
      spin(card, on); ses.now.paused = !on; navigator.vibrate?.(15); await save(); return;
    }
    // a tap on the card's equalizer strip (not on a button in it) pauses / resumes, like a tap on the cover
    if (ses.now && q('.now-card') && !q('button, a, input, [data-open], [data-rate]')) {
      const card = q('.now-card'), v = card.querySelector('.now-viz'), r = v?.getBoundingClientRect();
      if (r && e.clientY >= r.top && e.clientY <= r.bottom) {
        const on = !card.classList.contains('playing');
        spin(card, on); ses.now.paused = !on; navigator.vibrate?.(15); await save(); return;
      }
    }
    if (q('[data-open]')) { const o = q('[data-open]'), card = o.closest('.now-card'); return openSong(o.dataset.open, card ? { from: card, tab: q('[data-nowtab]')?.dataset.nowtab } : {}); }
    if (q('[data-fav]')) { const b = q('[data-fav]'); const s = await db.get('songs', b.dataset.fav); s.favorite = !s.favorite; await db.put('songs', s); b.classList.toggle('on', s.favorite); return; }
    if (q('[data-playq]')) { const it = ses.queue[+q('[data-playq]').dataset.playq]; if (rec.mr) stopRec(); playNow(d, it.songId, it.by); await save(); await draw(); setY(0, true); return; }
    if (q('[data-unplay]')) {
      if (!ses.now) return;
      if (rec.mr) stopRec();
      const t = (await db.get('songs', ses.now.songId))?.title || 'השיר';
      ses.queue.unshift({ songId: ses.now.songId, by: ses.now.by || '' });
      ses.now = null;
      await save(); await draw(); toast(`"${t}" חזר לראש התור`); return;
    }
    if (q('[data-rmq]')) { ses.queue.splice(+q('[data-rmq]').dataset.rmq, 1); await save(); return draw(); }
    if (q('[data-pmore]')) { e.stopPropagation(); return playedMenu(q('[data-pmore]')); }
    if (q('[data-addmenu]')) { e.stopPropagation(); return addMenu(q('[data-addmenu]')); }
    if (q('[data-pickbtn]')) { el.querySelector(`[data-pick="${q('[data-pickbtn]').dataset.pickbtn}"]`)?.click(); return; }
    if (q('[data-di]')) {
      const list = d.media.filter((m) => m.blob).map((m) => ({ ...m, inDraft: true })).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      openViewer(list, +q('[data-di]').dataset.di, { labels: await jamLabels(), changed: async () => { d.media = (await loadDraft())?.media || []; if (alive) draw(); } });
      return;
    }
    if (q('[data-docadd]')) {
      // the app's sheet with the same four actions
      modal(`<h2>הוספה לתיעוד</h2><div class="doc-acts">
        <button class="btn" data-sp="image">📷 תמונה</button><button class="btn" data-sp="video">🎥 וידאו</button>
        <button class="btn" data-sp="audio">🎵 קובץ אודיו</button><button class="btn primary" data-sp="rec">🎙️ הקלטה עכשיו</button></div>`, (m, close) => {
        m.onclick = (ev) => {
          const b = ev.target.closest('[data-sp]'); if (!b) return;
          const k = b.dataset.sp; close();
          if (k === 'rec') startRec(); else el.querySelector(`[data-pick="${k}"]`)?.click();
        };
      });
      return;
    }
    if (q('[data-random]')) return randomPick();
    if (q('[data-frompl]')) return fromPlaylist();
    if (q('[data-live]')) return openLive();
    if (q('[data-rec]')) return rec.mr ? bgStop() : startRec();
    if (q('[data-finish]')) {
      if (rec.mr) { toast('עצרו קודם את ההקלטה 🎙️'); return; }
      const nothing = !ses.now && !ses.entries.length && !d.media.length;
      const n = ses.entries.length + (ses.now ? 1 : 0);
      if (nothing) {
        if (!(await confirmDialog('עוד לא ניגנתם אף שיר, אז אין מה לשמור. לסגור את הג׳אם?', 'כן, לסגור'))) return;
        clearTimeout(el._t); closed = true; await discardDraft(); toast('הג׳אם נסגר'); refresh();
        return;
      }
      // a jam that's been open only a few minutes (trying the app out) can be closed without saving it
      const mins = ses.startedAt ? Math.floor((Date.now() - new Date(ses.startedAt)) / 60e3) : 0;
      if (ses.startedAt && mins < SHORT_MIN) {
        const songsTxt = n === 1 ? 'השיר שניגנתם' : `${n} השירים שניגנתם`;
        const pick = await new Promise((res) => {
          let v = null;
          modal(`<h2>לסגור את הג׳אם?</h2><p>הג׳אם פתוח רק ${mins < 1 ? 'פחות מדקה' : mins === 1 ? 'דקה' : `${mins} דקות`}. לשמור את ${songsTxt} ב"ג׳אמים קודמים"?${d.media.length ? ` <b>בלי שמירה יימחק גם התיעוד (${d.media.length}).</b>` : ''}</p>
            <button class="btn primary block" data-v="save">🏁 לסגור ולשמור</button>
            <button class="btn danger block" data-v="drop" style="margin-top:8px">לסגור בלי לשמור</button>
            <button class="btn ghost block" data-v="" style="margin-top:8px">ביטול</button>`,
          (m, close) => { m.onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) { v = b.dataset.v || null; close(); } }; }, () => res(v));
        });
        if (!pick) return;
        if (pick === 'drop') { clearTimeout(el._t); closed = true; await discardDraft(); toast('הג׳אם נסגר בלי שמירה'); refresh(); return; }
      } else if (!(await confirmDialog(`לסגור את הג׳אם? ${n === 1 ? 'השיר שניגנתם יישמר' : `כל ${n} השירים שניגנתם יישמרו`} ב"ג׳אמים קודמים".`, '🏁 כן, לסגור'))) return;
      clearTimeout(el._t); el._t = null;
      const expected = n;
      closed = true;
      let id;
      try {
        id = await commitDraft(d);
      } catch (err) {
        // something went wrong: keep the draft so nothing is lost
        closed = false; await saveDraft(d);
        toast('⚠️ השמירה לא הושלמה. הג׳אם עדיין פתוח, נסו שוב');
        draw(); return;
      }
      toast(`הג׳אם נשמר ✅ (${expected} שירים)`); location.hash = '#/jam?tab=past&saved=' + id;
      setTimeout(() => wrapped(id), 150);
      return;
    }
  };

  // "⋮" on a played song: back to the queue, or delete
  let menu = null;
  const closeMenu = () => { menu?.remove(); menu = null; document.removeEventListener('pointerdown', outside, true); };
  const outside = (ev) => { if (menu && !menu.contains(ev.target) && !ev.target.closest('[data-pmore], [data-addmenu]')) closeMenu(); };
  // "＋ הוסף" beside "הבאים בתור": the three ways to add songs, once the queue has songs
  function addMenu(btn) {
    const wasOpen = menu?.dataset.i === 'add';
    closeMenu();
    if (wasOpen) return;
    menu = document.createElement('div');
    menu.className = 'pop-menu'; menu.setAttribute('role', 'menu'); menu.dataset.i = 'add';
    menu.innerHTML = '<button role="menuitem" data-aact="random">🎲 תגריל</button><button role="menuitem" data-aact="gal">🖼 מגלריה</button><button role="menuitem" data-aact="pl">📜 מפלייליסט</button>';
    document.getElementById('scroller').appendChild(menu);
    const r = btn.getBoundingClientRect(), mh = menu.offsetHeight, mw = menu.offsetWidth;
    const top = r.bottom + 6 + mh > window.innerHeight - 80 ? r.top - mh - 6 : r.bottom + 6;
    menu.style.top = `${Math.max(8, top) + getY()}px`;
    // hangs from the button's start (right) edge and grows to the left; the button sits at the row's far left,
    // so when that would leave the screen it aligns to the button's left edge instead
    menu.style.left = `${r.right - mw >= 8 ? r.right - mw : Math.max(8, Math.min(r.left, window.innerWidth - mw - 8))}px`;
    document.addEventListener('pointerdown', outside, true);
    menu.onclick = (ev) => {
      const b = ev.target.closest('[data-aact]'); if (!b) return;
      closeMenu();
      const k = b.dataset.aact;
      if (k === 'random') randomPick(); else if (k === 'pl') fromPlaylist();
      else el.querySelector('[data-search] [data-gallery]')?.click();
    };
  }
  function playedMenu(btn) {
    const i = +btn.dataset.pmore;
    const wasOpen = menu?.dataset.i === String(i);
    closeMenu();
    if (wasOpen) return;
    menu = document.createElement('div');
    menu.className = 'pop-menu'; menu.setAttribute('role', 'menu'); menu.dataset.i = i;
    menu.innerHTML = `<button role="menuitem" data-pact="requeue">↩️ תחזיר לרשימת הבאים בתור</button><button role="menuitem" class="danger" data-pact="del">🗑️ למחוק</button>`;
    document.getElementById('scroller').appendChild(menu); // absolute inside the scroll area: scrolls along with the page
    const r = btn.getBoundingClientRect(), mh = menu.offsetHeight;
    const top = r.bottom + 6 + mh > window.innerHeight - 80 ? r.top - mh - 6 : r.bottom + 6;
    menu.style.top = `${Math.max(8, top) + getY()}px`;
    menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8))}px`;
    document.addEventListener('pointerdown', outside, true);
    menu.onclick = async (ev) => {
      const b = ev.target.closest('[data-pact]'); if (!b) return;
      const entry = ses.entries[i]; closeMenu();
      if (!entry) return;
      ses.entries.splice(i, 1);
      if (b.dataset.pact === 'requeue') {
        if (!ses.queue.some((x) => x.songId === entry.songId) && ses.now?.songId !== entry.songId) ses.queue.unshift({ songId: entry.songId, by: entry.by || '' });
        toast('חזר לראש התור ↩️');
      } else toast('נמחק מהרשימה');
      await save(); draw();
    };
  }

  async function randomPick(first = false) {
    const st = await computeStats();
    const busy = new Set([...ses.entries.map((e) => e.songId), ...ses.queue.map((x) => x.songId), ses.now?.songId]);
    const pool = st.rows.filter((r) => !busy.has(r.song.id));
    const hintSearch = () => el.querySelector('[data-search]')?.classList.add('glow3');
    if (first) {
      if (!pool.length) { hintSearch(); return; }
      spinPick(pool, {
        title: '🎸 השיר הראשון של הערב',
        note: 'מגרילים עם עדיפות לשירים עם יותר כוכבים, מועדפים, שירים עם מילים ושירים שמזמן לא ניגנתם.',
        actions: () => '<button class="btn primary big" data-go="now" style="flex-basis:100%">▶ מתחילים בזה</button><button class="btn grow" data-go="again">🎲 הגרל שוב</button><button class="btn ghost grow" data-go="self">אבחר בעצמי</button>',
        onAction: async (go, r, close) => {
          if (go === 'self') { close(); hintSearch(); return; }
          playNow(d, r.song.id, ''); await save(); close(); toast('מנגנים! 🎶'); draw();
          setY(0, true);
        },
      });
      return;
    }
    spinPick(pool, {
      empty: 'אין עוד שירים להגריל – הוסיפו שירים לרפרטואר',
      note: 'שירים עם יותר כוכבים מקבלים עדיפות, וגם מועדפים, שירים עם מילים ושירים שמזמן לא ניגנתם. מה שכבר ניגנתם הערב או שנמצא בתור לא יוגרל.',
      actions: () => '<button class="btn primary big" data-go="now" style="flex-basis:100%">▶ מנגנים עכשיו</button><button class="btn grow" data-go="queue"><span class="plus">+</span> לראש התור</button><button class="btn grow" data-go="again">🎲 הגרל שוב</button>',
      onAction: async (go, r, close) => {
        if (go === 'now') { if (rec.mr) stopRec(); playNow(d, r.song.id, ''); }
        else if (!ses.queue.some((x) => x.songId === r.song.id)) ses.queue.unshift({ songId: r.song.id, by: '' }); // a drawn song goes to the top of the queue
        await save(); close(); toast(go === 'now' ? 'מנגנים! 🎶' : 'נוסף לראש התור ⬆️'); draw();
        if (go === 'now') setY(0, true);
      },
    });
  }

  async function fromPlaylist() {
    const pls = await db.getAll('playlists');
    if (!pls.length) { toast('אין עדיין פלייליסטים'); return; }
    modal(`<h2>📜 הוספת פלייליסט לתור</h2><div class="list">${pls.map((p) => `<button class="item" data-pl="${p.id}" style="width:100%;text-align:start"><span class="art">${p.forNext ? '📌' : '📜'}</span><span class="grow"><span class="t">${esc(p.name)}</span><span class="s">${p.songIds.length} שירים</span></span></button>`).join('')}</div>`, (m, close) => {
      m.onclick = async (e) => {
        const b = e.target.closest('[data-pl]'); if (!b) return;
        const p = pls.find((x) => x.id === b.dataset.pl);
        const played = new Set(ses.entries.map((x) => x.songId));
        let n = 0;
        for (const id of p.songIds) if (!played.has(id) && enqueue(d, id, '', true)) n++;
        await save(); close(); toast(`${n} שירים נוספו לתור`); draw();
      };
    });
  }

  // "מילים לכולם": a QR + link; whoever opens it sees the lyrics of the song being played, live
  async function openLive() {
    let link;
    try { link = await startLive(d, save); } catch { toast('אין חיבור לאינטרנט כרגע'); return; }
    draw();
    modal(`<h2>📲 מילים לכולם</h2>
      <p class="small" style="margin-top:0">כל מי שסורק רואה בטלפון שלו את המילים והאקורדים של השיר שמנגנים עכשיו ואת הבאים בתור, ועובר לבד לשיר הבא. בלי התקנה.</p>
      <div class="live-qr">${qrSvg(link)}</div>
      <div class="live-link">${esc(link)}</div>
      <div class="row nowrap"><button class="btn primary grow" data-lshare>🔗 שליחת הקישור</button><button class="btn" data-lresend aria-label="שלח שוב את השיר הנוכחי" title="שלח שוב">↻</button></div>
      <p class="muted small" style="margin-bottom:0">הקישור פעיל עד שסוגרים את הג׳אם. השירים עוברים דרך שירות ציבורי חינמי (ntfy.sh) עם קוד אקראי, כך שרק מי שקיבל את הקישור רואה אותם.</p>
      <button class="btn block" data-close style="margin-top:12px">סגור</button>`, (m, close) => {
      m.querySelector('[data-close]').onclick = close;
      m.querySelector('[data-lresend]').onclick = async () => { await resendLive(); toast('נשלח שוב ✓'); };
      m.querySelector('[data-lshare]').onclick = async () => {
        try {
          if (navigator.share) { await navigator.share({ title: 'מילים לג׳אם', text: '🎸 המילים של מה שמנגנים עכשיו:', url: link }); return; }
          await navigator.clipboard.writeText(link); toast('הקישור הועתק 🔗');
        } catch (err) { if (err?.name !== 'AbortError') toast('סמנו את הקישור והעתיקו'); }
      };
    });
  }

  async function startRec() {
    const song = (ses.now?.songId && await db.get('songs', ses.now.songId)) || { id: null, title: 'הקלטה מהג׳אם' };
    if (await bgStart(song)) await draw();
  }
  // a new song starts: stop the take of the song that was playing (a take of another song keeps going)
  function stopRec() { const r = recording(); if (r && (r.song.id || null) === (ses.now?.songId || null)) bgStop(); }
  const offRec = onRec((ev) => {
    if (ev.type === 'saved' && ev.item?.sessionId === ses.id && !d.media.some((x) => x.id === ev.item.id)) d.media.push(ev.item);
    if (alive && (ev.type === 'start' || ev.type === 'stop')) draw();
  });

  await draw();
  // the queue's play circles follow the lyrics search
  const offLj = onLyricsJob((j) => {
    el.querySelectorAll('[data-queue] [data-sid]').forEach((r) => r.querySelector('.q-play')?.classList.toggle('lsearching', searching(r.dataset.sid)));
  });
  return () => { alive = false; offLj(); closeMenu(); clearInterval(tick); offRec(); if (el._t) { clearTimeout(el._t); el._t = null; save(); } urls.forEach((u) => URL.revokeObjectURL(u)); };
}

/** Read-only view of a shared queue link (#/shared?d=...). */
export async function renderShared(el, _p, query) {
  let data;
  try {
    const b = (query.get('d') || '').replace(/-/g, '+').replace(/_/g, '/');
    data = JSON.parse(decodeURIComponent(escape(atob(b))));
  } catch { el.innerHTML = '<div class="card empty"><span class="big">🔗</span>הקישור לא תקין</div>'; return; }
  el.innerHTML = `<div class="card center"><span class="big">🎸</span><h2 style="justify-content:center">התור של הג׳אם</h2><div class="muted small">${data.d ? fmtDate(data.d) : ''} · תמונת מצב לצפייה</div></div>
    ${data.n ? `<div class="card now-card"><div class="muted small">🎶 מנגנים עכשיו</div><div class="now-title">${esc(data.n[0])}</div><div class="muted">${esc(data.n[1])}</div></div>` : ''}
    <div class="card"><h2>⏭️ הבאים בתור (${data.q.length})</h2><div class="list">${data.q.map((x, i) => `<div class="item"><span class="art">${i + 1}</span><span class="grow"><span class="t">${esc(x[0])}</span><span class="s">${esc(x[1])}</span></span></div>`).join('') || '<p class="muted">התור ריק</p>'}</div></div>`;
}
