// One recorder for the whole app: started from a song (its sheet or the chords screen), it keeps going
// while you move between screens. A see-through strip above the tab bar shows it's on; tapping it opens
// the recorder (pause, stop & save, back to the chords); after stopping, the same sheet plays the take.
// iOS stops the mic when the app goes to the background or the screen locks: the screen is kept awake
// while recording, and if the mic is cut anyway, what was recorded so far is saved.
import * as db from './db.js';
import { loadDraft, saveDraft } from './jamdraft.js';
import { esc, toast, refresh, modal } from './ui.js';
import { removeRec, restoreRec, toastUndo, showBack, recRow, mountRecs, fmtSize } from './recplayer.js';
import { getY, setY } from './scroller.js';
import { cleanTitle } from './store.js';

let cur = null;            // { song, mr, stream, chunks, t0, pausedAt, pausedMs, ctx, an, wake }
const subs = new Set();
const N_STRIP = 14, N_SHEET = 30;
const levels = new Array(120).fill(0.08); // enough history for the widest wave (the strip sizes its own)

export const recording = () => cur;
export const isRecording = (songId) => !!cur && (!songId || cur.song.id === songId);
/** subscribe to recorder events: { type: 'start' | 'pause' | 'stop' | 'saved', item? } */
export const onRec = (f) => { subs.add(f); return () => subs.delete(f); };
const emit = (ev) => subs.forEach((f) => { try { f(ev); } catch (e) { console.warn(e); } });
export const elapsed = () => (cur ? Math.max(0, ((cur.pausedAt || Date.now()) - cur.t0 - cur.pausedMs) / 1000) : 0);
export const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const keepAwake = async () => { try { if (cur && !cur.wake) { cur.wake = await navigator.wakeLock?.request('screen'); cur.wake?.addEventListener?.('release', () => { if (cur) cur.wake = null; }); } } catch { /* not supported */ } };

export async function startRec(song) {
  if (cur) { toast('כבר מקליטים. עצרו את ההקלטה הקודמת קודם'); return false; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast('אין גישה למיקרופון'); return false; }
  const mime = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((x) => window.MediaRecorder?.isTypeSupported?.(x)) || '';
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  cur = { song, mr, stream, chunks, t0: Date.now(), pausedAt: 0, pausedMs: 0 };
  mr.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
  // the mic was taken away (app sent to the background, a call…): keep what we have
  stream.getAudioTracks()[0]?.addEventListener('ended', () => { if (cur?.mr === mr) stopRec('cut'); });
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    cur.ctx = new AC(); cur.an = cur.ctx.createAnalyser(); cur.an.fftSize = 512;
    cur.ctx.createMediaStreamSource(stream).connect(cur.an);
  } catch { /* the wave just stays calm */ }
  mr.start(1000);
  keepAwake();
  levels.fill(0.08);
  emit({ type: 'start' });
  return true;
}

export function togglePause() {
  if (!cur) return;
  if (cur.pausedAt) { cur.pausedMs += Date.now() - cur.pausedAt; cur.pausedAt = 0; try { cur.mr.resume(); } catch { /* */ } }
  else { cur.pausedAt = Date.now(); try { cur.mr.pause(); } catch { /* */ } }
  emit({ type: 'pause' });
}

/** Stop buttons (.hold-stop) stop on a long press, so a recording is never cut by a stray tap and nothing asks:
 *  a ring fills around the button (a bar across a wide button); letting go early only says to hold.
 *  The button then fires a bubbling 'holdstop' event (Enter/Space from a keyboard fire it straight away). */
const HOLD_MS = 650;
const HS_RING = '<svg class="hs-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" pathLength="100"/></svg>';
const fireStop = (b) => b.dispatchEvent(new CustomEvent('holdstop', { bubbles: true }));
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest?.('.hold-stop');
  if (!b || e.button) return;
  if (!b.querySelector('.hs-ring') && !b.classList.contains('btn')) b.insertAdjacentHTML('beforeend', HS_RING);
  const t0 = performance.now(); let raf = 0, done = false;
  const set = (p) => b.style.setProperty('--hp', p);
  const off = () => { cancelAnimationFrame(raf); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); b.removeEventListener('pointerleave', up); b.classList.remove('holding'); set(0); };
  const up = () => { if (done) return; off(); toast('החזיקו לחוץ כדי לעצור'); };
  const step = (now) => {
    const p = Math.min(1, (now - t0) / HOLD_MS); set(p);
    if (p < 1) { raf = requestAnimationFrame(step); return; }
    done = true; off(); navigator.vibrate?.(25); fireStop(b);
  };
  b.classList.add('holding'); raf = requestAnimationFrame(step);
  addEventListener('pointerup', up); addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
}, { passive: true });
// a stop button's click never stops by itself (only the hold does); from a keyboard it does
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('.hold-stop'); if (!b) return;
  e.stopPropagation(); e.preventDefault();
  if (e.detail === 0) fireStop(b);
}, true);

