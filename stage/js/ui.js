import { settle } from './viewport.js';
import { searchLocal, searchOnline, ensureSong, songKey, artworkFor, allSongs, isHebrew } from './store.js';
import { togglePreview, stopPreview, playingUrl, reattach } from './preview.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let refresher = () => {};
export const setRefresher = (fn) => { refresher = fn; };
// a redraw while a full-screen search is open would replace the page under it and close it mid-use
// (lyrics found for a song just added with ＋ used to do that): it waits until the search closes
let refreshLater = false;
export const refresh = () => { if (document.body.classList.contains('search-open')) { refreshLater = true; return; } return refresher(); };

export function toast(msg) {
  const t = $('#toast');
  // success messages (ending with ✅) get a green check that draws itself instead of the emoji
  const ok = /✅\s*$/.test(msg);
  t.classList.toggle('ok', ok); t.classList.remove('has-act');
  t.innerHTML = (ok ? '<svg class="tick" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="11"/><path d="M8 13.5l3.2 3.2L18 9.8"/></svg>' : '') + `<span>${esc(ok ? msg.replace(/\s*✅\s*$/, '') : msg)}</span>`;
  t.classList.remove('show'); void t.offsetWidth;
  liftToast(t);
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 2400);
}

export function modal(html, onMount, onClose) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `<div class="modal"><button class="modal-close" aria-label="סגור">✕</button>${html}</div>`;
  $('#modal-root').appendChild(wrap);
  // phones: the sheet slides back down while the page behind grows back (see setupSheetStack)
  const close = () => {
    if (!wrap.isConnected || wrap.classList.contains('closing')) return;
    wrap.classList.add('closing');
    const sheet = wrap.querySelector('.modal');
    if (wrap._shrink?.(() => { wrap.remove(); onClose?.(); })) return; // grew out of a card: shrinks back into it
    if (!sheetMotion()) { wrap.remove(); onClose?.(); return; }
    sheet.style.animation = 'none';
    sheet.style.transition = 'transform .26s cubic-bezier(.4,0,1,1)';
    sheet.style.transform = 'translateY(105%)';
    wrap.style.transition = 'background .26s'; wrap.style.background = 'rgba(5,2,10,0)';
    setTimeout(() => { wrap.remove(); onClose?.(); }, 260);
  };
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('.modal-close')) close(); });
  onMount?.(wrap.querySelector('.modal'), close);
  swipeToClose(wrap, close);
  return close;
}

const sheetMotion = () => matchMedia('(max-width: 639px)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches;

/** "card over card": while a bottom sheet is open on a phone, the page behind shrinks a little and moves down,
 *  like iOS sheets. Every layer (top bar, view, tab bar, background) scales around the middle of the screen,
 *  so together they read as one card. */
export function setupSheetStack() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  const card = document.createElement('div');
  card.id = 'stage-card';
  document.body.prepend(card);
  const layers = () => [document.querySelector('.topbar'), document.getElementById('view'), document.querySelector('.tabbar'), card, document.querySelector('.rec-strip')].filter(Boolean);
  let on = false, t = 0;
  const sync = () => {
    const want = sheetMotion() && !!root.querySelector(':scope > .modal-backdrop:not(.closing):not(.grow-wrap)');
    if (want === on) return;
    on = want;
    clearTimeout(t);
    if (on) {
      for (const el of layers()) { const r = el.getBoundingClientRect(); el.style.transformOrigin = `${innerWidth / 2 - r.left}px ${innerHeight / 2 - r.top}px`; }
      document.documentElement.classList.add('sheet-stack');
    } else {
      document.documentElement.classList.remove('sheet-stack');
      t = setTimeout(() => layers().forEach((el) => { el.style.transformOrigin = ''; }), 500);
    }
  };
  new MutationObserver(sync).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}

