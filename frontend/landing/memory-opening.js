// Memory — the app's profile, infinity ribbon and candle sequence, arranged horizontally.
(() => {
  if (!window.finishMemoryOpening) return;
  // Keep the expensive profile and ribbon rasterisation off the Android UI thread.
  // The sheet is generated from the same sequence by e2e/render-memory-atlas.mjs.
  async function androidOpening(sheet) {
    const frames = new Image();
    frames.src = sheet;
    await frames.decode();
    while (window.finishMemoryOpening && !document.querySelector(".nav-logo .brand-motion")) {
      await new Promise(requestAnimationFrame);
    }
    if (!window.finishMemoryOpening) return;
    const logo = document.querySelector(".nav-logo .brand-motion");
    const rect = logo.getBoundingClientRect();
    if (!rect.width || scrollY > 0) throw Error();
    const layer = document.createElement("div");
    layer.id = "memory-opening";
    layer.setAttribute("aria-hidden", "true");
    const backdrop = document.createElement("div");
    backdrop.style.cssText = "position:absolute;inset:0;background:radial-gradient(ellipse at 50% 51%,#32251a,#1c1712 32%,#100e0d 73%);";
    const dust = document.createElement("div");
    dust.style.cssText = "position:absolute;inset:0;overflow:hidden";
    let seed = 32;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const speck = document.createElement("div");
    speck.style.cssText = "position:absolute;width:2px;height:2px;border-radius:50%";
    speck.style.boxShadow = Array.from({length:85}, () =>
      `${random()*100}vw ${random()*110}vh 1px rgba(255,196,114,${.14+random()*.39})`
    ).join(",");
    dust.append(speck);
    backdrop.append(dust);
    const stage = document.createElement("div");
    const width = Math.min(590,innerWidth*.77,innerHeight*1.45);
    const scale = width / 460;
    const x = innerWidth/2, y = innerHeight*.45;
    stage.style.cssText = `position:absolute;overflow:hidden;left:${x-256*scale}px;top:${y-120*scale}px;width:${512*scale}px;height:${240*scale}px`;
    frames.style.cssText = "display:block;max-width:none;width:600%;height:800%";
    stage.append(frames);
    layer.append(backdrop,stage);
    document.body.append(layer);
    const finish = window.finishMemoryOpening();
    document.documentElement.style.setProperty("--opening-opacity","0");
    const duration = 3300, reveal = 2013;
    // Move a single clipped texture with discrete frame offsets, then fly the
    // finished artwork as a unit. Neither animation requires a JS frame loop.
    frames.animate(Array.from({length:48},(_,i)=>({
      offset:i/47, easing:"steps(1,end)",
      transform:`translate3d(${-(i%6)*100/6}%,${-Math.floor(i/6)*100/8}%,0)`
    })), {duration:reveal,fill:"forwards"});
    speck.animate([{transform:"translateY(0)"},{transform:"translateY(-8vh)"}],{duration,fill:"both"});
    backdrop.animate([{opacity:1,offset:0.67},{opacity:0,offset:1}],{duration,fill:"both"});
    const dx=rect.left+rect.width/2-x,dy=rect.top+rect.height/2-y;
    const flight=Array.from({length:26},(_,i)=>{
      const u=i/25, f=u*u*(3-2*u), arc=Math.sin(f*Math.PI);
      return {offset:.61+.39*u,transform:`translate3d(${dx*f-.048*innerWidth*arc}px,${dy*f-.06*innerHeight*arc}px,0) scale(${1+(rect.width/width-1)*f})`};
    });
    const animation=stage.animate([{offset:0,transform:"translate3d(0,10px,0) scale(.94)"},...flight],{duration,fill:"both"});
    animation.finished.then(finish,finish);
  }

  const sheet = document.querySelector('link[data-memory-frames]');
  if (sheet) {
    androidOpening(sheet.href).catch(()=>window.finishMemoryOpening?.()());
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.id = "memory-opening";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  const cinema = (() => {
    const sprite = new Image();
    sprite.fetchPriority = "high";
    sprite.src = "/images/memory-intro.webp";
    const clamp = (x) => Math.max(0, Math.min(1, x));
    const smooth = (x) => ((x = clamp(x)), x * x * (3 - 2 * x));
    const phase = (t, a, b) => smooth((t - a) / (b - a));
    const lerp = (a, b, f) => a + (b - a) * f;
    const mix = (a, b, f) => [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];
    const bez = (a, b, c, d, p) =>
      mix(
        mix(mix(a, b, p), mix(b, c, p), p),
        mix(mix(b, c, p), mix(c, d, p), p),
        p,
      );
    const TAU = Math.PI * 2;
    let seed = 1842;
    const rand = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    function layer(w, h) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c.getContext("2d", { willReadFrequently: true });
    }
    const mark = layer(525, 410),
      word = layer(1560, 410),
      subtitle = layer(1560, 410);

    let markSource,
      headMap = [],
      infinityMap = [],
      pixels,
      particles = [],
      dust = [],
      arc = [];
    const loopControls = [
      [
        [84, 243],
        [50, 243],
        [18, 267],
        [18, 309],
      ],
      [
        [18, 309],
        [18, 354],
        [49, 375],
        [84, 375],
      ],
      [
        [84, 375],
        [160, 375],
        [248, 243],
        [331, 243],
      ],
      [
        [331, 243],
        [375, 243],
        [405, 270],
        [405, 309],
      ],
      [
        [405, 309],
        [405, 347],
        [378, 375],
        [332, 375],
      ],
      [
        [332, 375],
        [246, 375],
        [162, 243],
        [84, 243],
      ],
    ];
    function sampleLoop() {
      let points = [],
        d = 0;
      for (const controls of loopControls)
        for (let j = 0; j < 90; j++) {
          const pt = bez(...controls, j / 90);
          if (points.length)
            d += Math.hypot(pt[0] - points.at(-1)[0], pt[1] - points.at(-1)[1]);
          points.push([...pt, d]);
        }
      let k = 0;
      for (let j = 0; j <= 640; j++) {
        while (k < points.length - 1 && points[k][2] < (j * d) / 640) k++;
        arc.push(points[k].slice(0, 2));
      }
    }
    function at(p) {
      const f = (p - Math.floor(p)) * 640,
        i = Math.floor(f);
      return mix(arc[i], arc[i + 1], f - i);
    }
    function prepare() {
      sampleLoop();
      mark.drawImage(sprite, 0, 0);
      word.drawImage(sprite, -528, 0);
      // The descender of p and the breve of Й are on neighbouring rows.
      word.clearRect(0, 347, 1560, 63);
      word.clearRect(1430, 331, 130, 79);
      word.clearRect(969, 0, 66, 116);
      word.clearRect(1511, 0, 49, 116);
      subtitle.drawImage(sprite, -528, 0);
      subtitle.clearRect(0, 0, 1560, 347);
      subtitle.clearRect(0, 347, 1560, 1);
      subtitle.drawImage(sprite, 1958, 331, 130, 17, 1430, 331, 130, 17);
      markSource = mark.getImageData(0, 0, 525, 410);
      pixels = mark.getImageData(0, 0, 525, 410);
      const alpha = markSource.data;
      for (let y = 0; y < 410; y++)
        for (let x = 0; x < 525; x++) {
          let i = (y * 525 + x) * 4 + 3;
          if (!alpha[i]) continue;
          let dist = 1e6,
            idx = 0,
            second = 1e6,
            idx2 = 0;
          if (y >= 219 && x < 440) {
            for (let j = 0; j < 640; j += 2) {
              let e = (x - arc[j][0]) ** 2 + (y - arc[j][1]) ** 2;
              if (e < dist) {
                dist = e;
                idx = j;
              }
            }
          }
          if (
            dist < 24 * 24 ||
            (y >= 224 && x < 161) ||
            y > 347 ||
            (x > 265 && x < 404 && y >= 236)
          ) {
            if (Math.abs(x - 207) < 54 && Math.abs(y - 309) < 35) {
              for (let j = 0; j < 640; j += 2) {
                if (Math.abs(j - idx) < 185) continue;
                let e = (x - arc[j][0]) ** 2 + (y - arc[j][1]) ** 2;
                if (e < second) {
                  second = e;
                  idx2 = j;
                }
              }
            }
            infinityMap.push(
              i,
              idx / 640,
              Math.sqrt(dist),
              second < 16 * 16 ? idx2 / 640 : -1,
            );
          } else {
            headMap.push(i, x, y, rand());
          }
        }
      for (let k = 0; k < 155; k++) {
        let x, y;
        for (let j = 0; j < 100; j++) {
          x = 74 + Math.round(rand() * 310);
          y = 70 + Math.round(rand() * 151);
          if (alpha[(y * 525 + x) * 4 + 3] > 190) break;
        }
        particles.push({
          x,
          y,
          r: rand(),
          s: rand(),
          q: rand(),
          z: rand(),
          d: rand(),
        });
      }
      for (let i = 0; i < 80; i++) dust.push([rand(), rand(), rand(), rand()]);
    }
    function glow(c, x, y, size, opacity, colour = "246,145,43") {
      if (opacity < 0.001 || size <= 0) return;
      const g = c.createRadialGradient(x, y, 0, x, y, size);
      g.addColorStop(0, "rgba(" + colour + "," + opacity + ")");
      g.addColorStop(0.26, "rgba(" + colour + "," + opacity * 0.46 + ")");
      g.addColorStop(0.62, "rgba(" + colour + "," + opacity * 0.115 + ")");
      g.addColorStop(1, "rgba(" + colour + ",0)");
      c.save();
      c.globalCompositeOperation = "lighter";
      c.fillStyle = g;
      c.fillRect(x - size, y - size, size * 2, size * 2);
      c.restore();
    }
    function glint(c, x, y, k, a) {
      if (a <= 0.001) return;
      glow(c, x, y, k * 11, a * 0.44);
      glow(c, x, y, k * 4, a * 0.85, "252,186,75");
      c.save();
      c.globalAlpha = a;
      c.fillStyle = "#fffae5";
      c.beginPath();
      c.arc(x, y, k, 0, TAU);
      c.fill();
      c.restore();
    }
    function mote(c, x, y, k, alpha, r = 0, hue = 0) {
      if (alpha < 0.005 || k < 0.01) return;
      c.save();
      c.translate(x, y);
      c.rotate(r);
      c.globalAlpha = clamp(alpha);
      c.fillStyle = hue < 0.3 ? "#ffe9b2" : hue < 0.7 ? "#efad50" : "#ffd78b";
      c.fillRect(-k / 2, -k / 2, k, k);
      if (k > 4) {
        c.fillStyle = "#fff0c1";
        c.fillRect(-k / 2, -k / 2, k, k * 0.23);
      }
      c.restore();
    }
    function trail(c, fn, p, length, size, opacity) {
      if (opacity < 0.002) return;
      c.save();
      c.globalCompositeOperation = "lighter";
      c.lineCap = "round";
      let prev = fn(Math.max(0, p - length));
      for (let i = 1; i <= 38; i++) {
        let v = i / 38,
          cur = fn(Math.max(0, p - (1 - v) * length));
        c.globalAlpha = clamp(v * v * opacity * 0.85);
        c.lineWidth = (0.18 + v * 0.78) * size;
        c.strokeStyle = "#ffbd57";
        c.beginPath();
        c.moveTo(...prev);
        c.lineTo(...cur);
        c.stroke();
        prev = cur;
      }
      c.restore();
      glint(c, ...fn(p), size * 1.35, opacity);
    }
    function strokeLight(c, p, t1, t2, x1, x2, x3, x4, width) {
      const k = phase(p, t1, t2);
      trail(
        c,
        (u) => bez(x1, x2, x3, x4, u),
        k,
        0.48,
        width,
        phase(k, 0, 0.07) * (1 - phase(k, 0.87, 1)),
      );
    }
    const w = 0.187,
      wx = 215 - 516 * w,
      wy = 450 - 205 * w;
    const fireX = [wx + 1001 * w, wx + 1539 * w],
      fireY = wy + 116 * w;
    function flames(t, ignitions) {
      ignitions.forEach((start, j) => {
        const p = phase(t, start, start + 0.18);
        if (!p) return;
        const x = fireX[j],
          y = fireY,
          heat =
            0.91 +
            0.06 * Math.sin(t * 14 + j * 3) +
            0.04 * Math.sin(t * 21 + j * 1.7);
        const flash = Math.sin(p * Math.PI);
        glow(ctx, x, y - 6, 43, (0.18 + flash * 0.18) * p * heat, "249,121,25");
        glow(ctx, x, y - 8, 20, 0.43 * p * heat, "250,148,19");
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(
          w * p * (1 + flash * 0.09),
          w * p * (heat + 0.08 + flash * 0.19),
        );
        ctx.transform(
          1,
          0,
          0.038 * Math.sin(t * 9 + j * 2) + 0.025 * Math.cos(t * 14 + 2 * j),
          1,
          0,
          0,
        );
        const sx = j ? 2039 : 1497,
          crop = j ? 49 : 66;
        ctx.globalAlpha = clamp(p * 2);
        ctx.drawImage(
          sprite,
          sx,
          0,
          crop,
          116,
          sx - (j ? 2067 : 1529),
          -116,
          crop,
          116,
        );
        ctx.restore();
        glint(ctx, x, y - 4, 1.3, flash * 0.86);
      });
    }
    // The same source artwork supplies both lines. The word starts in Russian, then moves
    // down to leave room for the name. The last two letters catch the second flame.
    function render(t) {
      t = Math.max(0, Math.min(3, t));

      const settle = phase(t, 0.3, 1.47);
      const z = lerp(0.48, w, settle),
        cx = lerp(342, 264, settle),
        cy = lerp(194, 205, settle);
      const ty = 450,
        mx = lerp(215, 215 - 780 * w, settle);
      const toWorld = ([x, y]) => [mx + (x - cx) * z, ty + (y - cy) * z];
      const head = phase(t, -0.127, 0.4);
      const trace = phase(t, 0.57, 1.61);
      const alive = phase(t, -0.14, 0.37);
      const motes = alive * (1 - phase(t, 1.76, 2.68));
      glow(ctx, 215, ty, 179, alive * 0.074 + 0.045 * motes);
      for (const [a, b, c, d] of dust) {
        let x = 215 + Math.sin(a * TAU) * (58 + b * 141),
          y = ty + Math.cos(a * TAU) * (40 + b * 112) - t * (4 + c * 7);
        mote(
          ctx,
          x,
          y,
          0.3 + 1.1 * c,
          motes * (0.24 + 0.17 * Math.sin(d * 28 + t * 3)),
          d,
          c,
        );
      }
      ctx.save();
      ctx.translate(mx, ty);
      ctx.scale(z, z);
      ctx.translate(-cx, -cy);
      const data = pixels.data,
        src = markSource.data;
      for (let k = 0; k < headMap.length; k += 4) {
        const i = headMap[k],
          x = headMap[k + 1],
          y = headMap[k + 2],
          random = headMap[k + 3];
        const q = 0.55 * (1 - x / 525) + 0.07 * (y / 410) + 0.035 * random;
        let a = phase(head, q * 0.89 - 0.1, q * 0.89 + 0.33);
        if (x < 365)
          a *=
            1 -
            0.71 *
              phase(t, 0.22, 0.71) *
              (1 - phase(t, 1.08, 1.68)) *
              clamp((365 - x) / 145);
        data[i] = src[i] * a;
      }
      // Arc length orders the two crossing ribbons. A bright tip travels just ahead of the reveal.
      for (let k = 0; k < infinityMap.length; k += 4) {
        const i = infinityMap[k],
          f = infinityMap[k + 1],
          dist = infinityMap[k + 2];
        let distance = f;
        const other = infinityMap[k + 3];
        if (other >= 0) distance = Math.min(distance, other);
        let a = phase(
          trace,
          distance * 0.956 + Math.min(dist, 22) * 0.0009,
          distance * 0.956 + 0.044,
        );
        if (trace >= 1) a = 1;
        data[i] = src[i] * a;
      }
      mark.putImageData(pixels, 0, 0);
      ctx.drawImage(mark.canvas, 0, 0);
      if (t < 1.26) {
        // Loose tiles along the back of the jaw soften the gap before the ribbon arrives.
        const a = phase(t, -0.14, 0.28) * (1 - phase(t, 0.4, 1.26));
        for (let j = 0; j < 131; j++) {
          const { r, s, q, z } = particles[j];
          const drift = phase(t, 0.15 + q * 0.16, 0.98 + z * 0.23);
          const x = 418 - 185 * r * (1 - s * 0.49) - drift * (59 + 83 * q);
          const y = 203 + 134 * s - 16 * drift + 22 * Math.sin(q * 7) * drift;
          mote(
            ctx,
            x,
            y,
            2 + z * 8,
            a * (0.8 - 0.45 * s) * (0.43 + 0.57 * (1 - r)) * (1 - 0.5 * drift),
            drift * q,
            r,
          );
        }
      }
      for (let i = 0; i < particles.length; i++) {
        let o = particles[i],
          p,
          x,
          y,
          alpha,
          size;
        {
          const delay = 0.16 + o.q * 0.31,
            life = 0.37 + o.s * 0.33;
          p = clamp((t - delay) / life);
          if (!p || p === 1) continue;
          const dest = at(0.002 + o.r * 0.24);
          [x, y] = bez(
            [o.x, o.y],
            [o.x - 70 - o.s * 180, o.y - 18 - o.r * 88],
            [4 - o.z * 80, 120 + o.s * 125],
            dest,
            smooth(p),
          );
          alpha = Math.sin(Math.PI * p) ** 0.65;
          size = (2 + o.z * 9) * (1 - 0.67 * p);
        }
        if (i % 11 === 0) glow(ctx, x, y, 24, alpha * 0.29);
        mote(
          ctx,
          x,
          y,
          size,
          alpha * (0.54 + 0.46 * o.d),
          Math.sin(p * Math.PI) * o.q * 1.4,
          o.r,
        );
      }
      if (trace > 0 && trace < 1) {
        const shine = phase(trace, 0, 0.07) * (1 - phase(trace, 0.9, 1));
        trail(ctx, (f) => at(f), trace, 0.21, 6.1, shine);
      }
      ctx.restore();

      const wick1 = [fireX[0], fireY - 6],
        wick2 = [fireX[1], fireY - 6];
      {
        strokeLight(
          ctx,
          t,
          1.26,
          1.79,
          toWorld([337, 374]),
          [153, 501],
          [222, 379],
          wick1,
          1.55,
        );
        strokeLight(
          ctx,
          t,
          1.79,
          2.08,
          wick1,
          [343, 402],
          [375, 411],
          wick2,
          1.28,
        );
      }
      const cuts = [0, 166, 320, 506, 673, 969, 1035, 1226, 1287, 1511, 1560];
      ctx.save();
      ctx.translate(wx, wy);
      ctx.scale(w, w);
      for (let j = 0; j < 10; j++) {
        let a = cuts[j],
          b = cuts[j + 1];
        let start = 1.14 + j * 0.061;
        let f = phase(t, start, start + 0.39);
        ctx.globalAlpha = f;
        ctx.drawImage(
          word.canvas,
          a,
          0,
          b - a,
          410,
          a,
          (1 - f) * 32,
          b - a,
          410,
        );
      }
      const sub = phase(t, 1.7, 2.18);
      ctx.globalAlpha = sub;
      ctx.drawImage(subtitle.canvas, 0, 16 * (1 - sub));
      ctx.restore();
      flames(t, [1.74, 2.04]);
    }

    return { sprite, prepare, render };
  })();
  const clamp = (n) => Math.min(1, Math.max(0, n)),
    fade = (n) => clamp(n) ** 2 * (3 - 2 * clamp(n)),
    lerp = (a, b, u) => a + (b - a) * u;
  let seed = 32;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const sparks = Array.from({ length: 140 }, () => ({
    x: rand(),
    y: rand(),
    r: rand() ** 3 * 1.55 + 0.3,
    d: rand(),
    phase: rand() * 6.28,
  }));
  async function start() {
    await cinema.sprite.decode();
    while (window.finishMemoryOpening && !document.querySelector(".nav-logo .brand-motion")) {
      await new Promise(requestAnimationFrame);
    }
    if (!window.finishMemoryOpening) return;
    const logo = document.querySelector(".nav-logo .brand-motion");
    if (!logo || !ctx || scrollY > 0) throw Error();
    cinema.prepare();
    document.body.append(canvas);
    const finish = window.finishMemoryOpening();
    const startTime = performance.now();
    let w = 0,
      h = 0,
      scale;
    function tick(now) {
      if (!canvas.isConnected) return;
      const t = clamp((now - startTime) / 3300);
      if (t >= 1 || scrollY > 0) return finish();
      if (w !== canvas.clientWidth || h !== canvas.clientHeight) {
        w = canvas.clientWidth;
        h = canvas.clientHeight;
        scale = Math.min(2, devicePixelRatio, Math.sqrt(1700000 / (w * h)));
        canvas.width = w * scale;
        canvas.height = h * scale;
        ctx.scale(scale, scale);
      }
      const rect = logo.getBoundingClientRect();
      if (!rect.width) return finish();
      const fly = fade((t - 0.61) / 0.375),
        open = fade((fly - 0.08) / 0.91);
      const width = lerp(
        Math.min(590, w * 0.77, h * 1.45) * (0.94 + 0.06 * fade(t / 0.42)),
        rect.width,
        fly,
      );
      const cx =
        lerp(w / 2, rect.x + rect.width / 2, fly) -
        0.048 * w * Math.sin(fly * Math.PI);
      const cy =
        lerp(h * 0.45, rect.y + rect.height / 2, fly) -
        0.06 * h * Math.sin(fly * Math.PI) +
        (1 - fade(t / 0.28)) * 10;
      if (open > 0) document.documentElement.style.setProperty("--opening-opacity", 1 - open);
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      for (const a of sparks) {
        const alpha =
          (0.38 + 0.22 * Math.sin(t * 7 + a.phase)) *
          (1 - open) *
          fade(t / 0.11);
        const x = w * a.x + Math.sin(t * 4 + a.phase) * 10,
          y = h * a.y - 70 * t * a.d;
        ctx.beginPath();
        ctx.fillStyle = "rgba(255,196,114," + alpha + ")";
        ctx.arc(x, y, a.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (t < 0.61) {
        const k = width / (2088 * 0.187);
        ctx.translate(cx, cy);
        ctx.scale(k, k);
        ctx.translate(-215, -450);
        cinema.render((2.67 * t) / 0.61);
      } else {
        const height = lerp((width * 410) / 2088, rect.height, fly);
        ctx.drawImage(logo.naturalWidth ? logo : cinema.sprite, cx - width / 2, cy - height / 2, width, height);
      }
      ctx.restore();
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
  start().catch(() => window.finishMemoryOpening?.()());
})();