/** stop and save with the song (and with the jam, if one is going on) */
export function stopRec(why) {
  if (!cur) return Promise.resolve(null);
  const r = cur; cur = null;
  const secs = Math.max(0, ((r.pausedAt || Date.now()) - r.t0 - r.pausedMs) / 1000);
  emit({ type: 'stop' });
  return new Promise((resolve) => {
    r.mr.onstop = async () => {
      r.stream.getTracks().forEach((t) => t.stop());
      r.ctx?.close?.().catch(() => {});
      r.wake?.release?.().catch(() => {});
      const type = r.mr.mimeType || 'audio/webm';
      const blob = new Blob(r.chunks, { type });
      if (!blob.size) { resolve(null); return; }
      const d = await loadDraft();
      const inJam = !!d?.ses?.startedAt;
      const item = { id: db.uid(), sessionId: inJam ? d.ses.id : null, songId: r.song.id, type: 'audio', name: `${r.song.title} · ${new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}.${type.includes('mp4') ? 'm4a' : 'webm'}`, mime: type, size: blob.size, blob, secs, createdAt: new Date().toISOString() };
      if (inJam) { d.media.push(item); await saveDraft(d); } else await db.put('media', item);
      toast(why === 'cut' ? 'ההקלטה נקטעה כשהאפליקציה יצאה מהמסך. מה שהוקלט עד אז נשמר 🎙️' : !r.song.id ? 'ההקלטה נשמרה בתיעוד 🎙️' : inJam ? 'ההקלטה נשמרה עם השיר ועם הג׳אם 🎙️' : 'ההקלטה נשמרה עם השיר 🎙️');
      emit({ type: 'saved', item, song: r.song });
      refresh();
      resolve(item);
    };
    if (r.mr.state === 'inactive') r.mr.onstop(); else r.mr.stop();
  });
}

// ── live level: one shared reading feeds the strip and the sheet
let timer = 0;
const buf = new Uint8Array(512);
function loop() {
  if (!cur) { clearInterval(timer); timer = 0; return; }
  let v = 0.08;
  if (cur.an && !cur.pausedAt) {
    cur.an.getByteTimeDomainData(buf);
    let s = 0; for (let i = 0; i < buf.length; i++) { const x = (buf[i] - 128) / 128; s += x * x; }
    v = Math.min(1, 0.08 + Math.sqrt(s / buf.length) * 4.5);
  }
  levels.push(v); levels.shift();
  document.querySelectorAll('[data-recwave]').forEach((w) => {
    const bars = w.children, n = bars.length;
    for (let i = 0; i < n; i++) bars[i].style.transform = `scaleY(${levels[levels.length - n + i].toFixed(2)})`;
  });
  document.querySelectorAll('[data-rectime]').forEach((t) => { t.textContent = fmt(elapsed()); });
}
const wake = () => { if (!timer && cur) timer = setInterval(loop, 90); };
export const waveHTML = (n) => `<span class="rec-wave" data-recwave aria-hidden="true">${'<i></i>'.repeat(n)}</span>`;