/** pull a bottom sheet down from the top to close it (only when it's scrolled to the top, so normal scrolling still works) */
function swipeToClose(wrap, close) {
  const sheet = wrap.querySelector('.modal');
  let y0 = 0, x0 = 0, t0 = 0, dy = 0, on = false, decided = false;
  // is anything between the finger and the sheet scrolled down? then this touch is a scroll, not a pull
  const scrolled = (el) => { for (let n = el; n && n !== wrap; n = n.parentElement) if (n.scrollTop > 0) return true; return false; };
  sheet.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || matchMedia('(min-width: 640px)').matches || sheet.classList.contains('is-editing')) return; // never closes mid-edit
    const t = e.target;
    if (t.closest('input, textarea, select, [contenteditable], input[type=range], .sm-menu') || scrolled(t)) return;
    on = true; decided = false; dy = 0;
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = performance.now();
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (!on) return;
    if (e.touches.length > 1) { on = false; sheet.style.transform = ''; wrap.style.background = ''; return; } // a pinch, not a pull
    const d = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
    if (!decided) {
      if (Math.abs(d) < 8 && Math.abs(dx) < 8) return;
      decided = true;
      if (d <= 0 || Math.abs(dx) > Math.abs(d)) { on = false; return; } // up or sideways: let it scroll
      sheet.style.transition = 'none'; sheet.style.animation = 'none';
    }
    dy = Math.max(0, d);
    e.preventDefault();
    sheet.style.transform = `translateY(${dy}px)`;
    wrap.style.background = `rgba(5,2,10,${Math.max(0.15, 0.7 - dy / 600)})`;
  }, { passive: false });
  const end = () => {
    if (!on) return;
    on = false;
    if (!decided) return;
    const v = dy / Math.max(1, performance.now() - t0);
    sheet.style.transition = 'transform .22s cubic-bezier(.2,.8,.3,1)';
    if (dy > Math.min(140, sheet.offsetHeight * 0.25) || (dy > 50 && v > 0.6)) {
      sheet.style.transform = 'translateY(100%)';
      wrap.style.transition = 'background .22s'; wrap.style.background = 'rgba(5,2,10,0)';
      setTimeout(close, 200);
    } else {
      sheet.style.transform = ''; wrap.style.background = '';
      setTimeout(() => { sheet.style.transition = ''; }, 240);
    }
  };
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
}

export function confirmDialog(msg, okText = 'כן, למחוק') {
  return new Promise((resolve) => {
    let ok = false;
    modal(`<h2>רגע…</h2><p>${esc(msg)}</p><div class="row"><button class="btn danger" data-ok>${esc(okText)}</button><button class="btn" data-no>ביטול</button></div>`,
      (m, close) => {
        m.querySelector('[data-ok]').onclick = () => { ok = true; close(); };
        m.querySelector('[data-no]').onclick = close;
      },
      () => resolve(ok));
  });
}

export function stars(value, attr = '') {
  return `<span class="stars" ${attr} title="כמה אני אוהב את השיר">${[1, 2, 3, 4, 5]
    .map((n) => `<button type="button" data-star="${n}" class="${n <= value ? 'on' : ''}" aria-label="${n}">★</button>`).join('')}</span>`;
}

const EMOJI = ['🎸', '🎤', '🎶', '🥁', '🎹', '🎻', '🎺', '🪕'];
/** Apple covers come in any size: ask for a bigger one where the picture is big (stored ones are 120×120) */
export const artSize = (url, px) => (url && /mzstatic\.com/.test(url) ? url.replace(/\/\d+x\d+(bb)?(\.\w+)$/, `/${px}x${px}bb$2`) : url);

export function songArt(s, cls = '') {
  if (s?.artwork) return `<img class="art ${cls}" src="${esc(/\blg\b/.test(cls) ? artSize(s.artwork, 300) : s.artwork)}" alt="" loading="lazy">`;
  const e = EMOJI[[...(s?.title || 'x')].reduce((a, c) => a + c.charCodeAt(0), 0) % EMOJI.length];
  return `<span class="art ${cls}">${e}</span>`;
}

