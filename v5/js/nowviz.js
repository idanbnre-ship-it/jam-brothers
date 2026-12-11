// Now-playing cover equalizer: 20 thin bars rising from the cover's bottom edge (fading upward), each with a thin
// peak line that holds and falls slowly. The motion is a simulated spectrum: smooth noise that never loops,
// bass (start side) taller, a light kick on every beat, fast rise / slow fall. Bars take a light tint of the cover's colour.

const BEAT = 0.55; // seconds per beat (no tempo is stored per song yet; ~110 BPM)
const RM = matchMedia('(prefers-reduced-motion: reduce)');
let raf = 0;

export const vizMarkup = () => `<span class="now-viz" aria-hidden="true">${'<span><i></i><b></b></span>'.repeat(20)}</span>`;

/** Start the loop if a cover equalizer is on screen; it stops by itself when none is left. */
export function startViz() { if (!raf) raf = requestAnimationFrame(tick); }

function tick(t) {
  const all = document.querySelectorAll('.now-viz');
  if (!all.length) { raf = 0; return; }
  all.forEach((v) => {
    const cols = v.children, n = cols.length;
    if (!v._h) { v._h = new Float32Array(n).fill(0.06); v._pk = new Float32Array(n).fill(0.06); }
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
      v._pk[i] = Math.max(v._pk[i] - 0.005, h);
      cols[i].firstChild.style.transform = `scaleY(${h.toFixed(3)})`;
      cols[i].lastChild.style.bottom = `calc(${(v._pk[i] * 100).toFixed(1)}% + 2px)`;
    }
  });
  raf = requestAnimationFrame(tick);
}

const tints = new Map();
/** The cover's main colour (saturation-weighted average), or null when it can't be read (no CORS). */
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
