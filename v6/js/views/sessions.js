import * as db from '../db.js';
import { computeStats, todayISO, toggleFavorite } from '../store.js';
import { esc, songArt, fmtDate, stars, songSearch, toast, confirmDialog, agoText, daysAgo, modal } from '../ui.js';
import { streakWeeks, wrapped, summaryStrip } from '../celebrate.js';
import { openSong } from './song.js';
import { mountBackupBanner } from './backup-banner.js';


// "תיעוד ג׳אם שעבר" is a draft (its own kv key, separate from the live jam) until "💾 שמירת המפגש".
const DRAFT_KEY = 'pastDraft';
const hasContent = (d) => d && (d.ses.entries.length || d.media.length || d.ses.location.trim() || d.ses.notes.trim());

export async function renderSessions(_el, _p, query) {
  const saved = query.get('saved');
  location.replace('#/jam?tab=past' + (saved ? '&saved=' + saved : ''));
}

/** The archive ("ג׳אמים קודמים" tab on the jam page). */
export async function renderPastJams(el, savedId) {
  const st = await computeStats();
  const media = await db.getAll('media');
  const mediaCount = {}, recCount = {};
  for (const m of media) { mediaCount[m.sessionId] = (mediaCount[m.sessionId] || 0) + 1; if (m.type === 'audio') recCount[m.sessionId] = (recCount[m.sessionId] || 0) + 1; }

  const last = st.sessions[0];
  const dates = st.sessions.map((x) => x.date), wk = new Date(); wk.setDate(wk.getDate() - 7);
  const streak = Math.max(streakWeeks(dates, todayISO()), streakWeeks(dates, wk.toISOString().slice(0, 10)));
  const lastSongs = last ? (last.entries || []).map((e) => st.per.get(e.songId)?.song).filter(Boolean) : [];
  const loved = lastSongs.slice().sort((a, b) => (b.rating || 0) - (a.rating || 0) || !!b.favorite - !!a.favorite)[0];
  const rest = last ? st.sessions.slice(1) : [];
  const hero = last ? `<div class="card hero hero-big hb-last ${last.id === savedId ? 'just-saved' : ''}" data-sid="${last.id}">
      <div class="hb-top"><span class="hb-kicker">הג׳אם האחרון · ${agoText(daysAgo(last.date))}</span>${streak > 1 ? `<span class="hb-streak">🔥 ${streak} שבועות ברצף</span>` : ''}</div>
      <b class="hb-title">${fmtDate(last.date)}</b>
      <small>${lastSongs.length ? `${lastSongs.length === 1 ? 'שיר אחד' : `${lastSongs.length} שירים`}${loved ? ` · הכי אהבתם: <bdi>${esc(loved.title)}</bdi>` : ''}` : 'אין שירים'}${recCount[last.id] ? ` · ${recCount[last.id]} הקלטות` : ''}</small>
      ${lastSongs.length ? `<div class="hb-mini">${lastSongs.slice(0, 5).map((s) => songArt(s)).join('')}${lastSongs.length > 5 ? `<span class="art hb-more">+${lastSongs.length - 5}</span>` : ''}</div>` : ''}
      <div class="hb-acts">${lastSongs.length ? '<button class="btn primary hb-go" data-wrapped>✨ לסיכום הג׳אם</button>' : ''}<a class="btn hb-sec" href="#/session/${last.id}">פרטים</a></div>
    </div>` : '';
  el.innerHTML = `${hero}<div class="row hb-quiet" style="margin-bottom:14px"><a class="btn grow" href="#/session/new">📝 תיעוד ג׳אם שעבר</a>${st.sessions.length ? '<button class="btn" data-pick>🗑️ מחיקה</button>' : ''}</div>
    <div data-backup-banner></div>
    ${rest.length ? `<h2 class="section-title">📚 ג׳אמים קודמים יותר</h2>` : ''}
    ${rest.length ? `<div class="list">${rest.map((s) => `<a class="item ${s.id === savedId ? 'just-saved' : ''}" href="#/session/${s.id}" data-sid="${s.id}">
      <span class="art">🎸</span>
      <span class="grow"><span class="t">${fmtDate(s.date)}</span>
      <span class="s">${s.location ? '📍 ' + esc(s.location) + ' · ' : ''}${s.people?.length ? '👥 ' + s.people.map(esc).join(', ') + ' · ' : ''}${(s.entries || []).map((e) => st.per.get(e.songId)?.song.title).filter(Boolean).map((t) => `<bdi>${esc(t)}</bdi>`).join(' · ') || 'אין שירים'}</span></span>
      ${s.id === savedId ? '<span class="badge gold">חדש ✨</span>' : ''}<span class="badge">${(s.entries || []).length} 🎵</span>${recCount[s.id] ? `<span class="badge gold">${recCount[s.id]} 🎙️</span>` : ''}${mediaCount[s.id] - (recCount[s.id] || 0) > 0 ? `<span class="badge">${mediaCount[s.id] - (recCount[s.id] || 0)} 📷</span>` : ''}
    </a>`).join('')}</div>` : last ? '' : '<div class="card empty"><span class="big">📚</span>עוד אין ג׳אמים שמורים. בסוף ג׳אם לוחצים "סיום ושמירת הג׳אם" והוא יופיע כאן.</div>'}`;
  el.querySelector('[data-wrapped]')?.addEventListener('click', () => wrapped(last.id));
  el.querySelector('[data-pick]')?.addEventListener('click', () => pickToDelete(el, st, recCount, mediaCount, savedId));

  mountBackupBanner(el.querySelector('[data-backup-banner]'));
  if (savedId) {
    el.querySelector(`[data-sid="${savedId}"]`)?.scrollIntoView({ block: 'center' });
    history.replaceState(null, '', '#/jam?tab=past');
  }
}

