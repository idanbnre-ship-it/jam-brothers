// Real-time chord recognition from the microphone (chromagram + triad templates).
import { estimateKey } from './music.js';

const TEMPLATES = [];
for (let r = 0; r < 12; r++) {
  TEMPLATES.push({ root: r, quality: 'maj', pcs: [r, (r + 4) % 12, (r + 7) % 12] });
  TEMPLATES.push({ root: r, quality: 'min', pcs: [r, (r + 3) % 12, (r + 7) % 12] });
}

export function classify(chroma) {
  let norm = 0;
  for (const v of chroma) norm += v * v;
  norm = Math.sqrt(norm) || 1;
  let best = null, second = 0;
  for (const t of TEMPLATES) {
    // cosine similarity with a small bonus for a strong root (helps Am vs C)
    const s = (chroma[t.pcs[0]] * 1.15 + chroma[t.pcs[1]] + chroma[t.pcs[2]]) / (Math.sqrt(3) * norm);
    if (!best || s > best.score) { second = best ? best.score : 0; best = { root: t.root, quality: t.quality, score: s }; }
    else if (s > second) second = s;
  }
  return { ...best, margin: best.score - second };
}

export class ChordListener {
  constructor(onUpdate) {
    this.onUpdate = onUpdate;
    this.ema = new Float32Array(12);
    this.total = new Float32Array(12);
    this.history = [];
    this.current = null;
    this.cand = null;
    this.candCount = 0;
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    await this.ctx.resume();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.an = this.ctx.createAnalyser();
    this.an.fftSize = 16384;
    this.an.smoothingTimeConstant = 0;
    src.connect(this.an);
    this.freq = new Float32Array(this.an.frequencyBinCount);
    this.time = new Float32Array(this.an.fftSize);
    this.timer = setInterval(() => this.tick(), 100);
  }

  stop() {
    clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
    this.ctx = null;
  }

  tick() {
    if (!this.ctx) return;
    this.an.getFloatTimeDomainData(this.time);
    let rms = 0;
    for (const v of this.time) rms += v * v;
    rms = Math.sqrt(rms / this.time.length);
    this.an.getFloatFrequencyData(this.freq);

    const binHz = this.ctx.sampleRate / this.an.fftSize;
    const chroma = new Float32Array(12);
    const lo = Math.max(2, Math.floor(70 / binHz)), hi = Math.min(this.freq.length - 2, Math.ceil(2100 / binHz));
    let maxDb = -Infinity;
    for (let i = lo; i <= hi; i++) if (this.freq[i] > maxDb) maxDb = this.freq[i];
    for (let i = lo; i <= hi; i++) {
      const d = this.freq[i];
      if (d < maxDb - 45 || d < this.freq[i - 1] || d < this.freq[i + 1]) continue; // spectral peaks only
      const f = i * binHz;
      const midi = 69 + 12 * Math.log2(f / 440);
      const pc = ((Math.round(midi) % 12) + 12) % 12;
      const w = f < 500 ? 1 : 500 / f; // favour guitar range over high vocal harmonics
      chroma[pc] += Math.pow(10, (d - maxDb) / 20) * w;
    }
    const mx = Math.max(...chroma) || 1;
    const silent = rms < 0.004;
    for (let i = 0; i < 12; i++) {
      const v = silent ? 0 : chroma[i] / mx;
      this.ema[i] = this.ema[i] * 0.72 + v * 0.28;
      if (!silent) this.total[i] += v;
    }

    let live = null;
    if (!silent) {
      live = classify(this.ema);
      if (this.cand && this.cand.root === live.root && this.cand.quality === live.quality) this.candCount++;
      else { this.cand = live; this.candCount = 1; }
      if (this.candCount >= 4 && live.score > 0.62 &&
        (!this.current || this.current.root !== live.root || this.current.quality !== live.quality)) {
        this.current = { root: live.root, quality: live.quality };
        this.history.push(this.current);
        if (this.history.length > 64) this.history.shift();
      }
    }
    this.onUpdate({
      level: Math.min(1, rms * 8), silent, live, current: this.current, history: this.history,
      chroma: Array.from(this.ema), key: this.history.length >= 3 ? estimateKey(Array.from(this.total)) : null,
    });
  }

  reset() { this.history = []; this.current = null; this.total.fill(0); }
}
