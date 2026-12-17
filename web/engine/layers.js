// Capas de fondo del motor universal. Un preset declara su escena en preset.json:
//   "scene": { "menu": [ {type:"gradient", ...}, {type:"rays", ...} ], "list": [ ... ] }
// Cada capa se dibuja en el espacio de diseño 1920x1080 (el sobrante de la ventana, `env.ox/oy`, es "sangrado").
// Colores: nombre de la paleta del preset ("pink") o cualquier color CSS ("#fff", "rgba(0,0,0,.4)").
//
// RENDIMIENTO: las capas estáticas (sin movimiento) se dibujan UNA vez en un lienzo aparte y se copian; si toda la
// escena es estática el lienzo ni se vuelve a dibujar hasta que cambia de tamaño o de pantalla. Solo las capas con
// movimiento ("dynamic") cuestan algo por cuadro.
window.P6Layers = (() => {
  "use strict";

  // ---- utilidades
  // Aleatorio determinista (mulberry32): las partículas son iguales en cada arranque y en cada pantalla.
  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const rad = d => d * Math.PI / 180;
  const num = (v, d) => (typeof v === "number" ? v : d);
  const range = (v, d) => Array.isArray(v) ? v : [v ?? d, v ?? d];
  const col = (env, c) => (env.P && env.P[c]) || c;
  const rect = env => [-env.ox, -env.oy, 1920 + 2 * env.ox, 1080 + 2 * env.oy];   // toda la ventana en coordenadas de diseño

  function smooth(ctx, pts) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) ctx.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    const l = pts[pts.length - 1]; ctx.lineTo(l[0], l[1]);
  }
  function wavy(ctx, cx, cy, r, t, ph, n, a) {
    ctx.beginPath();
    for (let th = 0; th <= Math.PI * 2 + .05; th += .035) {
      const rr = r + a * Math.sin(n * th + ph + t * .6) + a * .5 * Math.sin((n + 3) * th - t * .4);
      const x = cx + rr * Math.cos(th), y = cy + rr * Math.sin(th);
      th === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  // degradado lineal que cubre `rect` con un ángulo (0° = de izquierda a derecha, 90° = de arriba abajo)
  function linear(ctx, env, angle, stops) {
    const [x, y, w, h] = rect(env), a = rad(angle), cx = x + w / 2, cy = y + h / 2;
    const half = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h) / 2;
    const g = ctx.createLinearGradient(cx - Math.cos(a) * half, cy - Math.sin(a) * half, cx + Math.cos(a) * half, cy + Math.sin(a) * half);
    for (const [p, c] of stops) g.addColorStop(p, col(env, c));
    return g;
  }

  // sprite de brillo (círculo con degradado radial) por color; se dibuja con drawImage (barato)
  const glows = {};
  function glow(c) {
    if (glows[c]) return glows[c];
    const s = document.createElement("canvas"); s.width = s.height = 64; const g = s.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, c); r.addColorStop(.25, c); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.globalAlpha = 1; g.fillRect(0, 0, 64, 64);
    return glows[c] = s;
  }

  // ---- tipos de capa. Cada uno recibe (spec, env) y devuelve { dynamic, draw(ctx, t, env) }
  const TYPES = {
    // Color liso.
    fill: spec => ({ dynamic: false, draw(ctx, t, env) { ctx.fillStyle = col(env, spec.color); ctx.fillRect(...rect(env)); } }),

    // Degradado: kind "linear" (angle, stops) o "radial" (cx, cy, r, stops).
    gradient: spec => ({
      dynamic: false,
      draw(ctx, t, env) {
        let g;
        if (spec.kind === "radial") {
          g = ctx.createRadialGradient(spec.cx ?? 960, spec.cy ?? 540, 0, spec.cx ?? 960, spec.cy ?? 540, spec.r ?? 1000);
          for (const [p, c] of spec.stops) g.addColorStop(p, col(env, c));
        } else g = linear(ctx, env, num(spec.angle, 90), spec.stops);
        ctx.globalAlpha = num(spec.alpha, 1); ctx.fillStyle = g; ctx.fillRect(...rect(env)); ctx.globalAlpha = 1;
      }
    }),

    // Cintas onduladas que reaccionan al audio (diseño P6): items:[{pts,cols,dy,w}]
    ribbons: spec => ({
      dynamic: true,
      draw(ctx, t, env) {
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        const amp = 1 + env.audio.mid * 1.8, px = env.pmx * 26, py = env.pmy * 18;
        spec.items.forEach((R, k) => {
          const ext = p => [p[0] <= 0 ? p[0] - env.ox : p[0] >= 1900 ? p[0] + env.ox : p[0], p[1] <= 0 ? p[1] - env.oy : p[1] >= 1080 ? p[1] + env.oy : p[1]];
          const pts = R.pts.map(ext).map((p, i) => [p[0] + Math.cos(t * .5 + i * 1.7 + k) * 14 + px * (1 + k * .2), p[1] + Math.sin(t * .8 + i * 1.3 + k * 2) * 20 * amp + py]);
          R.cols.forEach((c, j) => {
            ctx.save(); ctx.translate(0, R.dy[j]); ctx.strokeStyle = col(env, c); ctx.lineWidth = R.w * (1 + env.audio.bass * .22);
            smooth(ctx, pts); ctx.stroke(); ctx.restore();
          });
        });
      }
    }),

    // Anillos concéntricos que "respiran" (diseño P6, pantalla de lista): base, center, rings:[[color,radio]], lines:[radio]
    waves: spec => ({
      dynamic: true,
      draw(ctx, t, env) {
        if (spec.base) { ctx.fillStyle = col(env, spec.base); ctx.fillRect(...rect(env)); }
        const c = spec.center || [-260, 1330], cx = c[0] + env.pmx * 40, cy = c[1] + env.pmy * 30, b = env.audio.bass * 26;
        spec.rings.forEach(([cc, r], i) => { ctx.fillStyle = col(env, cc); wavy(ctx, cx, cy, r + b * (i % 3 === 0 ? 1 : .5), t + i, i * 1.3, 3 + (i % 3), 26 + env.audio.mid * 20); ctx.fill(); });
        if (spec.lines) {
          ctx.lineWidth = 12; ctx.strokeStyle = col(env, spec.lineColor || "yellow");
          spec.lines.forEach((r, i) => { wavy(ctx, cx, cy, r, t, i * 2, 4, 24); ctx.stroke(); });
        }
      }
    }),

    // Bandas diagonales/inclinadas: angle, items:[{color, at (0..1 a lo ancho), size (px), alpha}], drift (px/s, opcional)
    bands: spec => ({
      dynamic: !!spec.drift,
      draw(ctx, t, env) {
        const [x, y, w, h] = rect(env), a = rad(num(spec.angle, 20)), len = Math.hypot(w, h) * 1.2, span = Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * h;
        ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate(a);
        const shift = (spec.drift || 0) * t;
        for (const it of spec.items) {
          const off = (it.at - .5) * span + (it.drift ?? spec.drift ? ((shift * (it.speed || 1)) % span) : 0);
          ctx.globalAlpha = num(it.alpha, 1); ctx.fillStyle = col(env, it.color);
          ctx.fillRect(-len / 2, off - it.size / 2, len, it.size);
        }
        ctx.restore(); ctx.globalAlpha = 1;
      }
    }),

    // Haces de luz que salen de un punto: origin [x,y], angle (hacia dónde apuntan, 90 = abajo), count, spread (grados), length, color, alpha, sway (grados de vaivén)
    rays: spec => {
      const R = rng(spec.seed || 7), n = spec.count || 8, rs = Array.from({ length: n }, () => ({ a: R() - .5, w: .3 + R() * .9, p: R() * 6.28, al: .45 + R() * .55 }));
      return {
        dynamic: !!spec.sway,
        draw(ctx, t, env) {
          const [ox_, oy_] = spec.origin || [960, -100], base = num(spec.angle, 90), spread = num(spec.spread, 50), len = num(spec.length, 1700), sw = num(spec.sway, 0);
          ctx.save(); ctx.translate(ox_, oy_);
          for (const r of rs) {
            const a = rad(base + r.a * spread + (sw ? Math.sin(t * .25 + r.p) * sw : 0)), hw = rad(num(spec.width, 3)) * r.w;
            const g = ctx.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
            g.addColorStop(0, col(env, spec.color || "#fff")); g.addColorStop(1, "rgba(255,255,255,0)");
            ctx.globalAlpha = num(spec.alpha, .2) * r.al; ctx.fillStyle = g;
            ctx.beginPath(); ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(a - hw) * len, Math.sin(a - hw) * len); ctx.lineTo(Math.cos(a + hw) * len, Math.sin(a + hw) * len); ctx.closePath(); ctx.fill();
          }
          ctx.restore(); ctx.globalAlpha = 1;
        }
      };
    },

    // Partículas (polvo, nieve, brasas, luciérnagas, pétalos...): count, colors[], size [min,max], vx/vy (px/s), twinkle, shape "dot"|"line"|"diamond"
    particles: spec => {
      const R = rng(spec.seed || 3), n = spec.count || 80, [s0, s1] = range(spec.size, 3), cols = [].concat(spec.colors || spec.color || "#fff");
      const ps = Array.from({ length: n }, () => ({ x: R(), y: R(), s: s0 + R() * (s1 - s0), c: cols[Math.floor(R() * cols.length)], k: .4 + R() * .9, p: R() * 6.28, a: .35 + R() * .65 }));
      return {
        dynamic: true,
        draw(ctx, t, env) {
          const [X, Y, W, H] = rect(env), vx = num(spec.vx, 0), vy = num(spec.vy, 20), tw = num(spec.twinkle, 0), sway = num(spec.sway, 0);
          for (const p of ps) {
            const x = X + (((p.x * W + vx * p.k * t + (sway ? Math.sin(t * .7 + p.p) * sway : 0)) % W) + W) % W;
            const y = Y + (((p.y * H + vy * p.k * t) % H) + H) % H;
            ctx.globalAlpha = num(spec.alpha, 1) * p.a * (tw ? .55 + .45 * Math.sin(t * tw * p.k + p.p) : 1);
            ctx.fillStyle = col(env, p.c);
            if (spec.shape === "line") { ctx.fillRect(x, y, p.s * .25, p.s * 3); }
            else if (spec.shape === "square") { ctx.fillRect(x, y, p.s, p.s); }
            else if (spec.shape === "glow") { const sp = glow(col(env, p.c)), d = p.s * 6; ctx.drawImage(sp, x - d / 2, y - d / 2, d, d); }
            else if (spec.shape === "diamond") { ctx.beginPath(); ctx.moveTo(x, y - p.s); ctx.lineTo(x + p.s, y); ctx.lineTo(x, y + p.s); ctx.lineTo(x - p.s, y); ctx.fill(); }
            else { ctx.beginPath(); ctx.arc(x, y, p.s, 0, 6.2832); ctx.fill(); }
          }
          ctx.globalAlpha = 1;
        }
      };
    },

    // Siluetas procedurales a lo ancho de la ventana: kind "city" | "hills" | "pines"; base (y del suelo), height (px máx), color, alpha, seed
    silhouette: spec => ({
      dynamic: false,
      draw(ctx, t, env) {
        const [x, , w] = rect(env), R = rng(spec.seed || 5), base = num(spec.base, 1080 + env.oy), H = num(spec.height, 300);
        ctx.globalAlpha = num(spec.alpha, 1); ctx.fillStyle = col(env, spec.color || "#000");
        if (spec.kind === "city") {
          for (let bx = x; bx < x + w; ) { const bw = 40 + R() * 90, bh = H * (.25 + R() * .75); ctx.fillRect(bx, base - bh, bw + 1, bh + 400); bx += bw * (.7 + R() * .5); }
        } else if (spec.kind === "pines") {
          for (let px = x - 40; px < x + w + 40; px += 26 + R() * 44) {
            const ph = H * (.35 + R() * .65), pw = ph * (.28 + R() * .1);
            ctx.beginPath(); ctx.moveTo(px, base - ph); ctx.lineTo(px + pw, base); ctx.lineTo(px - pw, base); ctx.closePath(); ctx.fill();
          }
          ctx.fillRect(x, base - 6, w, 400);
        } else {                                          // colinas suaves
          const a = R() * 6, b = R() * 6;
          ctx.beginPath(); ctx.moveTo(x, base + 400);
          for (let px = x; px <= x + w + 20; px += 20) ctx.lineTo(px, base - H * (.55 + .3 * Math.sin(px * .0032 + a) + .15 * Math.sin(px * .0091 + b)));
          ctx.lineTo(x + w + 20, base + 400); ctx.closePath(); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }),

    // Rayas repetidas: angle, gap, width, color, alpha
    stripes: spec => ({
      dynamic: false,
      draw(ctx, t, env) {
        const [x, y, w, h] = rect(env), a = rad(num(spec.angle, 45)), len = Math.hypot(w, h), gap = num(spec.gap, 40);
        ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate(a);
        ctx.globalAlpha = num(spec.alpha, .1); ctx.fillStyle = col(env, spec.color || "#000");
        for (let o = -len / 2; o < len / 2; o += gap) ctx.fillRect(-len / 2, o, len, num(spec.width, 6));
        ctx.restore(); ctx.globalAlpha = 1;
      }
    }),

    // Círculos/anillos decorativos: items:[{x,y,r,color,alpha,line}] (line = grosor del anillo; sin line = círculo lleno)
    circles: spec => ({
      dynamic: !!spec.pulse,
      draw(ctx, t, env) {
        const k = spec.pulse ? 1 + env.audio.bass * spec.pulse : 1;
        for (const c of spec.items) {
          ctx.globalAlpha = num(c.alpha, 1); ctx.beginPath(); ctx.arc(c.x, c.y, c.r * k, 0, 6.2832);
          if (c.line) { ctx.lineWidth = c.line; ctx.strokeStyle = col(env, c.color); ctx.stroke(); } else { ctx.fillStyle = col(env, c.color); ctx.fill(); }
        }
        ctx.globalAlpha = 1;
      }
    }),

    // Polígonos libres: items:[{pts:[[x,y]...], color, alpha}] (paneles inclinados, cuñas, etc.)
    polygons: spec => ({
      dynamic: false,
      draw(ctx, t, env) {
        for (const p of spec.items) {
          ctx.globalAlpha = num(p.alpha, 1); ctx.fillStyle = col(env, p.color);
          ctx.beginPath(); p.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }),

    // Cuadrícula (estilo HUD/técnico): size, color, alpha, line
    grid: spec => ({
      dynamic: false,
      draw(ctx, t, env) {
        const [x, y, w, h] = rect(env), s = num(spec.size, 80);
        ctx.globalAlpha = num(spec.alpha, .12); ctx.strokeStyle = col(env, spec.color || "#fff"); ctx.lineWidth = num(spec.line, 1.5); ctx.beginPath();
        for (let gx = Math.ceil(x / s) * s; gx < x + w; gx += s) { ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); }
        for (let gy = Math.ceil(y / s) * s; gy < y + h; gy += s) { ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); }
        ctx.stroke(); ctx.globalAlpha = 1;
      }
    }),

    // Líneas de barrido horizontales (pantalla CRT/terminal): gap, alpha
    scanlines: spec => ({
      dynamic: false,
      draw(ctx, t, env) {
        const [x, y, w, h] = rect(env), g = num(spec.gap, 4);
        ctx.globalAlpha = num(spec.alpha, .12); ctx.fillStyle = col(env, spec.color || "#000");
        for (let yy = Math.ceil(y / g) * g; yy < y + h; yy += g) ctx.fillRect(x, yy, w, g / 2);
        ctx.globalAlpha = 1;
      }
    }),

    // Viñeta: oscurece los bordes. strength 0..1, color
    vignette: spec => ({
      dynamic: false,
      draw(ctx, t, env) {
        const [x, y, w, h] = rect(env), r = Math.hypot(w, h) / 2, g = ctx.createRadialGradient(x + w / 2, y + h / 2, r * num(spec.inner, .45), x + w / 2, y + h / 2, r);
        g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, col(env, spec.color || "#000"));
        ctx.globalAlpha = num(spec.strength, .5); ctx.fillStyle = g; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1;
      }
    }),

    // Grano de película: ruido pregenerado (256 px) repetido. alpha. Estático (no parpadea, para no costar nada).
    grain: spec => {
      let pat = null;
      return {
        dynamic: false,
        draw(ctx, t, env) {
          if (!pat) {
            const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"), d = g.createImageData(256, 256), R = rng(11);
            for (let i = 0; i < d.data.length; i += 4) { const v = R() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
            g.putImageData(d, 0, 0); pat = ctx.createPattern(c, "repeat");
          }
          ctx.globalAlpha = num(spec.alpha, .06); ctx.fillStyle = pat; ctx.fillRect(...rect(env)); ctx.globalAlpha = 1;
        }
      };
    },

    // Texto decorativo gigante: text, x, y, size, color, alpha, rotate (grados), weight, font (por defecto la del tema)
    text: spec => ({
      dynamic: false,
      draw(ctx, t, env) {
        ctx.save(); ctx.translate(spec.x ?? 960, spec.y ?? 540); ctx.rotate(rad(num(spec.rotate, 0)));
        ctx.globalAlpha = num(spec.alpha, .1); ctx.fillStyle = col(env, spec.color || "#fff");
        ctx.font = `${spec.weight || ""} ${num(spec.size, 400)}px ${spec.font || getComputedStyle(document.body).fontFamily}`;
        ctx.textAlign = spec.align || "center"; ctx.textBaseline = "middle"; ctx.fillText(spec.text || "", 0, 0);
        ctx.restore(); ctx.globalAlpha = 1;
      }
    }),

    // Ecualizador de audio: barras en el borde inferior (se apaga con widgets.equalizer=false). color, alpha, height
    eq: spec => ({
      dynamic: true, isEq: true,
      draw(ctx, t, env) {
        if (env.eq === false) return;
        const b = env.audio.bands, n = b.length, W = 1920 + 2 * env.ox, bw = W / n, base = 1080 + env.oy, w = bw * .62, mh = num(spec.height, 150);
        ctx.fillStyle = col(env, spec.color || "rgba(255,254,251,.42)"); ctx.globalAlpha = num(spec.alpha, 1);
        for (let i = 0; i < n; i++) { const h = 14 + b[i] * mh; ctx.beginPath(); ctx.roundRect(-env.ox + i * bw + (bw - w) / 2, base - h, w, h + 20, spec.square ? 0 : [w / 2, w / 2, 0, 0]); ctx.fill(); }
        ctx.globalAlpha = 1;
      }
    })
  };

  // ---- composición de una pantalla: capas estáticas iniciales a un lienzo aparte, el resto cada cuadro
  function compose(specs, env) {
    const layers = (specs || []).filter(s => !s.disabled).map(s => {
      const make = TYPES[s.type];
      if (!make) { console.warn("capa desconocida:", s.type); return null; }
      return { spec: s, ...make(s, env) };
    }).filter(Boolean);
    let k = 0; while (k < layers.length && !layers[k].dynamic) k++;       // k = cuántas capas estáticas hay al principio
    const baked = layers.slice(0, k), live = layers.slice(k);
    let bake = null, bakeKey = "";
    return {
      dynamic: live.length > 0,
      draw(ctx, t, env, transform) {
        if (baked.length) {
          const key = `${ctx.canvas.width}x${ctx.canvas.height}:${env.ox}:${env.oy}`;
          if (!bake || key !== bakeKey) {
            bake = bake || document.createElement("canvas"); bake.width = ctx.canvas.width; bake.height = ctx.canvas.height; bakeKey = key;
            const b = bake.getContext("2d"); b.setTransform(...transform);
            for (const l of baked) l.draw(b, 0, env);
          }
          ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(bake, 0, 0); ctx.restore();
        }
        for (const l of live) l.draw(ctx, t, env);
      },
      invalidate() { bakeKey = ""; }
    };
  }

  return { compose, TYPES };
})();
