// The two of us, alive: a 2D layer rig of assets/characters.png (converted from JamBrothersCharacters.tsx).
// The picture is shared on a canvas between four transparent layers – the singer, his mic arm, the guitarist and
// his strumming hand – moved by CSS animations (stage.css: .jb-rig), so it stays sharp on any ground. The hand on the guitar stays still.
//   mountCharacters(el, { src, size, mode: 'jamming' | 'idle' | 'entrance', loop, className })
// size: width in px (null = let CSS size it, e.g. by height). loop: false plays a few beats and settles back.
const cache = new Map(); // src -> Promise<{ layers, ratio }>

function cut(src) {
  if (cache.has(src)) return cache.get(src);
  const p = new Promise((res, rej) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight;
      const base = document.createElement('canvas');
      base.width = w; base.height = h;
      const ctx = base.getContext('2d');
      ctx.drawImage(img, 0, 0);
      // an outer white background (if a file ever has one) goes transparent; eyes, teeth and the logo stay
      const data = ctx.getImageData(0, 0, w, h), d = data.data, seen = new Uint8Array(w * h);
      const white = (i) => d[i + 3] > 0 && d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235;
      const stack = [0, w - 1, (h - 1) * w, h * w - 1];
      let changed = false;
      while (stack.length) {
        const pos = stack.pop();
        if (seen[pos]) continue;
        seen[pos] = 1;
        const i = pos * 4;
        if (!white(i)) continue;
        d[i + 3] = 0; changed = true;
        const x = pos % w, y = (pos / w) | 0;
        if (x > 0) stack.push(pos - 1);
        if (x < w - 1) stack.push(pos + 1);
        if (y > 0) stack.push(pos - w);
        if (y < h - 1) stack.push(pos + w);
      }
      if (changed) ctx.putImageData(data, 0, 0);
      // four layers that add up exactly to the picture: each pixel is shared between the layers by soft masks
      // (smooth falloff instead of hard cuts), so the parts can move a little without a seam, gap or double edge
      const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
      const ellipse = (cx, cy, rx, ry, rot, inner) => (x, y) => {
        const dx = x - cx, dy = y - cy, c = Math.cos(rot), s = Math.sin(rot);
        const e = Math.hypot((dx * c + dy * s) / rx, (-dx * s + dy * c) / ry);
        return 1 - smooth((e - inner) / (1 - inner));
      };
      const micM = ellipse(w * 0.11, h * 0.54, w * 0.115, h * 0.24, -0.18, 0.62);
      const handM = ellipse(w * 0.55, h * 0.69, w * 0.11, h * 0.11, 0.2, 0.5);
      const band = [w * 0.425, w * 0.47]; // where the singer hands over to the guitarist
      const leftM = (x) => 1 - smooth((x - band[0]) / (band[1] - band[0]));
      const outs = ['left', 'mic', 'right', 'strum'].map(() => ctx.createImageData(w, h));
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4, A = d[i + 3];
          if (!A) continue;
          const m = micM(x, y), k = handM(x, y) * (1 - m), rest = 1 - m - k, l = leftM(x);
          const share = [rest * l, m, rest * (1 - l), k];
          for (let j = 0; j < 4; j++) {
            if (share[j] <= 0) continue;
            const o = outs[j].data;
            o[i] = d[i]; o[i + 1] = d[i + 1]; o[i + 2] = d[i + 2]; o[i + 3] = Math.round(A * share[j]);
          }
        }
      }
      const url = (data) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(data, 0, 0); return c.toDataURL('image/png'); };
      res({ ratio: w / h, layers: { left: url(outs[0]), mic: url(outs[1]), right: url(outs[2]), strum: url(outs[3]) } });
    };
    img.onerror = () => { cache.delete(src); rej(new Error('characters image failed to load')); };
    img.src = src;
  });
  cache.set(src, p);
  return p;
}

export function mountCharacters(el, { src = 'assets/characters.png', size = 280, mode = 'jamming', loop = true, className = '' } = {}) {
  const rig = document.createElement('div');
  rig.className = `jb-rig ${mode}${loop ? '' : ' once'}${className ? ' ' + className : ''}`;
  rig.setAttribute('role', 'img');
  rig.setAttribute('aria-label', 'ג׳אם אחים');
  if (size) rig.style.width = size + 'px';
  el.appendChild(rig);
  cut(src).then(({ layers, ratio }) => {
    rig.style.aspectRatio = String(ratio);
    // each hand rides on its own body's groove; the mic arm adds its own move on top (the strumming hand stays still: it looked broken)
    const im = (k) => `<img class="jb-l jb-${k}" src="${layers[k]}" alt="">`;
    rig.innerHTML = `<div class="jb-g jb-gl">${im('left')}${im('mic')}</div><div class="jb-g jb-gr">${im('right')}${im('strum')}</div>`;
  }).catch((e) => { console.warn(e); rig.innerHTML = `<img class="jb-l" src="${src}" alt="">`; rig.style.aspectRatio = '747 / 549'; });
  return rig;
}
