// 🎙️ One recording player for the whole app (home "latest recordings" and the song sheet's recordings tab).
// Row: [art] name · date · time, waveform, round ▶, swipe right: download · share · ⋯ עוד (sheet: rename, download, M4R, MP3, delete).
// Swipe the row: left → delete (with "בטל" in the toast), right → download.
import * as db from './db.js';
import { loadDraft, saveDraft } from './jamdraft.js';
import { esc, toast, modal, liftToast, stars } from './ui.js';
import { setupSwipe, collapseRow } from './swipe.js';

export const fmtSec = (t) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '–:––');
export const extOf = (r) => ((r.name || '').match(/\.(\w{2,4})$/)?.[1] || ((r.mime || r.blob?.type || '').includes('mp4') ? 'm4a' : 'webm')).toLowerCase();
export const baseName = (r) => (r.name || 'הקלטה').replace(/\.\w{2,4}$/, '');
export const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(b / 1024))}KB`);
export const safeFile = (n) => n.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'הקלטה';

/** a stable, pretty waveform for a recording (we don't decode the audio just to draw bars) */
export function waveBars(seed, n) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const out = [];
  for (let i = 0; i < n; i++) { h = Math.imul(h ^ (h >>> 13), 1274126177); const r = ((h >>> 0) % 1000) / 1000; out.push(Math.round(22 + 78 * Math.abs(Math.sin(i * .45 + r * 2)) * (.55 + r * .45))); }
  return out;
}

/** all recordings: saved ones plus the running jam's (inDraft) */
export async function loadAllRecs(filter = () => true) {
  return [...(await db.getAll('media')), ...((await loadDraft())?.media || []).map((x) => ({ ...x, inDraft: true }))]
    .filter((m) => m.type === 'audio' && m.blob && filter(m))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

/** save / remove / put back a recording where it lives: the running jam's draft, or the saved media */
async function store(r, op) {
  const { inDraft, ...plain } = r;
  if (inDraft) {
    const d = await loadDraft(); if (!d) return;
    if (op === 'del') d.media = d.media.filter((x) => x.id !== r.id);
    else if (op === 'add') { if (!d.media.some((x) => x.id === r.id)) d.media.push(plain); }
    else d.media = d.media.map((x) => (x.id === r.id ? { ...x, name: r.name, rating: r.rating, hero: r.hero } : x));
    await saveDraft(d);
  } else if (op === 'del') await db.del('media', r.id);
  else await db.put('media', plain);
}

/** delete a recording and hand back a copy that can be put back ("בטל").
 *  On iPhone a Blob read from IndexedDB points at the stored file, which goes away with the record,
 *  so the audio is copied into memory before the delete. */
export async function removeRec(r) {
  let snap = r;
  try { snap = { ...r, blob: new Blob([await r.blob.arrayBuffer()], { type: r.blob.type || r.mime || 'audio/webm' }) }; } catch (e) { console.warn(e); }
  await store(r, 'del');
  return snap;
}
export async function restoreRec(snap) {
  try { await store(snap, 'add'); return true; } catch (e) { console.warn(e); toast('לא הצלחתי להחזיר את ההקלטה'); return false; }
}

/** the song's hero recording: one per song, pinned on top of its recordings and kept from being deleted */
export async function setHero(r, on) {
  if (on) for (const x of await loadAllRecs((m) => m.songId === r.songId && m.hero && m.id !== r.id)) { x.hero = false; await store(x, 'put'); }
  r.hero = !!on;
  await store(r, 'put');
}
/** hero first, then the rest newest first (loadAllRecs order) */
export const heroFirst = (recs) => [...recs.filter((r) => r.hero), ...recs.filter((r) => !r.hero)];

/** HTML for one row. o: { url, sub, lead (html for the start: art), big } */
export function recRow(r, i, o) {
  const bars = waveBars(r.id, o.big ? 46 : 30).map((h) => `<i style="height:${h}%"></i>`).join('');
  const ext = extOf(r), nm = safeFile(baseName(r)), u = o.url;
  const rate = `<span class="rec-stars">${stars(r.rating || 0, 'data-rrate title="כמה ההקלטה טובה"')}</span>`;
  const pin = r.hero ? '<span class="rec-pin" title="מוצמדת למעלה">📌</span>' : '';
  const fresh = r.createdAt && Date.now() - new Date(r.createdAt) < 10000 ? ' rec-new' : ''; // just saved: lands with a flash
  const play = `<button class="sm-play${o.big ? '' : ' sm'}" data-pp aria-label="ניגון"><span class="pi">▶</span><span class="pa">❚❚</span></button>`;
  const inner = o.big
    ? `<div class="sm-rp big${o.compact ? ' compact' : ''}${fresh}" data-rp><audio preload="metadata" src="${u}"></audio>
        <div class="sm-rtop"><span class="grow"><b>${esc(o.title || baseName(r))}</b><small>${esc(o.sub)}</small>${o.compact ? '' : rate}</span>${r.hero ? '<span class="rec-herotag">📌 מוצמדת</span>' : ''}</div>
        <div class="sm-wave" data-wave>${bars}</div>
        <div class="sm-rctl">${play}<span class="sm-tm"><b data-cur>0:00</b> / <span data-dur>–:––</span></span><span class="grow"></span>${o.compact ? rate.replace('class="rec-stars"', 'class="rec-stars" dir="rtl"') : '<button class="sm-spd" data-spd>1×</button>'}</div></div>`
    : `<div class="sm-rp rp-row${fresh}" data-rp><audio preload="metadata" src="${u}"></audio>${o.lead || ''}
        <span class="grow sm-rmid"><b>${pin}${esc(o.title || baseName(r))}</b><small class="muted">${esc(o.sub)} · <span data-cur dir="ltr">–:––</span></small>${rate}<span class="sm-wave sm" data-wave>${bars}</span></span>
        ${play}</div>`;
  // the same swipe row as the songs list (swipe.js): left reveals מחק (all the way = delete), right reveals הורדה · שיתוף · עוד (the menu)
  return `<div class="swipe rsw" data-swipe="${i}" data-ri="${i}" data-rid="${esc(r.id)}">
    <div class="sw-act sw-start"><button class="sw-btn sw-dl" data-swdl>📥<small>הורדה</small></button><button class="sw-btn sw-share" data-share>📤<small>שיתוף</small></button><button class="sw-btn sw-more" data-rmore aria-haspopup="dialog">⋯<small>עוד</small></button></div>
    ${r.hero ? '' : '<div class="sw-act sw-end"><button class="sw-btn sw-del" data-delrec>🗑️<small>מחק</small></button></div>'}${inner.replace('class="sm-rp', 'class="sw-row sm-rp')}</div>`;
}

/** wire every row in root. o: { recs: () => array, changed: async () => void (reload + redraw) } */
export function mountRecs(root, o) {
  const recOf = (el) => o.recs()[+el.closest('[data-ri]').dataset.ri];
  const audios = () => root.querySelectorAll('[data-rp] audio');
  // iPhone: a recording read back from IndexedDB often won't load from its blob: URL (the stored file can't be
  // streamed), so the audio element errors and ▶ does nothing. A copy of the bytes in memory plays fine.
  const memUrls = [];
  const toMemory = async (au, rp) => {
    if (au.dataset.mem) return false;
    const r = recOf(rp); if (!r?.blob) return false;
    au.dataset.mem = '1';
    try {
      const type = String(r.blob.type || r.mime || 'audio/mp4').split(';')[0];
      const u = URL.createObjectURL(new Blob([await r.blob.arrayBuffer()], { type }));
      memUrls.push(u); au.src = u; au.load();
      return true;
    } catch (e) { console.warn('rec copy', e); return false; }
  };

  // ── playback: one at a time; the waveform fills as it plays and a tap on it jumps there
  root.querySelectorAll('[data-rp]').forEach((rp) => {
    const au = rp.querySelector('audio'), bars = [...rp.querySelectorAll('[data-wave] i')];
    const cur = rp.querySelector('[data-cur]'), dur = rp.querySelector('[data-dur]');
    const paint = () => {
      const d = au.duration, k = Number.isFinite(d) && d > 0 ? Math.round(bars.length * au.currentTime / d) : 0;
      bars.forEach((b, j) => b.classList.toggle('on', j < k));
      if (dur) { cur.textContent = fmtSec(au.currentTime); dur.textContent = fmtSec(d); }
      else cur.textContent = au.currentTime > 0 && !au.ended ? `${fmtSec(au.currentTime)} / ${fmtSec(d)}` : fmtSec(d);
    };
    ['timeupdate', 'loadedmetadata', 'durationchange'].forEach((ev) => au.addEventListener(ev, paint));
    au.addEventListener('error', () => { toMemory(au, rp); }); // fixed before the first tap, as a rule
    au.addEventListener('play', () => { audios().forEach((x) => x !== au && x.pause()); rp.classList.add('on', 'tg'); });
    au.addEventListener('pause', () => { rp.classList.remove('on'); rp.classList.add('tg'); });
    au.addEventListener('ended', () => { rp.classList.remove('on'); au.currentTime = 0; paint(); });
    rp.querySelector('[data-pp]').onclick = async (e) => {
      e.stopPropagation();
      if (!au.paused) { au.pause(); return; }
      try { await au.play(); } catch (err) {
        if (err?.name !== 'AbortError' && (await toMemory(au, rp))) { try { await au.play(); return; } catch (e2) { err = e2; } }
        console.warn('rec play', err);
        if (err?.name !== 'AbortError') toast(err?.name === 'NotAllowedError' ? 'הטלפון חסם את הניגון. נסו ללחוץ שוב ▶' : 'לא הצלחתי לנגן את ההקלטה הזו');
      }
    };
    rp.querySelector('[data-wave]').onclick = (e) => { e.stopPropagation(); const d = au.duration; if (!Number.isFinite(d)) return; const r = e.currentTarget.getBoundingClientRect(); au.currentTime = d * Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); paint(); };
    const spd = rp.querySelector('[data-spd]');
    if (spd) spd.onclick = (e) => { e.stopPropagation(); const s = [1, 1.25, 1.5, .75]; const n = s[(s.indexOf(au.playbackRate) + 1) % s.length]; au.playbackRate = n; spd.textContent = n + '×'; };
  });

  // ── actions
  const download = (r) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(r.blob); a.download = `${safeFile(baseName(r))}.${extOf(r)}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast('ההקלטה ירדה למכשיר 📥');
  };
  const remove = async (r, wrap) => {
    if (r.hero) { toast('ההקלטה מוצמדת למעלה. בטלו את ההצמדה כדי למחוק אותה 📌'); return; }
    audios().forEach((a) => a.pause());
    if (wrap) await collapseRow(wrap);
    const snap = await removeRec(r);
    await o.changed();
    toastUndo(`"${baseName(r)}" נמחקה`, async () => { if (!(await restoreRec(snap))) return; await o.changed(); showBack(r.id); toast('ההקלטה חזרה ✅'); });
  };
  // ⋯ עוד (in the swipe): the app's sheet with the rest of the actions
  const openMore = (r, wrap) => {
    const ext = extOf(r), nm = safeFile(baseName(r)), u = URL.createObjectURL(r.blob);
    modal(`<h2>${esc(baseName(r))}</h2><div class="list rec-more">
      <button class="item" data-m="rename"><span class="art">✏️</span><span class="grow"><span class="t">שינוי שם</span></span></button>
      <a class="item" href="${u}" download="${esc(nm)}.${ext}" data-m="dl"><span class="art">📥</span><span class="grow"><span class="t">הורדה (${ext.toUpperCase()})</span></span></a>
      ${ext === 'm4a' ? `<a class="item" href="${u}" download="${esc(nm)}.m4r" data-m="dl"><span class="art">🔔</span><span class="grow"><span class="t">הורדה כרינגטון (M4R)</span></span></a>` : ''}
      ${ext !== 'mp3' ? `<button class="item" data-m="mp3"><span class="art">🎵</span><span class="grow"><span class="t">הורדה כ-MP3</span></span></button>` : ''}
      ${o.pin ? `<button class="item" data-m="pin"><span class="art">📌</span><span class="grow"><span class="t">${r.hero ? 'ביטול ההצמדה' : 'הצמדה למעלה'}</span><span class="s">${r.hero ? 'תחזור לרשימה לפי התאריך, ואפשר יהיה למחוק אותה' : 'ההקלטה הראשית של השיר: תמיד למעלה, ולא נמחקת בטעות'}</span></span></button>` : ''}
      ${r.hero ? '' : '<button class="item sm-red" data-m="del"><span class="art">🗑️</span><span class="grow"><span class="t">מחיקת ההקלטה</span></span></button>'}</div>`, (m, close) => {
      m.onclick = (ev) => {
        const b = ev.target.closest('[data-m]'); if (!b) return;
        const k = b.dataset.m;
        setTimeout(() => { close(); setTimeout(() => URL.revokeObjectURL(u), 60000); }, k === 'dl' ? 50 : 0);
        if (k === 'rename') rename(r); else if (k === 'mp3') mp3(r); else if (k === 'del') remove(r, wrap);
        else if (k === 'pin') { const on = !r.hero; setHero(r, on).then(async () => { await o.changed(); toast(on ? 'ההקלטה הוצמדה למעלה 📌' : 'ההצמדה בוטלה'); }); }
      };
    });
  };
  const rename = (r) => modal(`<h2>שם להקלטה</h2><input class="input" data-nm maxlength="80" value="${esc(baseName(r))}" aria-label="שם ההקלטה">
        <div class="row" style="margin-top:12px"><button class="btn primary" data-ok>שמירה</button><button class="btn ghost" data-no>ביטול</button></div>`, (mm, cl) => {
    const inp = mm.querySelector('[data-nm]');
    setTimeout(() => { inp.focus(); inp.select(); }, 60);
    const ok = async () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } r.name = `${v}.${extOf(r)}`; cl(); await store(r, 'put'); await o.changed(); toast('השם עודכן'); };
    mm.querySelector('[data-ok]').onclick = ok;
    inp.onkeydown = (ev) => ev.key === 'Enter' && ok();
    mm.querySelector('[data-no]').onclick = cl;
  });
  const mp3 = async (r) => {
    toast('ממיר ל-MP3… זה לוקח כמה שניות');
    try {
      const { toMp3 } = await import('./mp3.js');
      const out = await toMp3(r.blob);
      download({ ...r, blob: out, name: `${baseName(r)}.mp3` });
      toast(`ה-MP3 מוכן (${fmtSize(out.size)}) 🎵`);
    } catch (err) { console.warn(err); toast('ההמרה ל-MP3 לא הצליחה בטלפון הזה'); }
  };
  root.onclick = async (e) => {
    const star = e.target.closest('[data-rrate] [data-star]');
    if (star) {
      e.stopPropagation();
      const r = recOf(star), v = +star.dataset.star;
      r.rating = r.rating === v ? 0 : v;
      star.closest('[data-rrate]').querySelectorAll('[data-star]').forEach((b) => b.classList.toggle('on', +b.dataset.star <= r.rating));
      navigator.vibrate?.(15);
      await store(r, 'put');
      return;
    }
    const act = e.target.closest('[data-share], [data-swdl], [data-rmore], [data-delrec]');
    if (!act) return;
    e.stopPropagation();
    const r = recOf(act);
    if (act.matches('[data-swdl]')) download(r);
    else if (act.matches('[data-share]')) {
      const file = new File([r.blob], `${safeFile(baseName(r))}.${extOf(r)}`, { type: r.mime || r.blob.type });
      try {
        if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: baseName(r) });
        else { download(r); }
      } catch (err) { if (err?.name !== 'AbortError') toast('השיתוף לא הצליח'); }
    } else if (act.matches('[data-rmore]')) openMore(r, act.closest('.rsw'));
    else if (act.matches('[data-delrec]')) remove(r, act.closest('.rsw'));
  };

  // ── swipe: the app's list swipe (as in the songs list)
  const sw = setupSwipe(root, {
    onFullLeft: async (i, wrap) => { const r = o.recs()[+i]; if (r.hero) return false; await remove(r, wrap); return true; },
    onBlockedLeft: (i) => { if (o.recs()[+i]?.hero) toast('ההקלטה מוצמדת למעלה. בטלו את ההצמדה כדי למחוק אותה 📌'); },
  });
  return () => { sw.destroy(); memUrls.splice(0).forEach((u) => URL.revokeObjectURL(u)); };
}

/** after "בטל": bring the restored row into view and light it up for a moment */
export function showBack(id) {
  const row = [...document.querySelectorAll('.rsw[data-rid]')].reverse().find((x) => x.dataset.rid === String(id));
  if (!row) return;
  row.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  row.classList.remove('back'); void row.offsetWidth; row.classList.add('back');
  setTimeout(() => row.classList.remove('back'), 1600);
}

/** a toast with a "בטל" button that stays a little longer */
export function toastUndo(msg, onUndo, ms = 5000) {
  const t = document.querySelector('#toast');
  t.classList.remove('ok', 'show'); void t.offsetWidth;
  t.innerHTML = `<span>${esc(msg)}</span><button class="toast-undo" type="button">בטל</button>`;
  liftToast(t);
  t.classList.add('show', 'has-act');
  clearTimeout(t._h);
  const hide = () => { t.classList.remove('show', 'has-act'); };
  t._h = setTimeout(hide, ms);
  t.querySelector('.toast-undo').onclick = () => { clearTimeout(t._h); hide(); onUndo(); };
}
