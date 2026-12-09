// 🎙️ One recording player for the whole app (home "latest recordings" and the song sheet's recordings tab).
// Row: [art] name · date · time, waveform, round ▶, share + ⋯ menu (rename, download, M4R, MP3, delete).
// Swipe the row: left → delete (with "בטל" in the toast), right → download.
import * as db from './db.js';
import { loadDraft, saveDraft } from './jamdraft.js';
import { esc, toast, modal } from './ui.js';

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
    else d.media = d.media.map((x) => (x.id === r.id ? { ...x, name: r.name } : x));
    await saveDraft(d);
  } else if (op === 'del') await db.del('media', r.id);
  else await db.put('media', plain);
}

export const removeRec = (r) => store(r, 'del');
export const restoreRec = (r) => store(r, 'add');

const ICON_DL = '📥', ICON_DEL = '🗑️';

/** HTML for one row. o: { url, sub, lead (html for the start: art), big } */
export function recRow(r, i, o) {
  const bars = waveBars(r.id, o.big ? 46 : 30).map((h) => `<i style="height:${h}%"></i>`).join('');
  const ext = extOf(r), nm = safeFile(baseName(r)), u = o.url;
  const acts = `<span class="sm-racts"><button class="sm-rb" data-share aria-label="שיתוף">📤</button>
    <span class="sm-dd"><button class="sm-rb" data-rdd aria-label="עוד להקלטה" aria-haspopup="menu"><i class="sm-dots"></i></button><span class="sm-menu end" role="menu">
      <button role="menuitem" data-rename>✏️ שינוי שם</button>
      <a role="menuitem" href="${u}" download="${esc(nm)}.${ext}" data-dl>📥 הורדה (${ext.toUpperCase()})</a>
      ${ext === 'm4a' ? `<a role="menuitem" href="${u}" download="${esc(nm)}.m4r">🔔 הורדה כרינגטון (M4R)</a>` : ''}
      ${ext !== 'mp3' ? `<button role="menuitem" data-mp3>🎵 הורדה כ-MP3</button>` : ''}
      <hr><button role="menuitem" class="sm-red" data-delrec>🗑️ מחיקת ההקלטה</button></span></span></span>`;
  const play = `<button class="sm-play${o.big ? '' : ' sm'}" data-pp aria-label="ניגון"><span class="pi">▶</span><span class="pa">❚❚</span></button>`;
  const inner = o.big
    ? `<div class="sm-rp big" data-rp><audio preload="metadata" src="${u}"></audio>
        <div class="sm-rtop"><span class="grow"><b>${esc(o.title || baseName(r))}</b><small>${esc(o.sub)}</small></span>${acts}</div>
        <div class="sm-wave" data-wave>${bars}</div>
        <div class="sm-rctl">${play}<span class="sm-tm"><b data-cur>0:00</b> / <span data-dur>–:––</span></span><span class="grow"></span><button class="sm-spd" data-spd>1×</button></div></div>`
    : `<div class="sm-rp rp-row" data-rp><audio preload="metadata" src="${u}"></audio>${o.lead || ''}
        <span class="grow sm-rmid"><b>${esc(o.title || baseName(r))}</b><small class="muted">${esc(o.sub)} · <span data-cur dir="ltr">–:––</span></small><span class="sm-wave sm" data-wave>${bars}</span></span>
        ${play}${acts}</div>`;
  return `<div class="rsw" data-ri="${i}"><div class="rsw-bg del" aria-hidden="true"><span>${ICON_DEL}<b>מחיקה</b></span></div><div class="rsw-bg dl" aria-hidden="true"><span>${ICON_DL}<b>הורדה</b></span></div>${inner}</div>`;
}

