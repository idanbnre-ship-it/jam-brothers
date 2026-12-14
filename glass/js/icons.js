// One icon system for the whole app: Hugeicons (stroke-rounded).
// Screens still write emoji in their templates; a single pass here swaps the "UI" emoji for
// Hugeicons SVGs as they enter the page (content emoji like 🔥 or ♯/♭ stay as they are).
// Tapping a button that holds an icon upgrades it to its animated version (AnimateIcons, MIT),
// loaded lazily on the first tap so start-up stays light.
import H from './vendor/huge-static.js';

const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** static icon markup; `cls` adds modifiers (fill / red / ok / warn) */
export function ic(name, cls = '') {
  const b = H[name];
  if (!b) return '';
  return `<svg class="hi${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" data-hi="${name}">${b}</svg>`;
}

// emoji → [icon, modifiers]
const MAP = {
  '🎙️': ['mic-01'], '🎙': ['mic-01'], '🎤': ['mic-01'],
  '🎸': ['guitar'], '✅': ['checkmark-circle-02', 'ok'],
  '❤️': ['favourite', 'fill red'], '❤': ['favourite', 'fill red'], '🤍': ['favourite'], '💔': ['heart-remove'],
  '✕': ['cancel-01'], '★': ['star', 'fill'], '✓': ['tick-02'],
  '📅': ['calendar-03'], '🎲': ['dice-faces-03'], '🎶': ['music-note-03'], '🎵': ['music-note-01'],
  '💾': ['floppy-disk'], '🗑️': ['delete-02'], '🗑': ['delete-02'], '🔎': ['search-01'], '🔍': ['search-01'],
  '⚙️': ['settings-01'], '⚙': ['settings-01'], '📌': ['pin'], '📎': ['attachment-01'], '📍': ['location-01'],
  '✨': ['sparkles'], '👥': ['user-group'], '⬆️': ['arrow-up-01'], '⬇️': ['arrow-down-01'],
  '📚': ['library'], '📝': ['note-edit'], '🔗': ['link-01'], '📋': ['clipboard'],
  '📥': ['download-04'], '📤': ['upload-04'], '🎉': ['party'], '⏹️': ['stop'], '⏹': ['stop'],
  '⏭️': ['next'], '⏭': ['next'], '🙋': ['hand-pointing-right-01'], '🏁': ['flag-02'],
  '↩️': ['undo-02'], '↩': ['undo-02'], '🔁': ['repeat'], '✏️': ['pencil-edit-01'], '✏': ['pencil-edit-01'],
  '📷': ['camera-01'], '📸': ['camera-01'], '🎥': ['video-01'], '📄': ['file-01'], '📃': ['file-01'], '➕': ['add-01'], '＋': ['add-01'],
  '🎧': ['headphones'], '⏳': ['hourglass'], '⚠️': ['alert-02', 'warn'], '⚠': ['alert-02', 'warn'],
  '🕘': ['clock-01'], '🏷️': ['tag-01'], '🌍': ['globe-02'], '🌱': ['plant-01'], '🏠': ['home-01'],
  '☁️': ['cloud'], '❚❚': ['pause', 'fill'], '▶': ['play', 'fill'], '⏺': ['record', 'fill red'],
  '🐢': ['snail'], '🐇': ['rabbit'], '🧪': ['test-tube'], '🥁': ['drum'],
  '🎹': ['music-note-square-01'], '🎻': ['music-note-03'], '🎺': ['music-note-01'], '🪕': ['guitar'],
  '📲': ['smartphone-wifi'], '📱': ['smart-phone-01'], '🖼️': ['album-02'], '🖼': ['album-02'],
  'ℹ️': ['information-circle'], 'ℹ': ['information-circle'],
  '→': ['arrow-right-01'], '←': ['arrow-left-01'],
};
const DOTS = { '🔴': 'live-dot', '🟢': 'live-dot ok' };
const KEYS = [...Object.keys(MAP), ...Object.keys(DOTS), '📜'].sort((a, b) => b.length - a.length);
const RE = new RegExp(KEYS.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
const TEST = new RegExp(RE.source);
const SKIP = 'textarea, input, script, style, .sheet, .no-ic, svg, .hi';

function iconFor(tok, rest) {
  if (DOTS[tok]) return `<i class="${DOTS[tok]}" aria-hidden="true"></i>`;
  if (tok === '📜') return ic(/פלייליסט|רשימ/.test(rest) ? 'playlist-01' : 'scroll');
  const [n, c] = MAP[tok];
  return ic(n, c);
}

function convertText(node) {
  const t = node.nodeValue;
  if (!t || !TEST.test(t)) return;
  const p = node.parentElement;
  if (!p || p.closest(SKIP)) return;
  // <option> can't hold SVG: just drop the emoji
  if (p.closest('option, select, title')) { node.nodeValue = t.replace(RE, '').replace(/^\s+/, ''); return; }
  const frag = document.createDocumentFragment();
  let last = 0;
  t.replace(RE, (tok, i) => {
    if (i > last) frag.appendChild(document.createTextNode(t.slice(last, i)));
    const tpl = document.createElement('template');
    tpl.innerHTML = iconFor(tok, t.slice(i + tok.length, i + tok.length + 40));
    frag.appendChild(tpl.content);
    last = i + tok.length;
    return tok;
  });
  if (last < t.length) frag.appendChild(document.createTextNode(t.slice(last)));
  node.replaceWith(frag);
}

export function convert(root) {
  if (!root) return;
  if (root.nodeType === 3) return convertText(root);
  if (root.nodeType !== 1 || root.closest?.(SKIP)) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const list = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) if (TEST.test(n.nodeValue)) list.push(n);
  list.forEach(convertText);
}