// ── the strip above the tab bar
export function setupRecStrip() {
  const strip = document.createElement('div');
  strip.className = 'rec-strip';
  strip.hidden = true;
  strip.setAttribute('role', 'button');
  strip.tabIndex = 0;
  document.body.appendChild(strip);
  const draw = () => {
    if (!cur) { strip.hidden = true; document.body.classList.remove('is-recording'); return; }
    // the same pieces as the song card and the recorder sheet: the cover, the red dot, the time, the live wave, the round stop
    strip.innerHTML = `<span class="rs-meta"><b dir="auto">${esc(cleanTitle(cur.song.title))}</b><small><i class="rs-dot" aria-hidden="true"></i>${cur.pausedAt ? 'מושהה' : 'מקליט'} · <span data-rectime>${fmt(elapsed())}</span></small></span>
      ${waveHTML(N_STRIP)}
      <button class="rs-stop hold-stop" data-rs-stop aria-label="עצור ושמור"></button>`;
    strip.setAttribute('aria-label', `מקליט את ${cur.song.title}. פתח את ההקלטה`);
    strip.classList.toggle('paused', !!cur.pausedAt);
    strip.hidden = false;
    fitWave();
    document.body.classList.add('is-recording');
    wake();
  };
  // the strip's wave is responsive: it fills everything between the stop button and the song's name, one bar per 5px
  // (a long name leaves it shorter, a short one longer)
  function fitWave() {
    const w = strip.querySelector('[data-recwave]');
    if (!w) return;
    const n = Math.max(6, Math.min(levels.length, Math.floor(w.clientWidth / 5)));
    if (w.children.length !== n) w.innerHTML = '<i></i>'.repeat(n);
  }
  new ResizeObserver(fitWave).observe(strip);
  onRec((ev) => { if (ev.type !== 'saved') draw(); });
  strip.addEventListener('click', (e) => {
    openRecSheet();
  });
  strip.addEventListener('holdstop', () => { const song = cur?.song; stopRec().then((item) => item && openRecSheet(item, song)); });
  strip.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRecSheet(); } });
  // back from the background: the screen lock is lost, ask again
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); wake(); } });
}

// ── the recorder sheet: live while recording, a player once saved
export function openRecSheet(saved = null, savedSong = null) {
  if (!cur && !saved) return;
  let url = '', unPlayer = () => {};
  modal('<div class="rec-sheet" data-rsheet></div>', (m, close) => {
    const box = m.querySelector('[data-rsheet]');
    m.classList.add('rec-modal');
    let item = saved, song = savedSong || cur?.song;
    let recObj = null;
    // a take in a running jam lives in the jam's draft until the jam is saved
    const rec = () => (recObj && recObj.id === item.id ? recObj : (recObj = { ...item, inDraft: !!item.sessionId }));
    const art = (s) => (s?.artwork ? `<img class="rsh-art" src="${esc(s.artwork)}" alt="">` : '<span class="rsh-art">🎙️</span>');
    const draw = () => {
      if (cur && !item) {
        box.innerHTML = `<div class="rsh-who">${art(song)}<div><b>${esc(cleanTitle(song.title))}</b><small>${cur.pausedAt ? 'מושהה' : 'מקליט עכשיו'}</small></div></div>
          <div class="rsh-time" data-rectime>${fmt(elapsed())}</div>
          <div class="rsh-wave${cur.pausedAt ? ' paused' : ''}">${waveHTML(N_SHEET)}</div>
          <div class="rsh-acts"><button class="btn" data-rp>${cur.pausedAt ? '▶ המשך' : '❚❚ השהה'}</button>
            <button class="rsh-stop hold-stop" data-rstop aria-label="עצור ושמור"></button>
            <button class="btn" data-rchords>🎸 לאקורדים</button></div>
          <p class="rsh-note">ההקלטה ממשיכה גם כשסוגרים את החלון ועוברים מסך. המסך יישאר דלוק עד שעוצרים.</p>
          <button class="rsh-vm" data-rvm>📱 צריך להקליט עם מסך נעול? הקלט ברשמקול</button>`;
        wake();
        return;
      }
      if (!item) { box.innerHTML = '<div class="rsh-saved">שומר…</div>'; return; }
      if (!url) url = URL.createObjectURL(item.blob);
      box.innerHTML = `<div class="rsh-who">${art(song)}<div><b>${esc(song?.title || '')}</b><small><span class="rsh-ok">✓ נשמרה</span> בהקלטות של השיר</small></div></div>
        <div class="rsh-player" data-rplayer>${recRow(rec(), 0, { url, big: true, compact: true, title: 'הקלטה חדשה', sub: `${new Date(item.createdAt).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'short' })} · ${new Date(item.createdAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })} · ${fmtSize(item.size || item.blob.size)}` })}</div>
        <div class="rsh-acts two"><button class="btn primary" data-ropen>פתח בשיר</button><button class="btn" data-rchords>🎸 לאקורדים</button></div>
        <button class="rsh-del" data-rdel>🗑️ לא יצא טוב? מחק את ההקלטה</button>`;
      // the app's recording player (as in a song's recordings): play, waveform, speed, stars, swipe for download/share
      unPlayer(); unPlayer = mountRecs(box.querySelector('[data-rplayer]'), { recs: () => [rec()], changed: async () => { close(); refresh(); } });
    };
    const off = onRec((ev) => {
      if (ev.type === 'saved' && !item) { item = ev.item; song = ev.song; }
      if (m.isConnected) draw(); else off();
    });
    box.addEventListener('holdstop', async () => { if (!(await stopRec())) close(); });
    box.addEventListener('click', async (e) => {
      if (e.target.closest('[data-rvm]')) { close(); recordInVoiceMemos(); return; }
      if (e.target.closest('[data-rdel]') && item) {
        // a take in a running jam lives in the jam's draft until the jam is saved
        const r = { ...item, inDraft: !!item.sessionId }, s = song;
        box.querySelectorAll('audio').forEach((a) => a.pause());
        const snap = await removeRec(r); close();
        emit({ type: 'deleted', item }); refresh();
        toastUndo('ההקלטה נמחקה', async () => { if (!(await restoreRec(snap))) return; emit({ type: 'saved', item, song: s }); const y = getY(); await refresh(); setY(y); setTimeout(() => showBack(item.id), 120); toast('ההקלטה חזרה ✅'); });
        return;
      }
      if (e.target.closest('[data-rp]')) togglePause();
      if (e.target.closest('[data-rchords]')) { const s = song; close(); if (document.querySelector('.play-mode')) return; const { playMode } = await import('./views/song.js'); playMode(s); }
      if (e.target.closest('[data-ropen]')) { const s = song; close(); document.querySelector('.play-mode [data-x]')?.click(); const { openSong } = await import('./views/song.js'); openSong(s.id); }
    });
    draw();
  }, () => { unPlayer(); if (url) setTimeout(() => URL.revokeObjectURL(url), 1000); });
}

