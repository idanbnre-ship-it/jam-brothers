// "🔴 ג׳אם" – the screen for DURING the meeting: what's playing now, what's next, add / random / lyrics / mashup / record,
// and one button at the end to save the whole session.
import * as db from '../db.js';
import { computeStats, weightedPick, toggleFavorite } from '../store.js';
import { loadDraft, saveDraft, commitDraft, discardDraft, hasContent } from '../jamdraft.js';
import { esc, songArt, stars, songSearch, toast, confirmDialog, fmtDate, refresh } from '../ui.js';
import { openSong, playMode } from './song.js';

export async function renderJam(el) {
  const d = await loadDraft();
  const ses = d.ses;
  let alive = true, tick = null;
  const rec = { mr: null, stream: null, t0: 0 };
  const urls = [];

  const elapsed = () => {
    if (!ses.startedAt) return '';
    const m = Math.floor((Date.now() - new Date(ses.startedAt)) / 60000);
    return m < 60 ? `${m} דק׳` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} שע׳`;
  };

  async function draw() {
    if (!alive) return;
    const st = await computeStats();
    const songs = new Map(st.songs.map((s) => [s.id, s]));
    const played = new Set(ses.entries.map((e) => e.songId));
    const nowE = ses.entries[ses.entries.length - 1];
    const now = nowE && songs.get(nowE.songId);
    const next = st.playlists.find((p) => p.forNext);
    const upNext = next ? next.songIds.filter((id) => !played.has(id)).map((id) => songs.get(id)).filter(Boolean) : [];
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const url = (m) => { const u = URL.createObjectURL(m.blob); urls.push(u); return u; };

    el.innerHTML = `
    <div class="jam-head">
      <div><span class="live-dot"></span><b>${ses.entries.length ? 'ג׳אם בעיצומו' : 'ג׳אם חדש'}</b>
        <span class="muted small"> · ${fmtDate(ses.date, false)}${ses.startedAt ? ' · ' + elapsed() : ''}</span></div>
      <input class="input jam-loc" data-f="location" value="${esc(ses.location)}" placeholder="📍 איפה מנגנים?">
    </div>

    ${now ? `<div class="card now-card">
      <div class="muted small" style="margin-bottom:6px">🎶 מנגנים עכשיו</div>
      <div class="row nowrap">${songArt(now, 'lg')}
        <div class="grow" style="min-width:0"><div class="now-title" data-open="${now.id}">${esc(now.title)}</div><div class="muted">${esc(now.artist)}</div>
        <div style="margin-top:4px">${stars(nowE.blend || 0, `data-blend="${ses.entries.length - 1}"`)} <span class="muted small">שילוב קולות</span></div></div>
        <button class="fav ${now.favorite ? 'on' : ''}" data-fav="${now.id}" aria-label="מועדף" style="font-size:1.5rem">❤️</button>
      </div>
      <div class="jam-actions3">
        <button class="btn" data-lyrics="${now.id}">📜 מילים</button>
        <a class="btn" href="#/mashup?song=${now.id}">🎧 מאשאפ</a>
        <button class="btn" data-open="${now.id}">ℹ️ השיר</button>
      </div>
    </div>` : `<div class="card center"><div class="empty" style="padding:8px"><span class="big">🎸🎤</span><b>מה מנגנים ראשון?</b><br>חפשו שיר, הגרילו, או בחרו מהרשימה למפגש.</div></div>`}

    <div class="jam-actions">
      <button class="btn big" data-toggle-search>➕ שיר</button>
      <button class="btn big" data-random>🎲 הגרל הבא</button>
      <button class="btn big ${rec.mr ? 'rec-on' : ''}" data-rec>${rec.mr ? '⏹️ <span data-rectime>0:00</span>' : '🎙️ הקלטה'}</button>
      <label class="btn big">📷 תמונה<input type="file" accept="image/*,video/*" multiple data-file hidden></label>
    </div>
    <div data-search class="card" hidden style="padding:12px"></div>

    ${upNext.length ? `<div class="card"><h2>⏭️ הבא בתור<span class="spacer"></span><a class="small" href="#/playlist/${next.id}">${esc(next.name)}</a></h2>
      <div class="list">${upNext.slice(0, 6).map((s) => `<div class="item">${songArt(s)}<span class="grow" data-open="${s.id}"><span class="t">${esc(s.title)}</span><span class="s">${esc(s.artist)}${s.sheet ? ' · 📜' : ''}</span></span><button class="btn small" data-playnow="${s.id}">▶ מנגנים</button></div>`).join('')}</div>
      ${upNext.length > 6 ? `<div class="muted small" style="margin-top:6px">ועוד ${upNext.length - 6}…</div>` : ''}</div>` : ''}

    ${ses.entries.length ? `<div class="card"><h2>✅ ניגנו היום (${ses.entries.length})</h2>
      <div class="list">${ses.entries.map((e, i) => ({ e, i, s: songs.get(e.songId) })).filter((x) => x.s).reverse().map(({ e, i, s }) => `<div class="item">${songArt(s)}
        <span class="grow"><span class="t" data-open="${s.id}">${esc(s.title)}</span>${stars(e.blend || 0, `data-blend="${i}"`)}</span>
        <button class="x" data-rm="${i}" aria-label="הסר">✕</button></div>`).join('')}</div></div>` : ''}

    ${d.media.length ? `<div class="card"><h2>📎 תיעוד (${d.media.length})</h2><div class="media-grid">${d.media.map((m) => `<div class="media ${m.type}">
      ${m.type === 'image' ? `<img src="${url(m)}" alt="">` : m.type === 'video' ? `<video src="${url(m)}" controls playsinline preload="metadata"></video>` : `<div class="cap">🎙️ ${esc(m.name)}</div><audio src="${url(m)}" controls preload="metadata"></audio>`}
      <button class="x" data-rmmedia="${m.id}" aria-label="מחק">✕</button></div>`).join('')}</div></div>` : ''}

    <details class="card"><summary>📝 הערות למפגש</summary>
      <textarea class="input" rows="2" data-f="notes" style="margin-top:8px" placeholder="מה היה הכי כיף? מה לנסות בפעם הבאה?">${esc(ses.notes)}</textarea></details>

    ${hasContent(d) ? `<div class="save-bar"><button class="btn primary big grow" data-finish>🏁 סיום ושמירת הג׳אם</button><button class="btn big" data-discard>ביטול</button></div>` : ''}`;

    songSearch(el.querySelector('[data-search]'), (song) => addSong(song.id), 'מה מנגנים עכשיו?');
  }

  const save = () => saveDraft(d);
  async function addSong(id) {
    ses.entries.push({ songId: id, blend: 0, at: new Date().toISOString() });
    await save();
    navigator.vibrate?.(30);
    await draw();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  el.oninput = (e) => { const f = e.target.dataset.f; if (f) { ses[f] = e.target.value; clearTimeout(el._t); el._t = setTimeout(save, 400); } };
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
    const star = t.closest('[data-star]');
    if (star) {
      const i = +star.closest('[data-blend]').dataset.blend, v = +star.dataset.star;
      ses.entries[i].blend = ses.entries[i].blend === v ? 0 : v;
      await save();
      el.querySelectorAll(`[data-blend="${i}"] button`).forEach((b) => b.classList.toggle('on', +b.dataset.star <= ses.entries[i].blend));
      return;
    }
    const q = (sel) => t.closest(sel);
    if (q('[data-toggle-search]')) { const box = el.querySelector('[data-search]'); box.hidden = !box.hidden; if (!box.hidden) box.querySelector('input').focus(); return; }
    if (q('[data-playnow]')) return addSong(q('[data-playnow]').dataset.playnow);
    if (q('[data-lyrics]')) { const s = await db.get('songs', q('[data-lyrics]').dataset.lyrics); if (s.sheet || s.sections?.length) playMode(s); else { toast('אין עדיין מילים לשיר – הוסיפו בכרטיס השיר'); openSong(s.id); } return; }
    if (q('[data-open]')) return openSong(q('[data-open]').dataset.open);
    if (q('[data-fav]')) { const b = q('[data-fav]'); b.classList.toggle('on', await toggleFavorite(b.dataset.fav)); return; }
    if (q('[data-rm]')) { ses.entries.splice(+q('[data-rm]').dataset.rm, 1); await save(); return draw(); }
    if (q('[data-rmmedia]')) { if (await confirmDialog('למחוק את הקובץ?')) { d.media = d.media.filter((m) => m.id !== q('[data-rmmedia]').dataset.rmmedia); await save(); draw(); } return; }
    if (q('[data-random]')) return randomNext();
    if (q('[data-rec]')) return rec.mr ? stopRec() : startRec();
    if (q('[data-finish]')) {
      if (rec.mr) { toast('עצרו קודם את ההקלטה 🎙️'); return; }
      clearTimeout(el._t);
      const id = await commitDraft(d);
      toast('הג׳אם נשמר ✅'); location.hash = '#/sessions?saved=' + id;
      return;
    }
    if (q('[data-discard]')) {
      if (!(await confirmDialog('לבטל את הג׳אם? מה שהוספתם לא יישמר.', 'כן, לבטל'))) return;
      await discardDraft(); toast('הג׳אם בוטל'); refresh();
    }
  };

  async function randomNext() {
    const st = await computeStats();
    const played = new Set(ses.entries.map((e) => e.songId));
    const next = st.playlists.find((p) => p.forNext);
    const inNext = new Set(next?.songIds || []);
    let pool = st.rows.filter((r) => !played.has(r.song.id));
    // prefer the "next session" playlist, then favourites, then everything
    const tiers = [pool.filter((r) => inNext.has(r.song.id)), pool.filter((r) => r.song.favorite), pool];
    pool = tiers.find((t) => t.length) || [];
    const r = weightedPick(pool);
    if (!r) { toast('אין עוד שירים להגריל – הוסיפו שירים לרפרטואר'); return; }
    const ok = await confirmDialog(`🎲 ${r.song.title} – ${r.song.artist}`, '▶ מנגנים!');
    if (ok) addSong(r.song.id);
  }

  async function startRec() {
    try { rec.stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast('אין גישה למיקרופון'); return; }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
    const chunks = [];
    rec.mr = new MediaRecorder(rec.stream, mime ? { mimeType: mime } : undefined);
    rec.mr.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
    rec.mr.onstop = async () => {
      const type = rec.mr.mimeType || 'audio/webm';
      const blob = new Blob(chunks, { type });
      const now = ses.entries.length ? (await db.get('songs', ses.entries[ses.entries.length - 1].songId))?.title : '';
      d.media.push({ id: db.uid(), sessionId: ses.id, type: 'audio', name: `${now || 'הקלטה'} · ${new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}.${type.includes('mp4') ? 'm4a' : 'webm'}`, mime: type, size: blob.size, blob, createdAt: new Date().toISOString() });
      rec.mr = null;
      await save(); toast('ההקלטה נשמרה בג׳אם 🎙️'); draw();
    };
    rec.mr.start(1000);
    rec.t0 = Date.now();
    await draw();
  }
  function stopRec() { rec.mr?.stop(); rec.stream?.getTracks().forEach((t) => t.stop()); }

  await draw();
  tick = setInterval(() => {
    const t = el.querySelector('[data-rectime]');
    if (t && rec.mr) { const s = Math.floor((Date.now() - rec.t0) / 1000); t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  }, 500);
  return () => { alive = false; clearInterval(tick); if (rec.mr) stopRec(); clearTimeout(el._t); save(); urls.forEach((u) => URL.revokeObjectURL(u)); };
}
