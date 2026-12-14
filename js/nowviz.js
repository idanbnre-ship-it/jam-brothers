// Now-playing card equalizer: 40 thin bars in the card's background, rising from its bottom edge to just above the
// "next song" button, faint (22% → 0) and behind everything. The motion is a simulated spectrum: smooth noise that never loops,
// bass (start side) taller, a light kick on every beat, fast rise / slow fall. Bars take a light tint of the cover's colour.

const BEAT = 0.55; // seconds per beat (no tempo is stored per song yet; ~110 BPM)
const RM = matchMedia('(prefers-reduced-motion: reduce)');
let raf = 0;

export const vizMarkup = () => `<span class="now-viz" aria-hidden="true">${'<span><i></i></span>'.repeat(40)}</span>`;

/** Add the bars to the card (last, behind everything). Height: from the card's bottom to 8px above the "next song" button; follows layout changes. */
export function fitViz(card, top = '[data-next]') {
  const btn = card.querySelector(top);
  if (!btn) return;
  if (!card.querySelector('.now-viz')) card.insertAdjacentHTML('beforeend', vizMarkup());
  const v = card.querySelector('.now-viz');
  // from layout offsets, not on-screen boxes, so a slide-in animation on the card's rows doesn't skew it
  const fit = () => {
    let y = 0;
    for (let e = btn; e && e !== card; e = e.offsetParent) y += e.offsetTop;
    v.style.height = `${Math.max(40, card.clientHeight - y + 8)}px`;
  };
  fit();
  new ResizeObserver(fit).observe(card);
}

/** Start the loop if a card equalizer is on screen; it stops by itself when none is left. */
export function startViz() { if (!raf) raf = requestAnimationFrame(tick); }

function tick(t) {
  const all = document.querySelectorAll('.now-viz');
  if (!all.length) { raf = 0; return; }
  all.forEach((v) => {
    const cols = v.children, n = cols.length;
    if (!v._h) v._h = new Float32Array(n).fill(0.06);
    const playing = !!v.closest('.playing');
    const kick = Math.exp(-((t / 1000 / BEAT) % 1) * 5);
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const noise = Math.max(0, 0.5 + 0.3 * Math.sin(t * 0.0031 * (1 + ((i * 5) % 7) * 0.17) + i * 2.9)
        + 0.25 * Math.sin(t * 0.0053 * (1 + ((i * 3) % 4) * 0.21) + i * 4.1) + 0.15 * Math.sin(t * 0.0011 + i * 0.6));
      let target = RM.matches ? 0.25 + 0.3 * (1 - f) * (0.6 + 0.4 * Math.sin(i * 1.7) ** 2)
        : (0.95 - 0.35 * f) * noise * noise * 1.5 + kick * (1 - f * 0.7) * 0.3;
      if (!playing) target = 0.06;
      target = Math.min(1, Math.max(0.06, target));
      const h = (v._h[i] += (target - v._h[i]) * (target > v._h[i] ? 0.4 : 0.07));
      cols[i].firstChild.style.transform = `scaleY(${h.toFixed(3)})`;
    }
  });
  raf = requestAnimationFrame(tick);
}

const tints = new Map();
/** The cover's main colour (saturation-weighted average), or null when it can't be read (no CORS). */
/** a cover's colour as a glow: same hue, brighter and more saturated (a grey cover stays grey) */
export function glowOf(rgb) {
  const [r, g, b] = (rgb.match(/\d+/g) || [0, 0, 0]).map((n) => n / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0;
  if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; }
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  return `hsl(${Math.round(h)} ${Math.round(s < 0.08 ? s * 100 : Math.min(80, s * 180 + 30))}% 50%)`;
}

// The cover's own vivid colours and WHERE they are on it: hue bins weighted by saturation × brightness
// (so a grey cover with a gold strip gives that gold, at the strip). The colour keeps its hue and is only
// lifted a little; a second colour is used only if the cover really has one. null when the cover is grey.
const pals = new Map();
export function coverPalette(url) {
  if (!url) return Promise.resolve(null);
  if (pals.has(url)) return pals.get(url);
  const p = new Promise((done) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const N = 32, c = document.createElement('canvas'); c.width = c.height = N;
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, N, N);
        const d = g.getImageData(0, 0, N, N).data, bins = Array.from({ length: 18 }, () => ({ w: 0, h: 0, s: 0, l: 0, x: 0, y: 0 }));
        let lum = 0;
        for (let k = 0; k < d.length; k += 4) {
          const r = d[k] / 255, gg = d[k + 1] / 255, b = d[k + 2] / 255, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), dd = mx - mn;
          let h = mx === r ? ((gg - b) / dd) % 6 : mx === gg ? (b - r) / dd + 2 : (r - gg) / dd + 4; h = (h * 60 + 360) % 360;
          lum += 0.2126 * r + 0.7152 * gg + 0.0722 * b;
          if (dd < 0.1 || mx < 0.15) continue;
          const l = (mx + mn) / 2, sat = dd / (1 - Math.abs(2 * l - 1)), w = (dd / mx) ** 1.5 * mx, bin = bins[Math.floor(h / 20) % 18], i = k / 4;
          bin.w += w; bin.h += h * w; bin.s += sat * w; bin.l += l * w; bin.x += (i % N) * w; bin.y += Math.floor(i / N) * w;
        }
        const top = bins.filter((b) => b.w > 0.6).sort((a, b) => b.w - a.w);
        lum /= N * N;
        if (!top.length) return done({ lum });
        const hue = (b) => b.h / b.w;
        const one = (b) => ({
          c: `hsl(${Math.round(hue(b))} ${Math.round(Math.min(90, (b.s / b.w) * 115 + 8))}% ${Math.round(Math.min(58, Math.max(36, (b.l / b.w) * 100)))}%)`,
          x: Math.round((b.x / b.w / (N - 1)) * 100), y: Math.round((b.y / b.w / (N - 1)) * 100),
        });
        const a = top[0], far = top.find((b) => Math.abs((hue(b) - hue(a) + 540) % 360 - 180) > 40 && b.w > a.w * 0.3);
        done({ lum, cols: far ? [one(a), one(far)] : [one(a)] });
      } catch { done(null); }
    };
    img.onerror = () => done(null);
    img.src = url;
  });
  pals.set(url, p);
  return p;
}

export function coverTint(url) {
  if (!url) return Promise.resolve(null);
  if (tints.has(url)) return tints.get(url);
  const p = new Promise((done) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 16;
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 16, 16);
        const d = g.getImageData(0, 0, 16, 16).data;
        let r = 0, gg = 0, b = 0, w = 0;
        for (let k = 0; k < d.length; k += 4) {
          const mx = Math.max(d[k], d[k + 1], d[k + 2]), mn = Math.min(d[k], d[k + 1], d[k + 2]);
          const wt = 0.05 + (mx ? (mx - mn) / mx : 0) * (mx / 255);
          r += d[k] * wt; gg += d[k + 1] * wt; b += d[k + 2] * wt; w += wt;
        }
        done(`rgb(${Math.round(r / w)}, ${Math.round(gg / w)}, ${Math.round(b / w)})`);
      } catch { done(null); }
    };
    img.onerror = () => done(null);
    img.src = url;
  });
  tints.set(url, p);
  return p;
}