/** wire every row in root. o: { recs: () => array, changed: async () => void (reload + redraw) } */
export function mountRecs(root, o) {
  const recOf = (el) => o.recs()[+el.closest('[data-ri]').dataset.ri];
  const audios = () => root.querySelectorAll('[data-rp] audio');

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
    au.addEventListener('play', () => { audios().forEach((x) => x !== au && x.pause()); rp.classList.add('on'); });
    au.addEventListener('pause', () => rp.classList.remove('on'));
    au.addEventListener('ended', () => { rp.classList.remove('on'); au.currentTime = 0; paint(); });
    rp.querySelector('[data-pp]').onclick = (e) => { e.stopPropagation(); au.paused ? au.play() : au.pause(); };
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
    audios().forEach((a) => a.pause());
    if (wrap) await collapse(wrap);
    await store(r, 'del');
    await o.changed();
    toastUndo(`"${baseName(r)}" נמחקה`, async () => { await store(r, 'add'); await o.changed(); toast('ההקלטה חזרה ✅'); });
  };
  const closeMenus = (except) => root.querySelectorAll('.sm-racts .sm-dd.open').forEach((d) => d !== except && d.classList.remove('open'));
  root.onclick = async (e) => {
    const dd = e.target.closest('[data-rdd]');
    if (dd) { e.stopPropagation(); const box = dd.parentElement; closeMenus(box); box.classList.toggle('open'); return; }
    if (e.target.closest('.sm-racts a')) { closeMenus(); return; }
    const act = e.target.closest('[data-share], [data-rename], [data-mp3], [data-delrec]');
    closeMenus();
    if (!act) return;
    e.stopPropagation();
    const r = recOf(act);
    if (act.matches('[data-share]')) {
      const file = new File([r.blob], `${safeFile(baseName(r))}.${extOf(r)}`, { type: r.mime || r.blob.type });
      try {
        if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: baseName(r) });
        else { download(r); }
      } catch (err) { if (err?.name !== 'AbortError') toast('השיתוף לא הצליח'); }
    } else if (act.matches('[data-rename]')) {
      modal(`<h2>שם להקלטה</h2><input class="input" data-nm maxlength="80" value="${esc(baseName(r))}" aria-label="שם ההקלטה">
        <div class="row" style="margin-top:12px"><button class="btn primary" data-ok>שמירה</button><button class="btn ghost" data-no>ביטול</button></div>`, (mm, cl) => {
        const inp = mm.querySelector('[data-nm]');
        setTimeout(() => { inp.focus(); inp.select(); }, 60);
        const ok = async () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } r.name = `${v}.${extOf(r)}`; cl(); await store(r, 'put'); await o.changed(); toast('השם עודכן'); };
        mm.querySelector('[data-ok]').onclick = ok;
        inp.onkeydown = (ev) => ev.key === 'Enter' && ok();
        mm.querySelector('[data-no]').onclick = cl;
      });
    } else if (act.matches('[data-mp3]')) {
      toast('ממיר ל-MP3… זה לוקח כמה שניות');
      try {
        const { toMp3 } = await import('./mp3.js');
        const out = await toMp3(r.blob);
        download({ ...r, blob: out, name: `${baseName(r)}.mp3` });
        toast(`ה-MP3 מוכן (${fmtSize(out.size)}) 🎵`);
      } catch (err) { console.warn(err); toast('ההמרה ל-MP3 לא הצליחה בטלפון הזה'); }
    } else if (act.matches('[data-delrec]')) remove(r, act.closest('.rsw'));
  };
  const outside = (e) => { if (!e.target.closest('.sm-racts')) closeMenus(); };
  document.addEventListener('pointerdown', outside, true);

  // ── swipe: left deletes, right downloads
  root.querySelectorAll('.rsw').forEach((wrap) => {
    const row = wrap.querySelector('[data-rp]');
    row.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || e.target.closest('.sm-racts, [data-spd]')) return;
      const x0 = e.clientX, y0 = e.clientY, W = wrap.offsetWidth, TH = Math.min(120, W * .32);
      let axis = null, dx = 0, armed = 0;
      const set = (x, anim) => {
        row.style.transition = anim ? 'transform .26s cubic-bezier(.2,.8,.2,1)' : 'none';
        row.style.transform = x ? `translateX(${x}px)` : '';
        wrap.classList.toggle('to-del', x < 0); wrap.classList.toggle('to-dl', x > 0);
        wrap.style.setProperty('--sp', Math.min(1, Math.abs(x) / TH).toFixed(3)); wrap.style.setProperty('--sx', Math.round(Math.abs(x)));
        const a = x <= -TH ? -1 : x >= TH ? 1 : 0;
        if (a !== armed) { armed = a; wrap.classList.toggle('armed', !!a); if (a) navigator.vibrate?.(12); }
      };
      const move = (ev) => {
        const mx = ev.clientX - x0, my = ev.clientY - y0;
        if (!axis) { if (Math.abs(mx) < 8 && Math.abs(my) < 8) return; axis = Math.abs(mx) > Math.abs(my) * 1.2 ? 'x' : 'y'; if (axis === 'x') wrap.classList.add('dragging'); }
        if (axis !== 'x') return;
        ev.preventDefault();
        dx = mx; if (Math.abs(dx) > TH) dx = Math.sign(dx) * (TH + (Math.abs(dx) - TH) * .45);
        set(dx, false);
      };
      const up = () => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        wrap.classList.remove('dragging');
        if (axis !== 'x') return;
        const stop = (ce) => { ce.stopPropagation(); ce.preventDefault(); };
        wrap.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => wrap.removeEventListener('click', stop, { capture: true }), 60);
        const r = recOf(wrap);
        if (armed < 0) { set(-W, true); remove(r, wrap); return; }
        if (armed > 0) { download(r); }
        set(0, true); setTimeout(() => wrap.classList.remove('to-del', 'to-dl', 'armed'), 280);
      };
      window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
  });
  return () => document.removeEventListener('pointerdown', outside, true);
}

function collapse(wrap) {
  return new Promise((res) => {
    wrap.style.height = wrap.offsetHeight + 'px'; void wrap.offsetHeight;
    wrap.classList.add('gone'); wrap.style.height = '0px';
    setTimeout(res, 240);
  });
}

/** a toast with a "בטל" button that stays a little longer */
export function toastUndo(msg, onUndo, ms = 5000) {
  const t = document.querySelector('#toast');
  t.classList.remove('ok', 'show'); void t.offsetWidth;
  t.innerHTML = `<span>${esc(msg)}</span><button class="toast-undo" type="button">בטל</button>`;
  t.classList.add('show', 'has-act');
  clearTimeout(t._h);
  const hide = () => { t.classList.remove('show', 'has-act'); };
  t._h = setTimeout(hide, ms);
  t.querySelector('.toast-undo').onclick = () => { clearTimeout(t._h); hide(); onUndo(); };
}
