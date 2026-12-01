import * as db from '../db.js';
import { computeStats, todayISO, addSongToSession, toggleFavorite } from '../store.js';
import { esc, songArt, fmtDate, stars, songSearch, toast, confirmDialog, refresh } from '../ui.js';
import { openSong } from './song.js';

async function newSession() {
  const s = await db.put('sessions', { id: db.uid(), date: todayISO(), location: '', notes: '', entries: [], createdAt: new Date().toISOString() });
  location.replace('#/session/' + s.id);
}

export async function renderSessions(el, _p, query) {
  if (query.get('new')) return newSession();
  const st = await computeStats();
  const media = await db.getAll('media');
  const mediaCount = {};
  for (const m of media) mediaCount[m.sessionId] = (mediaCount[m.sessionId] || 0) + 1;

  el.innerHTML = `<button class="btn primary big block" data-new style="margin-bottom:14px">➕ מפגש חדש</button>
    ${st.sessions.length ? `<div class="list">${st.sessions.map((s) => `<a class="item" href="#/session/${s.id}">
      <span class="art">🎸</span>
      <span class="grow"><span class="t">${fmtDate(s.date)}${s.location ? ' · ' + esc(s.location) : ''}</span>
      <span class="s">${(s.entries || []).map((e) => st.per.get(e.songId)?.song.title).filter(Boolean).map(esc).join(' · ') || 'אין שירים עדיין'}</span></span>
      <span class="badge">${(s.entries || []).length} 🎵</span>${mediaCount[s.id] ? `<span class="badge gold">${mediaCount[s.id]} 📎</span>` : ''}
    </a>`).join('')}</div>` : '<div class="card empty"><span class="big">📅</span>עוד אין מפגשים. פתחו את הראשון!</div>'}`;
  el.querySelector('[data-new]').onclick = newSession;
}

export async function renderSession(el, id) {
  const ses = await db.get('sessions', id);
  if (!ses) { el.innerHTML = '<div class="card">המפגש לא נמצא</div>'; return; }
  const urls = [];
  const rec = { mr: null, stream: null, timer: null };
  let alive = true;

  async function draw() {
    if (!alive) return;
    const songs = new Map((await db.getAll('songs')).map((s) => [s.id, s]));
    const media = (await db.byIndex('media', 'sessionId', id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const url = (m) => { const u = URL.createObjectURL(m.blob); urls.push(u); return u; };

    el.innerHTML = `
    <div class="card">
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
          <span class="grow"><span class="t" data-open="${s.id}">${esc(s.title)}</span><span class="s">${esc(s.artist)}</span>${stars(e.blend || 0)}</span>
          <button class="fav ${s.favorite ? 'on' : ''}" data-fav="${s.id}" aria-label="מועדף">❤️</button>
          <button class="x" data-rm="${i}" aria-label="הסר">✕</button></div>`;
      }).reverse().join('') || '<p class="muted small">חפשו שיר למעלה כדי להוסיף. ★ = כמה הקולות שלנו השתלבו.</p>'}</div>
    </div>

    <div class="card"><h2>📎 תיעוד – תמונות, וידאו והקלטות</h2>
      <div class="media-actions">
        <label class="btn">📷 תמונה<input type="file" accept="image/*" multiple data-file></label>
        <label class="btn">🎥 וידאו<input type="file" accept="video/*" multiple data-file></label>
        <label class="btn">🎵 קובץ אודיו<input type="file" accept="audio/*" multiple data-file></label>
        <button class="btn" data-rec>${rec.mr ? '<span class="rec-dot"></span> עצור <span data-rectime>0:00</span>' : '🎙️ הקלטה עכשיו'}</button>
      </div>
      <div class="media-grid">${media.map((m) => `<div class="media ${m.type}">
        ${m.type === 'image' ? `<img src="${url(m)}" alt="">` : m.type === 'video' ? `<video src="${url(m)}" controls playsinline preload="metadata"></video>` : m.type === 'audio' ? `<div class="cap">🎙️ ${esc(m.name)}</div><audio src="${url(m)}" controls preload="metadata"></audio>` : `<div class="cap pad">📄 ${esc(m.name)}</div>`}
        <button class="x" data-rmmedia="${m.id}" aria-label="מחק">✕</button></div>`).join('')}</div>
      ${media.length ? '' : '<p class="muted small" style="margin:0">הכל נשמר על הטלפון שלכם.</p>'}
    </div>
    <button class="btn danger block" data-delses>🗑️ מחיקת המפגש</button>`;

    songSearch(el.querySelector('[data-search]'), async (song) => {
      await addSongToSession(id, song.id);
      Object.assign(ses, await db.get('sessions', id));
      toast(`"${song.title}" נוסף 🎶`);
      draw();
    });
  }

  async function save() { await db.put('sessions', ses); }

  el.oninput = (e) => { const f = e.target.dataset.f; if (f) { ses[f] = e.target.value; clearTimeout(el._t); el._t = setTimeout(save, 400); } };
  el.onchange = async (e) => {
    if (!e.target.matches('[data-file]')) return;
    for (const f of e.target.files) {
      const type = f.type.split('/')[0];
      await db.put('media', { id: db.uid(), sessionId: id, type: ['image', 'video', 'audio'].includes(type) ? type : 'file', name: f.name, mime: f.type, size: f.size, blob: f, createdAt: new Date().toISOString() });
    }
    toast('נשמר 📎');
    draw();
  };
  el.onclick = async (e) => {
    const t = e.target;
    const star = t.closest('[data-star]');
    if (star) {
      const i = +t.closest('[data-i]').dataset.i;
      const v = +star.dataset.star;
      ses.entries[i].blend = ses.entries[i].blend === v ? 0 : v;
      await save();
      star.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.star <= ses.entries[i].blend));
      return;
    }
    if (t.closest('[data-open]')) return openSong(t.closest('[data-open]').dataset.open);
    if (t.closest('[data-fav]')) { const b = t.closest('[data-fav]'); b.classList.toggle('on', await toggleFavorite(b.dataset.fav)); return; }
    if (t.closest('[data-rm]')) { ses.entries.splice(+t.closest('[data-rm]').dataset.rm, 1); await save(); return draw(); }
    if (t.closest('[data-rmmedia]')) {
      if (await confirmDialog('למחוק את הקובץ?')) { await db.del('media', t.closest('[data-rmmedia]').dataset.rmmedia); draw(); }
      return;
    }
    if (t.closest('[data-rec]')) return rec.mr ? stopRec() : startRec();
    if (t.closest('[data-delses]')) {
      if (!(await confirmDialog('למחוק את המפגש וכל הקבצים שלו?'))) return;
      for (const m of await db.byIndex('media', 'sessionId', id)) await db.del('media', m.id);
      await db.del('sessions', id);
      location.hash = '#/sessions';
    }
  };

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
      await db.put('media', { id: db.uid(), sessionId: id, type: 'audio', name, mime: type, size: blob.size, blob, createdAt: new Date().toISOString() });
      rec.mr = null;
      toast('ההקלטה נשמרה 🎙️');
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
  return () => { alive = false; if (rec.mr) stopRec(); save(); urls.forEach((u) => URL.revokeObjectURL(u)); };
}