// ── recording in the iPhone's own Voice Memos (keeps going with the screen locked), through a Shortcut
export const VM_SHORTCUT = 'הקלטת ג׳אם';
const runShortcut = () => { location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(VM_SHORTCUT); };

export function vmHelpHTML() {
  return `<ol class="vm-steps">
    <li>פותחים את אפליקציית <b>קיצורים</b> (Shortcuts) ולוחצים <b>＋</b> ליצירת קיצור חדש.</li>
    <li><b>הוספת פעולה</b> ← מחפשים <b>רשמקול</b> (Voice Memos) ובוחרים את פעולת ההקלטה. אם אין כזו בגרסה שלך, בוחרים <b>הקלט שמע</b> ואחריה <b>שמור קובץ</b>.</li>
    <li>קוראים לקיצור בדיוק: <b class="vm-name">${esc(VM_SHORTCUT)}</b></li>
    <li>זהו. מעכשיו "הקלט ברשמקול" מפעיל אותו. בסוף מחזירים את ההקלטה לשיר עם <b>ייבוא הקלטה</b> (משתפים מרשמקול ל"שמור בקבצים", ואז בוחרים אותה מכאן).</li>
  </ol>`;
}

/** first time: how to set it up; after that: straight to the shortcut */
export async function recordInVoiceMemos(force = false) {
  if (!force && await db.kvGet('vmReady', false)) { runShortcut(); return; }
  modal(`<h2>🎙️ הקלטה ברשמקול</h2>
    <p class="muted" style="margin-top:0">רשמקול ממשיכה להקליט גם כשהמסך נעול. מגדירים פעם אחת קיצור קטן:</p>
    ${vmHelpHTML()}
    <div class="row"><button class="btn primary" data-vmgo>הגדרתי, הפעל</button><button class="btn" data-vmno>אחר כך</button></div>`, (m, close) => {
    m.querySelector('[data-vmgo]').onclick = async () => { await db.kvSet('vmReady', true); close(); runShortcut(); };
    m.querySelector('[data-vmno]').onclick = close;
  });
}

/** bring a recording file (from Voice Memos via Files, or anywhere) into a song */
export function importRecording(song) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'audio/*,.m4a,.mp3,.wav,.aac,.caf,.webm';
    inp.onchange = async () => {
      const f = inp.files[0];
      if (!f) { resolve(null); return; }
      const item = { id: db.uid(), sessionId: null, songId: song.id, type: 'audio', name: f.name || `${song.title}.m4a`, mime: f.type || 'audio/mp4', size: f.size, blob: f, createdAt: new Date().toISOString(), imported: true };
      await db.put('media', item);
      toast('ההקלטה נוספה לשיר 🎙️');
      emit({ type: 'saved', item, song });
      refresh();
      resolve(item);
    };
    inp.click();
  });
}