// how long a jam lasted: from its start to its end (older jams have no end saved: up to the last song's start, "כ-")
function jamLength(s) {
  const ats = (s.entries || []).map((e) => e.at).filter(Boolean).sort();
  const start = s.startedAt || ats[0], end = s.endedAt || ats[ats.length - 1];
  if (!start || !end) return '';
  const m = Math.max(0, Math.round((new Date(end) - new Date(start)) / 60e3));
  const t = m < 60 ? `${m} דק׳` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} שע׳`;
  return (s.endedAt ? '' : 'כ-') + t;
}

/** Deletes jams after one question. With files: keep them (they move to "אחר" in מדיה) or delete them too. Returns true if deleted. */
export async function deleteJams(ids) {
  const n = ids.length;
  let files = 0;
  for (const id of ids) files += (await db.byIndex('media', 'sessionId', id)).length;
  const what = n === 1 ? 'הג׳אם' : `${n} הג׳אמים`;
  let keep = true;
  if (files) {
    const pick = await new Promise((res) => {
      let v = null;
      modal(`<h2>למחוק את ${what}?</h2><p>יש ${n === 1 ? 'בו' : 'בהם'} ${files === 1 ? 'קובץ תיעוד אחד' : `${files} קבצי תיעוד`} (תמונות, וידאו, הקלטות). מה לעשות ${files === 1 ? 'איתו' : 'איתם'}?</p>
        <button class="btn primary block" data-v="keep">למחוק ולשמור את התיעוד ב"אחר"</button>
        <button class="btn danger block" data-v="all" style="margin-top:8px">למחוק הכל, כולל התיעוד</button>
        <button class="btn ghost block" data-v="" style="margin-top:8px">ביטול</button>`,
      (m, close) => { m.onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) { v = b.dataset.v || null; close(); } }; }, () => res(v));
    });
    if (!pick) return false;
    keep = pick === 'keep';
  } else if (!(await confirmDialog(`למחוק את ${what}? אי אפשר לבטל את זה.`, n === 1 ? 'כן, למחוק' : 'כן, למחוק את כולם'))) return false;
  const labels = new Map((await db.getAll('sessions')).map((s) => [s.id, [s.location, s.date ? fmtDate(s.date, false) : ''].filter(Boolean).join(' · ')]));
  for (const id of ids) {
    for (const m of await db.byIndex('media', 'sessionId', id)) {
      if (keep) { m.sessionId = null; m.fromJam = labels.get(id) || ''; await db.put('media', m); } // → "אחר" in מדיה
      else await db.del('media', m.id);
    }
    await db.del('sessions', id);
  }
  toast(`${n === 1 ? 'הג׳אם נמחק' : `${n} ג׳אמים נמחקו`}${files && keep ? ' · התיעוד עבר ל"אחר" במדיה' : ''}`);
  return true;
}

/** Delete several jams at once: tick them (each shows how long it was and how many files it has), then one question. */
function pickToDelete(el, st, recCount, mediaCount, savedId) {
  const picked = new Set();
  const songsOf = (s) => (s.entries || []).map((e) => st.per.get(e.songId)?.song.title).filter(Boolean);
  el.innerHTML = `<div class="row" style="align-items:center;margin-bottom:10px"><b class="grow">בחרו ג׳אמים למחיקה</b><button class="btn small" data-all>בחר הכל</button></div>
    <div class="list del-list">${st.sessions.map((s) => { const len = jamLength(s), f = mediaCount[s.id] || 0; return `<label class="item del-row" data-sid="${s.id}"><input type="checkbox" class="del-ck" value="${s.id}">
      <span class="grow"><span class="t">${fmtDate(s.date)}</span><span class="s">${s.location ? '📍 ' + esc(s.location) + ' · ' : ''}${(s.entries || []).length === 1 ? 'שיר אחד' : `${(s.entries || []).length} שירים`}${songsOf(s).length ? ': ' + songsOf(s).slice(0, 3).map((t) => `<bdi>${esc(t)}</bdi>`).join(', ') : ''}</span></span>
      <span class="del-side"><span>⏱ ${len || '—'}</span><span>📎 ${f}</span></span></label>`; }).join('')}</div>
    <div class="save-bar" style="margin-top:14px"><button class="btn danger big grow" data-delpicked disabled>מחיקה</button><button class="btn big" data-cancelpick>ביטול</button></div>`;
  const sync = () => {
    const b = el.querySelector('[data-delpicked]');
    b.disabled = !picked.size; b.textContent = picked.size ? `🗑️ מחיקת ${picked.size === 1 ? 'ג׳אם אחד' : `${picked.size} ג׳אמים`}` : 'מחיקה';
    el.querySelector('[data-all]').textContent = picked.size === st.sessions.length ? 'נקה בחירה' : 'בחר הכל';
    el.querySelectorAll('.del-row').forEach((r) => r.classList.toggle('on', picked.has(r.dataset.sid)));
  };
  el.onchange = (e) => { const c = e.target.closest('.del-ck'); if (!c) return; if (c.checked) picked.add(c.value); else picked.delete(c.value); sync(); };
  el.onclick = async (e) => {
    if (e.target.closest('[data-all]')) {
      const all = picked.size !== st.sessions.length;
      el.querySelectorAll('.del-ck').forEach((c) => { c.checked = all; if (all) picked.add(c.value); else picked.delete(c.value); });
      sync(); return;
    }
    if (e.target.closest('[data-cancelpick]')) { el.onclick = el.onchange = null; renderPastJams(el, savedId); return; }
    if (e.target.closest('[data-delpicked]') && picked.size) {
      if (!(await deleteJams([...picked]))) return;
      el.onclick = el.onchange = null;
      renderPastJams(el, null);
    }
  };
  void recCount;
}

export async function renderSession(el, id) {
  const isNew = id === 'new';
  let draft = null, ses;
  if (isNew) {
    draft = await db.kvGet(DRAFT_KEY, null);
    if (hasContent(draft)) toast('ממשיכים מהמפגש שהתחלת 📝');
    else draft = { ses: { id: db.uid(), date: todayISO(), location: '', notes: '', entries: [], createdAt: new Date().toISOString() }, media: [] };
    ses = draft.ses;
    document.getElementById('page-title').textContent = 'מפגש חדש';
  } else {
    ses = await db.get('sessions', id);
    if (!ses) { el.innerHTML = '<div class="card">המפגש לא נמצא</div>'; return; }
  }
  const urls = [];
  const rec = { mr: null, stream: null, timer: null };
  let alive = true, saved = false;

  // --- storage helpers: drafts keep everything in memory (+ kv), saved sessions write straight to the DB
  const listMedia = async () => (isNew ? draft.media : await db.byIndex('media', 'sessionId', ses.id)).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const putMedia = async (m) => { if (isNew) { draft.media.push(m); await persistDraft(); } else await db.put('media', m); };
  const delMedia = async (mid) => { if (isNew) { draft.media = draft.media.filter((m) => m.id !== mid); await persistDraft(); } else await db.del('media', mid); };
  async function persistDraft() { if (isNew && !saved) await (hasContent(draft) ? db.kvSet(DRAFT_KEY, draft) : db.del('kv', DRAFT_KEY)); }
  async function save() { if (isNew) await persistDraft(); else await db.put('sessions', ses); }

  async function draw() {
    if (!alive) return;
    const songs = new Map((await db.getAll('songs')).map((s) => [s.id, s]));
    const media = await listMedia();
    const prevSearch = el.querySelector('[data-search]');
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const url = (m) => { const u = URL.createObjectURL(m.blob); urls.push(u); return u; };

    const sum = isNew ? '' : await summaryStrip(ses.id);
    el.innerHTML = `${sum}
    <div class="card ses-meta"><h2>📝 על הג׳אם</h2>
      <div class="row nowrap"><label class="field grow"><span>תאריך</span><input class="input" type="date" data-f="date" value="${esc(ses.date)}"></label>
      <label class="field grow"><span>איפה?</span><input class="input" data-f="location" value="${esc(ses.location)}" placeholder="אצל אסף / בים…"></label></div>
      <label class="field" style="margin:0"><span>הערות</span><textarea class="input" rows="2" data-f="notes" placeholder="מה היה הכי כיף? מה לנסות בפעם הבאה?">${esc(ses.notes)}</textarea></label>
    </div>

    <div class="card"><h2>🎵 מה ניגנו (${ses.entries.length})</h2>
      <div data-search style="margin-bottom:10px"></div>
      <div class="list">${ses.entries.map((e, i) => {
        const s = songs.get(e.songId);
        if (!s) return '';
        return `<div class="item" data-i="${i}">${songArt(s)}
          <span class="grow"><span class="t" data-open="${s.id}">${esc(s.title)}</span><span class="s">${esc(s.artist)}</span>${stars(s.rating || 0, `data-rate="${s.id}"`)}</span>
          <button class="fav ${s.favorite ? 'on' : ''}" data-fav="${s.id}" aria-label="מועדף">❤️</button>
          <button class="x" data-rm="${i}" aria-label="הסר">✕</button></div>`;
      }).reverse().join('') || '<p class="muted small">חפשו שיר למעלה כדי להוסיף.</p>'}</div>
    </div>

    <div class="card"><h2>📎 תיעוד – תמונות, וידאו והקלטות</h2>
      <div class="media-actions">
        <label class="btn">📷 תמונה<input type="file" accept="image/*" multiple data-file></label>
        <label class="btn">🎥 וידאו<input type="file" accept="video/*" multiple data-file></label>
        <label class="btn">🎵 קובץ אודיו<input type="file" accept="audio/*" multiple data-file></label>
        <button class="btn${rec.mr ? ' hold-stop' : ''}" data-rec>${rec.mr ? '<span class="rec-dot"></span> עצור <span data-rectime>0:00</span>' : '🎙️ הקלטה עכשיו'}</button>
      </div>
      <div class="media-grid">${media.map((m) => `<div class="media ${m.type}">
        ${m.type === 'image' ? `<img src="${url(m)}" alt="">` : m.type === 'video' ? `<video src="${url(m)}" controls playsinline preload="metadata"></video>` : m.type === 'audio' ? `<div class="cap">🎙️ ${esc(m.name)}</div><audio src="${url(m)}" controls preload="metadata"></audio>` : `<div class="cap pad">📄 ${esc(m.name)}</div>`}
        <button class="x" data-rmmedia="${m.id}" aria-label="מחק">✕</button></div>`).join('')}</div>
      ${media.length ? '' : '<p class="muted small" style="margin:0">הכל נשמר על הטלפון שלכם.</p>'}
    </div>
    ${isNew
      ? `<div class="save-bar"><button class="btn primary big grow" data-savenew>💾 שמירת המפגש</button><button class="btn big" data-cancel>ביטול</button></div>`
      : `<div class="save-bar"><button class="btn primary big grow" data-done>✓ שמירה וחזרה למפגשים</button></div>
         <button class="btn danger block" data-delses style="margin-top:10px">🗑️ מחיקת המפגש</button>`}`;

    if (prevSearch) el.querySelector('[data-search]').replaceWith(prevSearch);
    else songSearch(el.querySelector('[data-search]'), async (song) => {
      ses.entries.push({ songId: song.id, at: new Date().toISOString() });
      await save();
      toast(`"${song.title}" נוסף 🎶`);
      await draw();
    }, undefined, { multi: true, taken: () => new Set(ses.entries.map((x) => x.songId)), takenLabel: 'כבר בג׳אם' });
  }

  el.oninput = (e) => { const f = e.target.dataset.f; if (f) { ses[f] = e.target.value; clearTimeout(el._t); el._t = setTimeout(save, 400); } };
  el.onchange = async (e) => {
    if (!e.target.matches('[data-file]')) return;
    for (const f of e.target.files) {
      const type = f.type.split('/')[0];
      await putMedia({ id: db.uid(), sessionId: ses.id, type: ['image', 'video', 'audio'].includes(type) ? type : 'file', name: f.name, mime: f.type, size: f.size, blob: f, createdAt: new Date().toISOString() });
    }
    toast('הקובץ נוסף 📎');
    draw();
  };
  // stopping is a long press on the record button (bgrec.js hold-stop)
  el.addEventListener('holdstop', (e) => { if (e.target.closest('[data-rec]') && rec.mr) stopRec(); });
  el.onclick = async (e) => {
    if (e.target.closest('.ses-sum[data-wrapped]')) { wrapped(ses.id); return; }
    const t = e.target;
    const star = t.closest('[data-star]');
    if (star) {
      const sid = star.closest('[data-rate]').dataset.rate, v = +star.dataset.star;
      const sg = await db.get('songs', sid);
      sg.rating = sg.rating === v ? 0 : v;
      await db.put('songs', sg);
      el.querySelectorAll(`[data-rate="${sid}"] button`).forEach((b) => b.classList.toggle('on', +b.dataset.star <= sg.rating));
      return;
    }
    if (t.closest('[data-open]')) { const o = t.closest('[data-open]'), box = o.closest('.card, .list') || o.parentElement; return openSong(o.dataset.open, { list: [...new Set([...box.querySelectorAll('[data-open]')].map((x) => x.dataset.open))] }); }
    if (t.closest('[data-fav]')) { const b = t.closest('[data-fav]'); b.classList.toggle('on', await toggleFavorite(b.dataset.fav)); return; }
    if (t.closest('[data-rm]')) { ses.entries.splice(+t.closest('[data-rm]').dataset.rm, 1); await save(); return draw(); }
    if (t.closest('[data-rmmedia]')) {
      if (await confirmDialog('למחוק את הקובץ?')) { await delMedia(t.closest('[data-rmmedia]').dataset.rmmedia); draw(); }
      return;
    }
    if (t.closest('[data-rec]')) { if (!rec.mr) startRec(); return; }
    if (t.closest('[data-savenew]')) return saveNew();
    if (t.closest('[data-cancel]')) {
      if (hasContent(draft) && !(await confirmDialog('לבטל את המפגש? מה שהוספתם לא יישמר.', 'כן, לבטל'))) return;
      saved = true; await db.del('kv', DRAFT_KEY);
      location.hash = '#/jam?tab=past';
      return;
    }
    if (t.closest('[data-done]')) { clearTimeout(el._t); await save(); toast('המפגש נשמר ✅'); location.hash = '#/jam?tab=past&saved=' + ses.id; return; }
    if (t.closest('[data-delses]')) {
      if (!(await deleteJams([ses.id]))) return;
      location.hash = '#/jam?tab=past';
    }
  };

  async function saveNew() {
    if (rec.mr) { toast('עצרו קודם את ההקלטה 🎙️'); return; }
    clearTimeout(el._t);
    if (!ses.entries.length && !draft.media.length && !(await confirmDialog('עוד לא הוספתם שירים למפגש. לשמור בכל זאת?', 'כן, לשמור'))) return;
    saved = true;
    ses.createdAt = ses.createdAt || new Date().toISOString();
    await db.put('sessions', ses);
    for (const m of draft.media) await db.put('media', { ...m, sessionId: ses.id });
    await db.del('kv', DRAFT_KEY);
    toast('המפגש נשמר ✅');
    location.hash = '#/jam?tab=past&saved=' + ses.id;
  }

  async function startRec() {
    try {
      rec.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch { toast('אין גישה למיקרופון'); return; }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
    const chunks = [];
    rec.mr = new MediaRecorder(rec.stream, mime ? { mimeType: mime } : undefined);
    rec.mr.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
    rec.mr.onstop = async () => {
      const type = rec.mr.mimeType || 'audio/webm';
      const blob = new Blob(chunks, { type });
      const ext = type.includes('mp4') ? 'm4a' : 'webm';
      const name = `הקלטה ${new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}.${ext}`;
      rec.mr = null;
      await putMedia({ id: db.uid(), sessionId: ses.id, type: 'audio', name, mime: type, size: blob.size, blob, createdAt: new Date().toISOString() });
      toast('ההקלטה נוספה 🎙️');
      draw();
    };
    rec.mr.start(1000);
    const t0 = Date.now();
    await draw();
    rec.timer = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      const elT = el.querySelector('[data-rectime]');
      if (elT) elT.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }, 500);
  }
  function stopRec() {
    clearInterval(rec.timer);
    rec.mr?.stop();
    rec.stream?.getTracks().forEach((t) => t.stop());
  }

  await draw();
  return () => { alive = false; if (rec.mr) stopRec(); clearTimeout(el._t); save(); urls.forEach((u) => URL.revokeObjectURL(u)); };
}