/* ---------- animated upgrade ---------- */
const ANIM_NAME = {
  favourite: 'Heart', star: 'Star', play: 'Play', pause: 'Pause', next: 'Forward01', 'mic-01': 'Mic01',
  'search-01': 'Search', 'add-01': 'Add01', 'delete-02': 'Delete02', 'settings-01': 'Settings01',
  'checkmark-circle-02': 'CheckmarkCircle01', sparkles: 'Sparkles', 'playlist-01': 'Playlist01', scroll: 'Scroll01',
  repeat: 'Repeat', 'upload-04': 'Upload01', 'download-04': 'Download', 'floppy-disk': 'Save', 'clock-01': 'Clock01',
  'calendar-03': 'Calendar01', 'user-group': 'UserGroup', 'link-01': 'Link01', 'pencil-edit-01': 'Edit02',
  'cancel-01': 'Cancel01', 'undo-02': 'Undo', stop: 'Stop', 'home-01': 'Home01', 'music-note-01': 'MusicNote01',
  headphones: 'Headphones', 'more-horizontal': 'MoreHorizontal',
};
let lib = null;
function loadAnim() {
  lib ||= Promise.all([import('./vendor/animateicons.js'), import('./vendor/huge-anim.js')])
    .then(([m, d]) => ({ createIcon: m.createIcon, data: d.default }))
    .catch((e) => { console.warn('animated icons unavailable', e); lib = null; return null; });
  return lib;
}

/** play the animated version of a static icon (replaces it in place, then keeps the animated one) */
export async function animate(svg) {
  if (!svg || reduce()) return;
  if (svg.__ai) { svg.__ai.startAnimation?.(); return; }
  const key = ANIM_NAME[svg.dataset.hi];
  if (!key) return;
  const L = await loadAnim();
  if (!L || !svg.isConnected) return;
  const el = L.createIcon(L.data[key], { size: 24, isAnimated: true });
  el.classList.add('hi-anim', ...[...svg.classList].filter((c) => c !== 'hi'));
  el.dataset.hi = svg.dataset.hi;
  el.setAttribute('aria-hidden', 'true');
  el.__ai = el;
  svg.replaceWith(el);
  requestAnimationFrame(() => el.startAnimation?.());
}

export function setupIcons() {
  const roots = ['#view', '#modal-root', '#toast', '.topbar', 'body'];
  roots.slice(0, 4).forEach((s) => convert(document.querySelector(s)));
  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'characterData') { convertText(m.target); continue; }
      m.addedNodes.forEach((n) => convert(n));
    }
  });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });

  // tap → the icon inside plays its animation
  document.addEventListener('pointerdown', (e) => {
    const host = e.target.closest('button, a, .chip, label.btn');
    if (!host || host.closest('.tabbar')) return;
    const svg = host.querySelector('svg.hi, .hi-anim');
    if (svg) animate(svg);
  }, { passive: true });
  // warm the animation code after start-up, off the critical path
  (window.requestIdleCallback || setTimeout)(() => loadAnim(), { timeout: 4000 });

  // tab bar: the newly active tab's icon plays once
  let prev = null;
  const tick = () => {
    const a = document.querySelector('.tabbar a.active:not(.tab-jam)');
    if (a && a !== prev && prev !== null) animate(a.querySelector('svg.hi, .hi-anim'));
    prev = a || false;
  };
  new MutationObserver(tick).observe(document.querySelector('.tabbar'), { subtree: true, attributes: true, attributeFilter: ['class'] });
  tick();
}