/** Swap the placeholder .art in each row for the album cover, looked up online (3 at a time). rows[i] belongs to songs[i]. */
export async function hydrateArt(rows, songs) {
  let i = 0;
  const worker = async () => {
    while (i < rows.length) {
      const k = i++, s = songs[k], ph = rows[k]?.querySelector('span.art');
      if (!ph || !s) continue;
      const url = await artworkFor(s);
      if (!url) continue;
      s.artwork = url;
      const im = new Image();
      im.className = ph.className + ' art-in'; im.alt = '';
      im.onload = () => { if (ph.isConnected) ph.replaceWith(im); };
      im.src = url;
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}

export function fmtDate(iso, withYear = true) {
  if (!iso) return '';
  const d = new Date(iso + (iso.length === 10 ? 'T12:00:00' : ''));
  return d.toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
}

export function daysAgo(iso) {
  if (!iso) return null;
  return Math.round((Date.now() - new Date(iso + 'T12:00:00').getTime()) / 86400000);
}

export function songRow(s, extra = '', meta = '') {
  return `<div class="item" data-song="${s.id}">${songArt(s)}<span class="grow"><span class="t">${esc(s.title)}</span><span class="s">${esc(s.artist)}${meta ? ' · ' + meta : ''}</span></span>${extra}</div>`;
}

/** Autocomplete song picker. Local repertoire + seed library first, then Spotify (if connected) or iTunes. */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canDictate = !!SR;

/** Voice dictation into an input (Hebrew / English toggle, remembered). */
export function attachVoice(input, holder) {
  if (!SR) return;
  let lang = localStorage.getItem('jam.voiceLang') || 'he-IL';
  holder.insertAdjacentHTML('beforeend', `<button type="button" class="btn voice-btn" data-voice aria-label="הקלטה קולית">🎤</button><button type="button" class="btn voice-lang" data-vlang>${lang === 'he-IL' ? 'עב' : 'EN'}</button>`);
  const btn = holder.querySelector('[data-voice]'), lb = holder.querySelector('[data-vlang]');
  let rec = null;
  lb.onclick = () => { lang = lang === 'he-IL' ? 'en-US' : 'he-IL'; localStorage.setItem('jam.voiceLang', lang); lb.textContent = lang === 'he-IL' ? 'עב' : 'EN'; };
  btn.onclick = () => {
    if (rec) { rec.stop(); return; }
    rec = new SR();
    rec.lang = lang; rec.interimResults = true; rec.maxAlternatives = 1;
    btn.classList.add('rec'); btn.textContent = '⏺';
    rec.onresult = (e) => {
      input.value = [...e.results].map((r) => r[0].transcript).join(' ').trim();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') toast('ההקלטה הקולית לא זמינה – אפשר להשתמש במיקרופון של המקלדת'); };
    rec.onend = () => { rec = null; btn.classList.remove('rec'); btn.textContent = '🎤'; };
    try { rec.start(); } catch { rec = null; btn.classList.remove('rec'); btn.textContent = '🎤'; }
  };
}

/** opts.multi: show a ＋ on each result that adds it and keeps the list open (to add several songs in a row).
 *  Tapping the ✓ again calls opts.onRemove(song) and turns it back into ＋. */
// iPhone/iPad (newer iPads say they are a Mac): their prev/next/done bar floats over the page above the keyboard
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** LAYERS: a full-screen overlay goes into the browser's top layer (above every page layer, whatever its z-index or
 *  sticky/transform parents), without leaving its place in the page, so focus and the keyboard stay put.
 *  Anything shown while one is open (the toast) is lifted after it, so it stays on top. See CLAUDE.md "Layers". */
export function toTop(el, on) {
  if (!el || typeof el.showPopover !== 'function') return;
  try {
    if (on) { el.setAttribute('popover', 'manual'); if (!el.matches(':popover-open')) el.showPopover(); }
    else if (el.hasAttribute('popover')) { if (el.matches(':popover-open')) el.hidePopover(); el.removeAttribute('popover'); }
  } catch (e) { console.warn('top layer', e); }
}
/** the toast, lifted above an open top-layer overlay (and dropped again once nothing is up there) */
export function liftToast(t = document.getElementById('toast')) {
  // above an open search (top layer) or the full-screen lyrics (play mode), so its undo can be reached
  const up = document.querySelector('.search.full:popover-open, .play-mode');
  if (up) { toTop(t, false); toTop(t, true); } else toTop(t, false);
}

export function songSearch(container, onPick, placeholder = 'חפש שיר או אמן', opts = {}) {
  let timer, seq = 0, items = [];
  const added = new Map(); // songKey → song
  container.innerHTML = `<div class="search${opts.multi ? ' multi' : ''}"><div class="row nowrap search-row"><button type="button" class="search-back" aria-label="סגירת החיפוש">→</button><div class="search-field grow"><input type="search" class="input" placeholder="${esc(placeholder)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"><button type="button" class="search-clear" aria-label="ניקוי" hidden>✕</button></div></div><div class="search-results"></div><div class="search-foot">${opts.multi ? '<button type="button" class="btn primary big search-done" hidden>הוסף שיר</button>' : ''}</div></div>`;
  const root = container.querySelector('.search');
  const input = container.querySelector('input'), box = container.querySelector('.search-results');
  const doneBtn = container.querySelector('.search-done');
  const clearBtn = container.querySelector('.search-clear');
  const syncClear = () => { clearBtn.hidden = !input.value; };
  input.addEventListener('input', syncClear);
  // pointerdown + preventDefault keeps the keyboard open while clearing
  clearBtn.addEventListener('pointerdown', (e) => e.preventDefault());
  clearBtn.addEventListener('click', () => { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); input.focus({ preventScroll: true }); });
  // multi mode: a single song is added by tapping its row (the search closes); the yellow button shows up
  // only once something was picked with ＋, right above the keyboard: "הוסף שיר" / "הוסף N שירים"
  const syncDone = () => {
    if (!doneBtn) return;
    const n = added.size;
    doneBtn.hidden = !n;
    doneBtn.textContent = n > 1 ? `הוסף ${n} שירים` : 'הוסף שיר';
  };
  const hint = () => `<div class="search-hint"><span class="sh-ic" aria-hidden="true">🎶</span><b>${esc(opts.hintTitle || 'איזה שיר להוסיף?')}</b><small>${opts.hint ? esc(opts.hint) : opts.multi ? 'מקלידים שם של שיר או אמן, ולוחצים ＋ כדי להוסיף כמה שירים ברצף' : 'מקלידים שם של שיר או אמן'}</small></div>` + (opts.extra?.() || '');

  // Searching takes the whole screen: the field sits at the top, results fill the middle,
  // and (when adding several songs) the button that closes it stays at the bottom, above the keyboard.
  // keyboard height & visible area come from viewport.js (--kb / --vvt on <html>, class kb-open)
  root.classList.toggle('ios', IOS);
  const open = () => {
    if (root.classList.contains('full')) return;
    settle();
    root.classList.add('full');
    toTop(root, true);
    document.body.classList.add('search-open');
    if (!box.innerHTML) box.innerHTML = hint();
    addEventListener('hashchange', () => { closeList(); close(); }, { once: true });
    if (document.activeElement !== input) input.focus({ preventScroll: true });
  };
  const close = () => {
    stopPreview();
    if (!root.classList.contains('full')) return;
    root.classList.remove('full');
    toTop(root, false);
    document.body.classList.remove('search-open');
    input.blur();
    settle();
    opts.onClose?.();
    if (refreshLater) { refreshLater = false; setTimeout(refresh, 0); }
  };
  input.addEventListener('focus', open);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeList(); close(); } });
  container.querySelector('.search-back').addEventListener('click', () => { closeList(); close(); });

  const closeList = () => { seq++; clearTimeout(timer); input.value = ''; box.innerHTML = ''; added.clear(); syncDone(); syncClear(); };
  doneBtn?.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the keyboard while pressing
  doneBtn?.addEventListener('click', () => {
    const n = added.size;
    closeList(); close();
    if (n) opts.onDone ? opts.onDone(n) : toast(n === 1 ? 'השיר נוסף ✅' : `${n} שירים נוספו ✅`);
  });
  // two different things, kept apart:
  //  · "באוסף" – the song is in our collection (the songs tab); just a tag, it can still be added here
  //  · opts.taken() → ids already in THIS list (the jam, a playlist…): shown greyed out with opts.takenLabel, not addable
  let inLib = new Set(), have = new Set(), lib = [];
  // the same artist written two ways ("Shlomo Artzi" online, "שלמה ארצי" here): online names map to ours,
  // so a song we already have never shows again as a new one to add
  const alias = new Map();
  const aKey = (a) => songKey('', a);
  // the same song under another release name counts as the same: "Come Together (Remastered 2009)",
  // "Here Comes the Sun - 2019 Mix", and "The Beatles" / "Beatles"
  const bareTitle = (t) => String(t || '').replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ').replace(/\s+-\s+.*(remaster|mix|version|live|edit|mono|stereo|acoustic|demo|take|גרסה|הופעה|מיקס|רמיקס).*$/i, '').trim() || t;
  const bareArtist = (a) => String(a || '').replace(/^\s*(the|ה)\s+/i, '');
  const keyOf = (s) => songKey(bareTitle(s.title), bareArtist(alias.get(aKey(s.artist)) || s.artist));
  const loadHave = async () => {
    lib = await allSongs();
    for (const x of lib) if (x.artistAlt) alias.set(aKey(x.artistAlt), x.artist);
    inLib = new Set(lib.map(keyOf));
    const ids = opts.taken ? await opts.taken() : null;
    have = ids ? new Set(lib.filter((x) => ids.has(x.id)).map(keyOf)) : new Set();
  };
  // an online song with the same title as ours, by an artist in Latin letters where ours is in Hebrew: same artist
  const learnAliases = (online) => {
    for (const s of online) {
      if (!s.artist || isHebrew(s.artist) || alias.has(aKey(s.artist))) continue;
      const t = songKey(s.title, '');
      const ours = lib.find((x) => isHebrew(x.artist) && songKey(x.title, '') === t);
      if (ours) alias.set(aKey(s.artist), ours.artist);
    }
  };
  const takenLabel = opts.takenLabel || 'כבר ברשימה';
  attachVoice(input, container.querySelector('.search-row'));
  // songs already in this list (greyed out, not addable) fold into one row at the top: "כבר ברשימת השירים שלך (6)"
  let foldOpen = false;
  box.addEventListener('toggle', (e) => { if (e.target.matches('.r-fold')) foldOpen = e.target.open; }, true);
  const render = (local, online, loading) => {
    items = [...local, ...online];
    const q = input.value.trim();
    const isHave = (s) => opts.multi && have.has(keyOf(s)) && !added.has(songKey(s.title, s.artist));
    const rowOf = (s, i) => {
      const k = songKey(s.title, s.artist), got = added.has(k), dis = opts.multi && !got && have.has(keyOf(s)), mine = s.source === 'mine' || inLib.has(keyOf(s));
      // a song with a 30-second preview: its cover plays it (a ring fills around it), the row itself still picks the song
      const art = s.preview && !dis ? `<button type="button" class="r-pv" data-pv="${i}" aria-label="השמע קטע מהשיר">${songArt(s)}<i aria-hidden="true">▶</i></button>` : songArt(s);
      return `<div role="button" tabindex="${dis ? -1 : 0}" class="result${dis ? ' have' : ''}" data-i="${i}"${dis ? ' aria-disabled="true"' : ''}>${art}<span class="r-text"><b>${esc(s.title)}</b><small>${esc(s.artist)}</small>${s.hit ? `<small class="lyr-hit" dir="auto">🎤 ${esc(s.hit)}</small>` : ''}</span>${dis ? `<span class="badge r-have">${esc(takenLabel)}</span>` : mine ? '<span class="badge gold">באוסף</span>' : ''}${s.sections?.length && !dis ? `<span class="badge" title="יש אקורדים">${opts.multi ? '🎸' : '🎸 אקורדים'}</span>` : ''}${s.source === 'spotify' ? '<span class="badge">Spotify</span>' : ''}${opts.multi ? (dis ? '<button type="button" class="r-add" disabled aria-label="כבר ברשימה">＋</button>' : `<button type="button" class="r-add ${got ? 'done' : ''}" data-add="${i}" aria-label="הוסף והמשך">${got ? '✓' : '＋'}</button>`) : ''}</div>`;
    };
    const haveRows = items.map((s, i) => [s, i]).filter(([s]) => isHave(s));
    box.innerHTML = (haveRows.length ? `<details class="r-fold more-details"${foldOpen ? ' open' : ''}><summary>${esc(opts.foldLabel || takenLabel)} (${haveRows.length})</summary>${haveRows.map(([s, i]) => rowOf(s, i)).join('')}</details>` : '')
      + items.map((s, i) => (isHave(s) ? '' : rowOf(s, i))).join('')
      + (loading ? `<div class="sk-rows" aria-label="מחפש…">${'<div class="sk-row"><i class="sk-art"></i><span><i></i><i></i></span></div>'.repeat(local.length ? 1 : 3)}</div>` : '')
      + (q ? `<button type="button" class="result" data-free="1"><span class="art"><span class="plus">+</span></span><span class="r-text"><b>הוספה ידנית: ${esc(q)}</b><small>אפשר לכתוב "שם שיר - אמן"</small></span></button>` : '');
    const now = playingUrl();
    if (now) box.querySelectorAll('[data-pv]').forEach((b) => { if (items[+b.dataset.pv]?.preview === now) reattach(pvCtl(b)); });
  };
  // results that arrive while a finger is on the list (online results come a moment after ours) wait for it to
  // lift: redrawing under the finger moved the rows, so a tap aimed at ＋ landed on a row and picked the song
  let held = false, waiting = null, downAdd = null;
  const draw = (...a) => { if (held) waiting = a; else render(...a); };
  const lift = () => { held = false; if (waiting) { const a = waiting; waiting = null; requestAnimationFrame(() => render(...a)); } };
  box.addEventListener('pointerdown', (e) => {
    held = true;
    const plus = e.target.closest('[data-add]');
    downAdd = plus ? { k: songKey(items[+plus.dataset.add].title, items[+plus.dataset.add].artist), t: Date.now() } : null;
  });
  // (touch pointers are captured by their target, so the lift always reaches the list; the click comes right after)
  box.addEventListener('pointerup', () => setTimeout(lift, 350)); box.addEventListener('pointercancel', () => setTimeout(lift, 350));
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (!q) { box.innerHTML = root.classList.contains('full') ? hint() : ''; return; }
    const my = ++seq;
    timer = setTimeout(async () => {
      await loadHave();
      const local = await searchLocal(q);
      if (my !== seq) return;
      draw(local, [], true);
      const online = await searchOnline(q).catch(() => []);
      if (my !== seq) return;
      learnAliases(online);
      const seen = new Set([...local.map(keyOf), ...inLib]);
      // an online hit that is a song of ours our own search missed ("the beatles" vs our "Beatles"):
      // show ours instead, so it lands with the others (folded under "כבר ברשימה" where it's taken)
      const localKeys = new Set(local.map(keyOf)), ours = new Map(lib.map((x) => [keyOf(x), x])), extra = [];
      for (const s of online) { const k = keyOf(s); if (!localKeys.has(k) && ours.has(k)) { extra.push({ ...ours.get(k), source: 'mine' }); localKeys.add(k); } }
      draw([...local, ...extra], online.filter((s) => !seen.has(keyOf(s))), false);
    }, 280);
  });
  // one control per cover button: paints ▶/❚❚ and the ring (--p, 0–100)
  const pvCtl = (b) => (b._pv ||= { paint: (on, f) => { b.classList.toggle('on', on); b.style.setProperty('--p', Math.round(f * 100)); b.querySelector('i').textContent = on ? '❚❚' : '▶'; }, fail: () => toast('לא הצלחנו להשמיע את הקטע') });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.result')) e.target.click(); });
  // tapping ＋ must not touch the keyboard: no focus leaves the field (so it doesn't drop), and none is forced back (so it doesn't pop up)
  box.addEventListener('pointerdown', (e) => { if (e.target.closest('[data-add], [data-pv]')) e.preventDefault(); });
  box.addEventListener('click', async (e) => {
    if (e.target.closest('[data-sx]')) { closeList(); close(); opts.onExtra?.(); return; } // the screen's own entry under the hint
    const pv = e.target.closest('[data-pv]');
    if (pv) { e.stopPropagation(); navigator.vibrate?.(10); togglePreview(items[+pv.dataset.pv].preview, pvCtl(pv)); return; }
    let plus = e.target.closest('[data-add]');
    // the finger went down on ＋ but the click came out elsewhere (the row moved or was redrawn): it's still ＋
    if (!plus && downAdd && Date.now() - downAdd.t < 900) {
      const j = items.findIndex((x) => songKey(x.title, x.artist) === downAdd.k);
      plus = j >= 0 ? box.querySelector(`[data-add="${j}"]`) : null;
      if (!plus) { downAdd = null; return; }
    }
    downAdd = null;
    if (plus) {
      e.stopPropagation();
      const s = items[+plus.dataset.add];
      const k = songKey(s.title, s.artist);
      if (added.has(k)) {
        const song = added.get(k);
        added.delete(k);
        plus.textContent = '＋'; plus.classList.remove('done');
        navigator.vibrate?.(15);
        syncDone();
        await opts.onRemove?.(song);
        return;
      }
      plus.textContent = '✓'; plus.classList.add('done');
      navigator.vibrate?.(20);
      const song = await ensureSong(s);
      added.set(k, song);
      syncDone();
      await onPick(song, { keep: true });
      return;
    }
    const b = e.target.closest('.result');
    if (!b) return;
    if (b.classList.contains('have')) { const h = items[+b.dataset.i]; toast(`"${h.title}" ${takenLabel}`); return; }
    let s;
    if (b.dataset.free) {
      const [title, ...rest] = input.value.split(/\s+-\s+/);
      s = { title: title.trim(), artist: rest.join(' - ').trim() };
      // typed only a title? use the song we already have with that title (one match), not a new artist-less copy
      if (!s.artist) {
        const same = (await allSongs()).filter((x) => songKey(x.title, '') === songKey(s.title, ''));
        if (same.length === 1) s = same[0];
      }
    } else s = items[+b.dataset.i];
    seq++;
    const already = !b.dataset.free && added.has(songKey(s.title, s.artist));
    // not in our collection before this tap (the jam keeps such a song only once it's been played a minute)
    const isNew = !(await allSongs()).some((x) => songKey(x.title, x.artist) === songKey(s.title, s.artist));
    const song = await ensureSong(s);
    input.value = '';
    box.innerHTML = '';
    const n = added.size;
    added.clear();
    syncDone(); syncClear();
    close();
    if (!already) onPick(song, { keep: false, isNew });
    else if (n) toast(n === 1 ? 'השיר נוסף ✅' : `${n} שירים נוספו ✅`);
  });
  return input;
}

