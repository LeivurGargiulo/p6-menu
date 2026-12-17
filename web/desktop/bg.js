// Fondos del modo Escritorio. bg = { type: "none"|"image"|"video"|"shader"|"web", ... } (ver desktop.js).
//   image/video/web: { pkg, file }  → archivos importados, servidos por wall://
//   shader: { id } (incluido) o { pkg, file } (shader propio, GLSL o Shadertoy), con { c1, c2, c3, speed, scale, fps }
//   web: además { props } con los valores de las propiedades de Wallpaper Engine ({ clave: valor })
(() => {
  "use strict";
  const D = window.P6D, el = D.el;

  const hex3 = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ""); const n = m ? parseInt(m[1], 16) : 0xffffff; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

  // ---------------------------------------------------------------- shader (WebGL)
  function shaderBg(root, cfg) {
    const cv = el("canvas"); root.append(cv);
    const note = el("div", { style: "position:absolute;left:24px;bottom:24px;max-width:70%;color:#fcc;font:13px monospace;white-space:pre-wrap;display:none" }); root.append(note);
    const gl = cv.getContext("webgl", { antialias: false, alpha: false, powerPreference: "high-performance" });
    let prog = null, raf = 0, paused = false, dead = false, tPrev = 0, tAcc = 0, lastDraw = 0, U = {};
    const aud = [0, 0, 0];
    const fail = msg => { note.textContent = "Shader: " + msg; note.style.display = "block"; D.toast("Error en el shader: " + msg.split("\n")[0]); };
    if (!gl) { fail("WebGL no disponible"); return { setPaused() {}, update() {}, destroy() { cv.remove(); note.remove(); } }; }

    const build = src => {
      const sh = (type, code) => { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "no compila"); return s; };
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, "attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }"));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, src));
      gl.bindAttribLocation(p, 0, "p"); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "no enlaza");
      return p;
    };
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const size = () => {
      const s = Math.max(.25, Math.min(1, +cfg.scale || .6)), d = (window.devicePixelRatio || 1) * s;
      cv.width = Math.max(2, Math.round(innerWidth * d)); cv.height = Math.max(2, Math.round(innerHeight * d));
      gl.viewport(0, 0, cv.width, cv.height);
    };
    const onResize = () => size(); addEventListener("resize", onResize); size();

    const colors = () => {
      const def = (D.shaders.byId[cfg.id] || {}).colors || ["#ffffff", "#aaaaaa", "#000000"];
      return [hex3(cfg.c1 || def[0]), hex3(cfg.c2 || def[1]), hex3(cfg.c3 || def[2])];
    };
    function tick(now) {
      if (dead || paused) return;
      raf = requestAnimationFrame(tick);
      const gap = 1000 / Math.max(10, Math.min(60, +cfg.fps || 30));
      if (now - lastDraw < gap - 2) return;
      lastDraw = now;
      const dt = tPrev ? Math.min(.25, (now - tPrev) / 1000) : 0; tPrev = now;
      tAcc += dt * (+cfg.speed || 1);
      const a = D.last.audio || {};
      aud[0] += ((a.bass || 0) - aud[0]) * .3; aud[1] += ((a.mid || 0) - aud[1]) * .3; aud[2] += ((a.hi || 0) - aud[2]) * .3;
      const [c1, c2, c3] = colors();
      gl.uniform3f(U.iResolution, cv.width, cv.height, 1);
      gl.uniform1f(U.iTime, tAcc);
      gl.uniform3f(U.uAudio, aud[0], aud[1], aud[2]);
      gl.uniform3fv(U.uC1, c1); gl.uniform3fv(U.uC2, c2); gl.uniform3fv(U.uC3, c3);
      gl.uniform4f(U.iMouse, 0, 0, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    (async () => {
      try {
        let src;
        if (cfg.pkg) {
          const code = await (await fetch(D.wallUrl(cfg.pkg, cfg.file))).text();
          src = /void\s+mainImage\s*\(/.test(code) ? D.shaders.wrapToy(code) : code;
        } else src = (D.shaders.byId[cfg.id] || D.shaders.list[0]).src;
        prog = build(src); gl.useProgram(prog);
        for (const n of ["iResolution", "iTime", "uAudio", "uC1", "uC2", "uC3", "iMouse"]) U[n] = gl.getUniformLocation(prog, n);
        tick(performance.now());
      } catch (e) { fail(String(e.message || e)); }
    })();

    return {
      setPaused(p) { paused = p; cancelAnimationFrame(raf); if (!p) { tPrev = 0; raf = requestAnimationFrame(tick); } },
      update(c) { cfg = c; size(); },
      destroy() { dead = true; cancelAnimationFrame(raf); removeEventListener("resize", onResize); const x = gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); cv.remove(); note.remove(); },
    };
  }

  // ---------------------------------------------------------------- imagen / vídeo
  function imageBg(root, cfg) {
    const url = D.wallUrl(cfg.pkg, cfg.file);
    const im = el("img", { src: url, draggable: false }); im.style.objectFit = cfg.fit || "cover"; root.append(im);
    return {
      setPaused(p) { im.src = p ? "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" : url; },   // un GIF no se puede pausar: se descarga
      update(c) { im.style.objectFit = c.fit || "cover"; }, destroy() { im.remove(); },
    };
  }
  function videoBg(root, cfg) {
    const v = el("video", { src: D.wallUrl(cfg.pkg, cfg.file), muted: true, loop: true, autoplay: true, playsInline: true });
    v.style.objectFit = cfg.fit || "cover"; v.playbackRate = +cfg.speed || 1; root.append(v);
    v.onerror = () => D.toast("No se puede reproducir este vídeo (códec no admitido). Prueba con MP4 H.264 o WebM.", 7000);
    v.play().catch(() => {});
    return {
      setPaused(p) { if (p) v.pause(); else v.play().catch(() => {}); },
      update(c) { v.style.objectFit = c.fit || "cover"; v.playbackRate = +c.speed || 1; }, destroy() { v.pause(); v.removeAttribute("src"); v.load(); v.remove(); },
    };
  }

  // ---------------------------------------------------------------- web (HTML / Wallpaper Engine)
  const to128 = bands => {                    // 32 bandas → 128 valores (64 por canal) como los da Wallpaper Engine
    const out = new Array(128), n = bands.length;
    for (let i = 0; i < 64; i++) { const f = i / 63 * (n - 1), a = Math.floor(f), b = Math.min(n - 1, a + 1), v = Math.min(1, ((bands[a] || 0) * (1 - (f - a)) + (bands[b] || 0) * (f - a)) * 1.15); out[i] = v; out[i + 64] = v; }
    return out;
  };
  function webBg(root, cfg) {
    const fr = el("iframe", { src: D.wallUrl(cfg.pkg, cfg.file), allow: "autoplay; fullscreen" });
    root.append(fr);
    let ready = false, paused = false;
    const post = m => { try { fr.contentWindow.postMessage(m, "*"); } catch {} };
    const propsMsg = p => { const o = {}; for (const [k, v] of Object.entries(p || {})) o[k] = { value: v }; return o; };
    const sendAll = () => { post({ p6: "general", general: { fps: 30 } }); post({ p6: "props", props: propsMsg(cfg.props) }); if (D.last.nowplaying) post({ p6: "media", data: D.last.nowplaying }); if (paused) post({ p6: "paused", v: true }); };
    const onMsg = e => { if (e.source === fr.contentWindow && e.data && e.data.p6 === "ready") { ready = true; sendAll(); } };
    addEventListener("message", onMsg);
    const offA = D.on("audio", d => { if (ready && !paused && d.bands) post({ p6: "audio", data: to128(d.bands) }); });
    const offM = D.on("nowplaying", d => { if (ready) post({ p6: "media", data: d }); });
    return {
      setPaused(p) { paused = p; if (ready) post({ p6: "paused", v: p }); },
      update(c) { cfg = c; if (ready) post({ p6: "props", props: propsMsg(c.props) }); },
      destroy() { removeEventListener("message", onMsg); offA(); offM(); fr.src = "about:blank"; fr.remove(); },
    };
  }

  const makers = { shader: shaderBg, image: imageBg, video: videoBg, web: webBg };
  D.bg = {
    /** Monta el fondo en `root`. Devuelve { setPaused(bool), update(cfg), destroy() }. */
    mount(root, cfg) {
      const m = makers[cfg && cfg.type];
      if (!m) return { setPaused() {}, update() {}, destroy() {} };
      try { return m(root, cfg); } catch (e) { console.error(e); D.toast("No se pudo mostrar el fondo: " + e.message); return { setPaused() {}, update() {}, destroy() {} }; }
    },
  };
})();
