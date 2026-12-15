// The two of us, alive: a 2D layer rig of assets/characters.png (converted from JamBrothersCharacters.tsx).
// The picture is cut on a canvas into four transparent layers – the singer, his mic arm, the guitarist and
// his strumming hand – each moved by its own CSS animation (stage.css: .jb-rig), so it stays sharp on any ground.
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
      const layer = (path, rule = 'nonzero') => {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const x = c.getContext('2d');
        x.beginPath(); path(x); x.clip(rule);
        x.drawImage(base, 0, 0);
        return c.toDataURL('image/png');
      };
      const split = w * 0.445;
      // the strumming hand sits in the middle of the guitarist: a soft-edged cut (full in the middle, fading out)
      // moving over the full body underneath, so no seam or hole shows on the shirt or the guitar
      const soft = () => {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const x = c.getContext('2d'), cx = w * 0.55, cy = h * 0.69, r = w * 0.11;
        x.drawImage(base, 0, 0);
        x.globalCompositeOperation = 'destination-in';
        x.setTransform(1, 0, 0, (h * 0.11) / r, 0, cy - cy * (h * 0.11) / r);
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.55, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(0, 0, w, h / ((h * 0.11) / r) + cy);
        return c.toDataURL('image/png');
      };
      const mic = (x, k = 1) => x.ellipse(w * 0.11, h * 0.54, w * 0.115 * k, h * 0.24 * k, -0.18, 0, Math.PI * 2);
      // the mic arm is cut out of the singer under it (a little smaller, so no gap shows as it moves)
      res({
        ratio: w / h,
        layers: {
          left: layer((x) => { x.rect(0, 0, split, h); mic(x, 0.94); }, 'evenodd'),
          mic: layer((x) => mic(x)),
          right: layer((x) => x.rect(split, 0, w - split, h)),
          strum: soft(),
        },
      });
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
    rig.innerHTML = ['left', 'mic', 'right', 'strum'].map((k) => `<img class="jb-l jb-${k}" src="${layers[k]}" alt="">`).join('');
  }).catch((e) => { console.warn(e); rig.innerHTML = `<img class="jb-l" src="${src}" alt="">`; rig.style.aspectRatio = '747 / 549'; });
  return rig;
}