export function download(filename, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Gentle confetti burst from an element (CSS only, cleans itself up; skipped with reduced motion). */
export function confetti(fromEl, count = 42) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const r = fromEl?.getBoundingClientRect?.() || { left: innerWidth / 2, top: innerHeight / 3, width: 0, height: 0 };
  const layer = document.createElement('div');
  layer.className = 'confetti';
  const colors = ['#f59e0b', '#fbbf24', '#a78bfa', '#f472b6', '#34d399', '#60a5fa'];
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i');
    const x = r.left + r.width / 2 + (Math.random() - 0.5) * r.width * 0.6;
    const y = r.top + r.height / 2;
    p.style.cssText = `left:${x}px;top:${y}px;background:${colors[i % colors.length]};--dx:${(Math.random() - 0.5) * 320}px;--dy:${-(120 + Math.random() * 160)}px;--fall:${260 + Math.random() * 260}px;--rot:${(Math.random() - 0.5) * 900}deg;animation-delay:${Math.random() * 120}ms;width:${5 + Math.random() * 5}px;height:${8 + Math.random() * 6}px;border-radius:${Math.random() > 0.6 ? '50%' : '2px'}`;
    layer.appendChild(p);
  }
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 2200);
}

/** a screen can put its own controls (e.g. its tabs) in the top bar instead of the title; cleared on every route */
export function setTopSlot(html) {
  const slot = document.getElementById('top-slot');
  if (!slot) return;
  slot.innerHTML = html;
  slot.closest('.topbar').classList.toggle('has-slot', !!html);
}

/** 0 → היום, 1 → אתמול, then days / weeks / months. */
export const agoText = (n) => (n <= 0 ? 'היום' : n === 1 ? 'אתמול' : n < 14 ? `לפני ${n} ימים` : n < 60 ? `לפני ${Math.round(n / 7)} שבועות` : `לפני ${Math.round(n / 30)} חודשים`);

/** An empty-state block fills the space between where it starts and the tab bar, so its content sits in the middle.
 *  Measured, not guessed (the iPhone home-screen app can change height a moment after launch). */
export function fillToBottom(box) {
  const fit = () => {
    if (!box.isConnected) { removeEventListener('resize', fit); return; }
    // the scroll area ends where the tab bar starts: fill from the box's top (in the area) to its bottom
    const sc = document.getElementById('scroller');
    const top = box.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
    const pad = parseFloat(getComputedStyle(document.getElementById('view')).paddingBottom) || 0;
    box.style.minHeight = Math.max(260, Math.floor(sc.clientHeight - top - pad)) + 'px';
  };
  fit(); requestAnimationFrame(fit); setTimeout(fit, 300);
  addEventListener('resize', fit);
}
