(() => {
"use strict";
const C = window.P6_CONFIG;
const P = C.palette;
// Rendimiento (user.json → performance): tope de fps del lienzo y escala de resolución interna.
const PERF = C.performance || {};
// Efectos apagables para medir rendimiento: canvas, bob (letras), blur (fondo), shadow (sombras de texto), eq.
const OFF = new Set((new URLSearchParams(location.search).get("off") || "").split(",").filter(Boolean));
const OFF_KEYS = { 1: "canvas", 2: "bob", 3: "blur", 4: "shadow", 5: "eq" };
const syncOff = () => { for (const k of Object.values(OFF_KEYS)) document.body.classList.toggle("off-" + k, OFF.has(k)); };
const FPS = Math.max(10, Math.min(60, +PERF.fps || 30));
const RS = Math.max(.4, Math.min(1, +PERF.renderScale || 1));
const $ = s => document.querySelector(s);
const stage = $("#stage"), cv = $("#fx"), ctx = cv.getContext("2d");
const root = document.documentElement;
for (const [k, v] of Object.entries(P)) root.style.setProperty("--" + k, v);   // --<nombre> por cada color de la paleta
// Variables de tema del preset (preset.json → theme): tipografía, colores de texto, sombras, formas...
for (const [k, v] of Object.entries(C.preset.theme || {})) root.style.setProperty("--" + k, v);

// ------------------------------------------------------------ escala
// El diseño vive en una zona de 1920x1080 que se escala para caber (scale) y se centra (#ui).
// El escenario (#stage) ocupa TODA la ventana: fondo y ondas llenan el sobrante (ox/oy, en unidades de diseño).
let scale = 1, dpr = 1, ox = 0, oy = 0, dirty = true;   // dirty: hay que redibujar el lienzo (cambio de tamaño)
const env = { P, audio: null, ox: 0, oy: 0, pmx: 0, pmy: 0 };   // lo que ven las capas (engine/layers.js)
function fit() {
  scale = Math.min(innerWidth / 1920, innerHeight / 1080);
  dpr = (window.devicePixelRatio || 1) * RS;
  const W = innerWidth / scale, H = innerHeight / scale;
  ox = (W - 1920) / 2; oy = (H - 1080) / 2; env.ox = ox; env.oy = oy; dirty = true;
  stage.style.width = W + "px"; stage.style.height = H + "px";
  stage.style.setProperty("--ox", ox + "px"); stage.style.setProperty("--oy", oy + "px");
  stage.style.transform = `translate(-50%,-50%) scale(${scale})`;
  cv.width = Math.round(innerWidth * dpr);
  cv.height = Math.round(innerHeight * dpr);
}
addEventListener("resize", fit); fit();

let bgVideo = null;
if (C.background) {
  const b = $("#bg"); b.classList.add("custom"); document.body.classList.add("has-bg");
  if (/\.(mp4|webm)(\?|$)/i.test(C.background)) {            // vídeo: en bucle, sin sonido
    bgVideo = document.createElement("video");
    Object.assign(bgVideo, { src: C.background, muted: true, loop: true, autoplay: true, playsInline: true });
    bgVideo.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover";
    b.appendChild(bgVideo);
  } else b.style.backgroundImage = `url("${C.background}")`;   // imagen o GIF
}

// ------------------------------------------------------------ estado
const es = String(C.locale || "en").toLowerCase().startsWith("es");
let screen = "hud", sel = 0, tab = 0, lsel = 0, busy = false, paused = false;
const entries = C.entries;
const setScreen = s => { screen = s; document.body.dataset.screen = s; updateKeys(); };

// ------------------------------------------------------------ audio
const audio = { bass: 0, mid: 0, hi: 0, mode: "sim", bands: new Array(32).fill(0), nativeAt: -1e9 };
env.audio = audio;
let actx = null, an = null, adata = null;
function ensureCtx() { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); return actx; }
async function startCapture() {
  try {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    s.getVideoTracks().forEach(t => t.stop());
    if (!s.getAudioTracks().length) { toast("Sin audio — marca «Compartir audio de la pestaña»"); return; }
    ensureCtx();
    const src = actx.createMediaStreamSource(new MediaStream(s.getAudioTracks()));
    an = actx.createAnalyser(); an.fftSize = 512; an.smoothingTimeConstant = .6;
    src.connect(an); adata = new Uint8Array(an.frequencyBinCount);
    audio.mode = "real"; toast("Audio real conectado");
  } catch (e) { toast("Captura cancelada"); }
}
function pollAudio(t) {
  if (performance.now() - audio.nativeAt < 1500) return;   // llegan datos reales de Windows (evento "audio")
  let b = 0, m = 0, h = 0;
  if (audio.mode === "real" && an) {
    an.getByteFrequencyData(adata);
    const avg = (a, z) => { let s = 0; for (let i = a; i < z; i++) s += adata[i]; return s / (z - a) / 255; };
    b = avg(1, 6); m = avg(6, 40); h = avg(40, 120);
  } else {
    const ph = (t * 2.1) % 1;                       // ~126 bpm
    b = Math.pow(Math.max(0, 1 - ph * 2.2), 2.2) * .85;
    m = .25 + .2 * Math.sin(t * 1.3) + .15 * Math.sin(t * 3.7);
    h = .2 + .15 * Math.sin(t * 7.1);
  }
  const k = .35;
  audio.bass += (b - audio.bass) * k; audio.mid += (m - audio.mid) * k; audio.hi += (h - audio.hi) * k;
  // espectro simulado (navegador / sin audio nativo)
  const n = audio.bands.length;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    const v = (audio.bass * (1 - f) * 1.4 + audio.mid * Math.max(0, 1 - Math.abs(f - .45) * 2.2) + audio.hi * f * 1.2) * (.65 + .35 * Math.sin(t * 3.1 + i * .9));
    audio.bands[i] += (Math.min(1, Math.max(0, v)) - audio.bands[i]) * .4;
  }
}

// sfx sintéticos
function blip(f1, f2, d = .08, type = "square", vol = .05) {
  if (!C.sfx) return;
  try {
    const c = ensureCtx(), o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f1, c.currentTime); o.frequency.exponentialRampToValueAtTime(f2, c.currentTime + d);
    g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(.0001, c.currentTime + d);
    o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + d + .02);
  } catch (e) {}
}
const sMove = () => blip(520, 780, .06), sOk = () => blip(400, 1100, .14, "triangle", .07), sBack = () => blip(700, 300, .1);

// ------------------------------------------------------------ HUD / reloj
function tickClock() {
  if (typeof paused !== "undefined" && paused) return;
  const d = new Date(), loc = C.locale || "en-US";
  const dd = String(d.getDate()).padStart(2, "0"), mm = String(d.getMonth() + 1).padStart(2, "0");
  const dow = d.toLocaleDateString(loc, { weekday: "short" }).replace(".", "").toUpperCase();
  const hh = d.getHours();
  $("#hudDate").textContent = `${dd}/${mm}`; $("#hudDow").textContent = dow;
  $("#hudTime").textContent = (hh >= 6 && hh < 18 ? ["Daytime", "De día"] : hh >= 18 && hh < 22 ? ["Evening", "Tarde"] : ["Night", "Noche"])[es ? 1 : 0];
  $("#clkTime").textContent = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  $("#clkDate").textContent = `${dow} ${dd}/${mm}`;
}
setInterval(tickClock, 1000); tickClock();


// ------------------------------------------------------------ menú principal
// Slots (coordenadas 1920x1080): centro x, y, rotación, ancho objetivo
const SLOTS = C.slots;
const NSLOT = Math.min(entries.length, SLOTS.length);
const LAYOUT = (C.preset && C.preset.layouts && C.preset.layouts[NSLOT]) || null;   // huecos elegidos por el preset para N entradas
const slotIdx = i => LAYOUT ? LAYOUT[i] : NSLOT >= SLOTS.length ? i : Math.round(i * (SLOTS.length - 1) / Math.max(1, NSLOT - 1));   // posiciones/inclinación: vienen del preset (preset.json → slots)
const slotAt = i => { const v = slotIdx(i); return typeof v === "object" ? v : SLOTS[v]; };
const itemsEl = $("#items"); const itemEls = [];
function buildMenu() {
  itemsEl.innerHTML = ""; itemEls.length = 0;
  entries.slice(0, SLOTS.length).forEach((e, i) => {
    const el = document.createElement("div"); el.className = "item";
    [...e.label].forEach((ch, j) => { const s = document.createElement("span"); s.className = "L"; s.style.setProperty("--i", i * 3 + j); s.textContent = ch; el.appendChild(s); });
    const d = document.createElement("span"); d.className = "d"; d.textContent = e.desc || ""; el.appendChild(d);
    const S = slotAt(i);
    el.style.fontSize = "100px"; el.style.setProperty("--x", S.x + "px"); el.style.setProperty("--y", S.y + "px"); el.style.setProperty("--r", S.r + "deg"); el.style.setProperty("--k", i);
    el.addEventListener("mousemove", () => { if (screen === "menu" && sel !== i) { sel = i; renderMenu(); sMove(); } });
    el.addEventListener("click", () => { if (screen === "menu") { sel = i; openList(); } });
    itemsEl.appendChild(el); itemEls.push(el);
  });
  // autoajuste al ancho del slot
  itemEls.forEach((el, i) => {
    el.style.visibility = "hidden"; el.style.display = "block"; // medir aun con la pantalla oculta
  });
}
function fitMenuText() {
  const wasHidden = getComputedStyle($("#menu")).display === "none";
  if (wasHidden) { $("#menu").style.display = "block"; }
  // Todos los títulos del mismo tamaño: el mayor que quepa en el hueco de cada uno (ancho) y respete la altura libre entre vecinas.
  let fs = (C.preset && C.preset.titleMax) || 160;   // tamaño único de los títulos (tope del preset)
  itemEls.forEach((el, i) => {
    el.style.fontSize = "100px";
    const w = [...el.querySelectorAll(".L")].reduce((a, s) => a + s.offsetWidth, 0);
    const yy = j => slotAt(j).y, gap = Math.min(i > 0 ? yy(i) - yy(i - 1) : 1e9, i < itemEls.length - 1 ? yy(i + 1) - yy(i) : 1e9);
    fs = Math.min(fs, gap * 1.3, 150 * slotAt(i).w / (w || 1));   // apretado como la v1: las letras casi se tocan
  });
  fs = Math.max(58, fs);
  itemEls.forEach((el, i) => {
    el.style.fontSize = fs + "px"; el.style.visibility = "";
    // Que ningún título se salga de la pantalla (cualquier fuente/idioma): se desplaza lo justo hacia dentro. 1.1 = margen por el aumento al seleccionarlo.
    const half = [...el.querySelectorAll(".L")].reduce((a, sp) => a + sp.offsetWidth, 0) / 2 * 1.1 + 28;
    el.style.setProperty("--x", Math.max(half, Math.min(1920 - half, slotAt(i).x)) + "px");
  });
  if (wasHidden) $("#menu").style.display = "";
}
function renderMenu(animate) {
  itemEls.forEach((el, i) => {
    el.classList.toggle("sel", i === sel);
    if (animate) { el.classList.remove("in"); void el.offsetWidth; el.classList.add("in"); }
  });
}

// ------------------------------------------------------------ lista
const rowsEl = $("#rows");
const LST = { x0: 660, dx: 330, pow: 1.6, y0: 272, dy: 76, r0: -2, dr: 3, ...(C.preset.list || {}) };
function buildList(animate) {
  const e = entries[sel], t = e.tabs[tab];
  const [a, ...rest] = (e.title || "WHICH ITEM?").split(" ");
  $("#lTitle").innerHTML = ""; [a, rest.join(" ")].filter(Boolean).forEach(l => { const d = document.createElement("div"); d.textContent = l; $("#lTitle").appendChild(d); });
  const tabs = $("#lTabs"); tabs.innerHTML = "";
  if (e.tabs.length > 1) { const q = document.createElement("i"); q.textContent = "Q"; tabs.appendChild(q); }
  e.tabs.forEach((x, i) => { const s = document.createElement("span"); s.className = "t" + (i === tab ? " on" : ""); s.textContent = x.name; tabs.appendChild(s); });
  if (e.tabs.length > 1) { const q = document.createElement("i"); q.textContent = "E"; tabs.appendChild(q); }
  tabs.style.display = e.tabs.length > 1 ? "flex" : "none";
  rowsEl.innerHTML = "";
  const n = t.items.length;
  t.items.forEach((it, i) => {
    const r = document.createElement("div"); r.className = "row"; r.style.setProperty("--k", i);
    const f = n > 1 ? i / (n - 1) : 0;
    r.style.setProperty("--x", (LST.x0 - LST.dx * Math.pow(f, LST.pow)) + "px");   // geometría de las filas: preset.json → list
    r.style.setProperty("--y", (LST.y0 + i * LST.dy) + "px");
    r.style.setProperty("--r", (LST.r0 + f * LST.dr) + "deg");
    r.innerHTML = `<span class="ic"></span><span class="nm"></span><span class="vl"></span>`;
    r.querySelector(".ic").style.background = it.icon || "#fff";
    r.querySelector(".nm").textContent = it.name; r.querySelector(".vl").textContent = valueOf(it);
    r.addEventListener("mousemove", () => { if (screen === "list" && lsel !== i) { lsel = i; renderList(); sMove(); } });
    r.addEventListener("click", () => { if (screen === "list") { lsel = i; activate(); } });
    rowsEl.appendChild(r);
  });
  renderList(animate);
}
function renderList(animate) {
  const t = entries[sel].tabs[tab];
  [...rowsEl.children].forEach((r, i) => {
    r.classList.toggle("sel", i === lsel);
    if (animate) { r.classList.remove("in"); void r.offsetWidth; r.classList.add("in"); } else r.classList.add("in");
  });
  const it = t.items[lsel];
  $("#detail").innerHTML = `<div class="big"></div><div class="nm"></div><div class="sub"></div>`;
  $("#detail .big").style.background = it.icon || "#fff";
  $("#detail .nm").textContent = it.name; $("#detail .sub").textContent = valueOf(it);
}
function activate() {
  const it = entries[sel].tabs[tab].items[lsel];
  sOk();
  // Sin avisos al lanzar (ni "▶ App (cmd)" ni errores). Los fallos van a la consola. En el navegador no hay nada que lanzar.
  if (!OVERLAY || !it.cmd) return;
  T.core.invoke("launch", { cmd: it.cmd }).then(lowerHost).catch(err => console.error("launch:", err));
}

// ------------------------------------------------------------ integración con la app (Tauri)
// En la app de escritorio el menú es un overlay que vive en la bandeja: aparece/desaparece desde Rust.
const T = window.__TAURI__;
const OVERLAY = !!(T && T.core && T.event);
if (OVERLAY) {                                        // botón ⚙ → ventana de preferencias
  const pb = $("#prefsBtn"); pb.hidden = false;
  pb.addEventListener("click", e => { e.stopPropagation(); T.core.invoke("open_prefs").catch(err => console.error(err)); });
}
const lowerHost = () => T.core.invoke("lower_menu").catch(() => {});   // menú al fondo (sigue visible)

// ------------------------------------------------------------ transiciones (wipe)
const wipeEl = $("#wipe");
const BANDS = () => { const c = (C.preset.wipe && C.preset.wipe.colors) || ["yellow", "turquoise", "pink", "blue", "yellow"]; return Array.from({ length: 5 }, (_, i) => P[c[i % c.length]] || c[i % c.length]); };
function wipe(mid) {
  if (busy) return; busy = true;
  wipeEl.innerHTML = "";
  // Vigilante: si una animación no llega a terminar (ventana oculta, pausada o minimizada) `busy` quedaría en true
  // para siempre y el menú ignoraría el teclado. A los 2 s se fuerza el final (y el cambio de pantalla si faltaba).
  let midDone = false, ended = false, guard = 0;
  const runMid = () => { if (!midDone) { midDone = true; mid(); } };
  const end = () => { if (ended) return; ended = true; clearTimeout(guard); runMid(); wipeEl.getAnimations?.({ subtree: true }).forEach(a => a.cancel()); wipeEl.innerHTML = ""; busy = false; };
  guard = setTimeout(end, 2000);
  const WIPE = C.preset.wipe || {};
  if (WIPE.type === "fade") {                      // transición suave de un color (presets tranquilos)
    const d = document.createElement("div"); d.style.cssText = "position:absolute;inset:0;background:" + (P[WIPE.color] || WIPE.color || "#000");
    wipeEl.appendChild(d);
    d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: "forwards" }).onfinish = () => {
      runMid(); d.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, fill: "forwards" }).onfinish = end;
    };
    return;
  }
  const line = document.createElement("div"); line.className = "line"; wipeEl.appendChild(line);
  const cols = BANDS(), bands = cols.map((c, i) => {
    const b = document.createElement("div"); b.className = "band"; b.style.background = c; b.style.top = (i * 20) + "%"; b.style.height = "20.5%";
    b.style.transformOrigin = i < 2 ? "bottom" : i > 2 ? "top" : "center"; wipeEl.appendChild(b); return b;
  });
  const ease = "cubic-bezier(.6,0,.2,1)";
  const anim = (el, from, to, opts, cb) => { const a = el.animate([{ transform: from }, { transform: to }], { easing: ease, fill: "forwards", ...opts }); a.onfinish = cb; };
  // 1) la línea amarilla cruza la pantalla
  anim(line, "scaleX(0)", "scaleX(1)", { duration: 170, easing: "ease-out" }, () => {
    // 2) se abre en abanico hasta cubrir todo
    let done = 0;
    bands.forEach((b, i) => anim(b, "scaleY(0)", "scaleY(1)", { duration: 230, delay: Math.abs(i - 2) * 40 }, () => {
      if (++done < bands.length) return;
      runMid();                              // cambio de pantalla con todo cubierto
      line.remove();
      // 3) las bandas se retiran hacia la derecha
      let out = 0;
      bands.forEach((bb, j) => {
        bb.style.transformOrigin = "right";
        anim(bb, "scaleX(1)", "scaleX(0)", { duration: 300, delay: j * 45 }, () => {
          if (++out === bands.length) end();
        });
      });
    }));
  });
}

// ------------------------------------------------------------ navegación
function openMenu() { sMove(); sOk(); wipe(() => { setScreen("menu"); renderMenu(true); }); }
function openList() { sOk(); tab = 0; lsel = 0; wipe(() => { setScreen("list"); buildList(true); }); }
function back() {
  sBack();
  if (screen === "list") wipe(() => { setScreen("menu"); renderMenu(true); });
  else if (screen === "menu") { if (OVERLAY) lowerHost(); else wipe(() => { setScreen("hud"); }); }
}
function move(dir) {
  if (busy) return;
  if (screen === "menu") { sel = (sel + dir + itemEls.length) % itemEls.length; renderMenu(); sMove(); }
  else if (screen === "list") { const n = entries[sel].tabs[tab].items.length; lsel = (lsel + dir + n) % n; renderList(); sMove(); }
}
function switchTab(dir) {
  if (screen !== "list" || busy) return; const n = entries[sel].tabs.length; if (n < 2) return;
  tab = (tab + dir + n) % n; lsel = 0; buildList(true); sMove();
}
addEventListener("keydown", e => {
  if (e.repeat && (e.key === "Enter" || e.key === " ")) return;
  const k = e.key;
  if (C.dev && (k === "m" || k === "M")) { startCapture(); return; }
  if (C.dev && (k === "n" || k === "N")) { audio.mode = "sim"; toast("Audio simulado"); return; }
  if (busy) return;
  if (screen === "hud") { if (k === " " || k === "Enter" || k === "Meta" || k === "Tab") { e.preventDefault(); openMenu(); } return; }
  if (k === "ArrowDown" || k === "s" || k === "S") { e.preventDefault(); move(1); }
  else if (k === "ArrowUp" || k === "w" || k === "W") { e.preventDefault(); move(-1); }
  else if (k === "q" || k === "Q" || k === "ArrowLeft") switchTab(-1);
  else if (k === "e" || k === "E" || k === "ArrowRight") switchTab(1);
  else if (k === "Enter" || k === " ") { e.preventDefault(); screen === "menu" ? openList() : activate(); }
  else if (k === "Escape" || k === "Backspace") back();
});
addEventListener("wheel", e => { if (screen !== "hud") move(e.deltaY > 0 ? 1 : -1); }, { passive: true });
$("#hud").addEventListener("click", () => { if (!busy) openMenu(); });

function updateKeys() {
  const k = $("#keys");
  k.innerHTML = screen === "hud" ? "" :
    screen === "menu" ? (es ? "<span><b>↑↓</b>Elegir</span><span><b>Intro</b>Abrir</span><span><b>Esc</b>Cerrar</span>" : "<span><b>↑↓</b>Select</span><span><b>Enter</b>Open</span><span><b>Esc</b>Close</span>") :
    (es ? "<span><b>↑↓</b>Elegir</span><span><b>Q/E</b>Pestaña</span><span><b>Intro</b>Usar</span><span><b>Esc</b>Atrás</span>" : "<span><b>↑↓</b>Select</span><span><b>Q/E</b>Tab</span><span><b>Enter</b>Use</span><span><b>Esc</b>Back</span>");
}

let toastT; function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 1800); }

// ------------------------------------------------------------ datos en vivo (sistema, canción, clima, diagnóstico)
const W_ = C.widgets || {};
const EQ = W_.equalizer !== false;

// Panel de diagnóstico (tecla D). Muestra lo que no se puede ver desde fuera: fps, pausa, audio real/simulado, errores nativos.
const diag = {}; let diagEl = null;
function diagSet(k, v) { diag[k] = v; if (diagEl) diagEl.textContent = Object.values(diag).join("\n"); }
let drawn = 0, fpsMark = 0, fpsDrawn = 0, rafId = 0;
window.__p6frames = () => drawn;   // gancho de solo lectura para pruebas (mide fps reales)

// ¿Dibuja la GPU o el procesador? Se lee el renderizador de WebGL (p. ej. "ANGLE (NVIDIA ... Direct3D11)").
function gpuInfo() {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return { name: "sin WebGL", soft: true };
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const lose = gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext();
    return { name, soft: /swiftshader|llvmpipe|software|basic render|microsoft basic|warp/i.test(name) };
  } catch (e) { return { name: "desconocido", soft: false }; }
}

// Pausa inteligente: Rust avisa ("pause-changed"); aquí se detiene el bucle de dibujo por completo.
let pauseAt = 0, drawnAtPause = 0;
function setPaused(p, reason) {
  if (p === paused) return;
  paused = p; document.body.classList.toggle("paused", p);
  if (bgVideo) { if (p) bgVideo.pause(); else bgVideo.play().catch(() => {}); }   // la pausa inteligente también detiene el vídeo
  if (p) { pauseAt = performance.now(); drawnAtPause = drawn; diagSet("pause", "pausa: SÍ — " + reason); }
  else {
    diagSet("pause", `pausa: no (última ${Math.round((performance.now() - pauseAt) / 1000)} s; frames dibujados durante ella: ${drawn - drawnAtPause})`);
    cancelAnimationFrame(rafId); rafId = requestAnimationFrame(frame);
  }
}

// Uso del sistema → filas con `live: "cpu" | "ram" | "disk" | "net"`
const live = {};
const gb = b => (b / 2 ** 30).toFixed(1) + " GB", mbs = b => (b / 2 ** 20).toFixed(1) + " MB/s";
function fmtLive(k) {
  if (live.cpu === undefined) return "…";
  if (k === "cpu") return Math.round(live.cpu) + "%";
  if (k === "ram") return gb(live.ramUsed) + " / " + gb(live.ramTotal);
  if (k === "disk") return gb(live.diskUsed) + " / " + gb(live.diskTotal);
  if (k === "net") return "↓ " + mbs(live.netDown) + "  ↑ " + mbs(live.netUp);
  return "";
}
const valueOf = it => it.live ? fmtLive(it.live) : (it.value || "");
function refreshLive() {
  if (screen !== "list") return;
  const items = entries[sel].tabs[tab].items;
  [...rowsEl.children].forEach((r, i) => { r.querySelector(".vl").textContent = valueOf(items[i]); });
  const sub = $("#detail .sub"); if (sub) sub.textContent = valueOf(items[lsel]);
}

// Canción en reproducción
function setNowPlaying(d) {
  const el = $("#np");
  if (W_.nowplaying !== false && d && d.title) { el.textContent = "♪ " + (d.artist ? d.artist + " — " : "") + d.title; el.style.opacity = d.playing ? 1 : .55; }
  else el.textContent = "";
}

// Clima (Open-Meteo, sin clave). Ciudad en user.json → widgets.weather.city
const WX = { 0: ["Despejado", "Clear"], 1: ["Mayormente despejado", "Mostly clear"], 2: ["Parcialmente nublado", "Partly cloudy"], 3: ["Nublado", "Overcast"],
  45: ["Niebla", "Fog"], 48: ["Niebla", "Fog"], 51: ["Llovizna", "Drizzle"], 53: ["Llovizna", "Drizzle"], 55: ["Llovizna", "Drizzle"],
  61: ["Lluvia", "Rain"], 63: ["Lluvia", "Rain"], 65: ["Lluvia fuerte", "Heavy rain"], 71: ["Nieve", "Snow"], 73: ["Nieve", "Snow"], 75: ["Nieve fuerte", "Heavy snow"],
  80: ["Chubascos", "Showers"], 81: ["Chubascos", "Showers"], 82: ["Chubascos fuertes", "Heavy showers"], 95: ["Tormenta", "Thunderstorm"], 96: ["Tormenta", "Thunderstorm"], 99: ["Tormenta", "Thunderstorm"] };
let wxCoords = null, wxAt = 0;
async function updateWeather() {
  const cfg = W_.weather || {};
  if (!cfg.city && cfg.lat == null) { $("#wx").textContent = ""; return; }
  try {
    if (!wxCoords) {
      if (cfg.lat != null) wxCoords = { lat: cfg.lat, lon: cfg.lon, name: cfg.city || "" };
      else {
        const g = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cfg.city)}&count=1&language=${es ? "es" : "en"}`)).json();
        if (!g.results || !g.results.length) { diagSet("wx", `clima: ciudad no encontrada «${cfg.city}»`); return; }
        wxCoords = { lat: g.results[0].latitude, lon: g.results[0].longitude, name: g.results[0].name };
      }
    }
    const w = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${wxCoords.lat}&longitude=${wxCoords.lon}&current=temperature_2m,weather_code&timezone=auto`)).json();
    const d = WX[w.current.weather_code] || ["", ""];
    $("#wx").textContent = `${Math.round(w.current.temperature_2m)}°C · ${d[es ? 0 : 1]} · ${wxCoords.name}`;
    wxAt = Date.now(); diagSet("wx", "clima: ok " + new Date().toLocaleTimeString("en-GB"));
  } catch (e) { diagSet("wx", "clima: sin red"); }
}
setInterval(() => { if (!paused && Date.now() - wxAt > 30 * 60e3) updateWeather(); }, 60e3);
updateWeather();

// ------------------------------------------------------------ fondo animado (canvas)
let mx = 0, my = 0, pmx = 0, pmy = 0;
addEventListener("mousemove", e => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; });

// Escena del preset: capas por pantalla (preset.json → scene). Ver engine/layers.js
const SC = C.preset.scene || {};
const BEAT = C.preset.beat !== false;             // preset.json → beat:false = el texto no "late" con la música (más sereno y barato)
const BOB = C.preset.bob !== false;               // preset.json → bob:false = letras quietas (más serenas y mucho más baratas)
if (!BOB) document.body.classList.add("no-bob");
const SCENE_FPS = Math.max(6, Math.min(FPS, +C.preset.sceneFps || FPS));   // preset.json → sceneFps (p. ej. 15 para ambientes tranquilos)
let lastScene = -1e9;
const noEq = l => l.type !== "eq" || EQ;   // widgets.equalizer=false quita la capa del ecualizador (no cuesta nada)
const scenes = { menu: P6Layers.compose((SC.menu || []).filter(noEq), env), list: P6Layers.compose((SC.list || []).filter(noEq), env) };

let last = 0;
let lastDraw = -1e9, lastBeat = "", costAcc = 0, lastPh = -1e9;
function frame(ms) {
  if (paused) return;                       // pausa inteligente: el bucle se detiene del todo
  if (ms - lastDraw < 1000 / FPS - 2) { rafId = requestAnimationFrame(frame); return; }   // tope de fps
  lastDraw = ms;
  drawn++;
  const f0 = performance.now();
  if (ms - fpsMark >= 1000) {
    const n = drawn - fpsDrawn;
    diagSet("fps", `fps: ${Math.round(n * 1000 / (ms - fpsMark))} · JS por cuadro: ${(costAcc / Math.max(1, n)).toFixed(1)} ms`);
    costAcc = 0;
    diagSet("audio", "audio: " + (performance.now() - audio.nativeAt < 1500 ? "real (Windows)" : "simulado"));
    fpsMark = ms; fpsDrawn = drawn;
  }
  const t = ms / 1000;
  pmx += (mx - pmx) * .06; pmy += (my - pmy) * .06; env.pmx = pmx; env.pmy = pmy;
  pollAudio(t);
  if (BOB && ms - lastPh > 80) { lastPh = ms; stage.style.setProperty("--ph", (t * 2 * Math.PI / 2.6).toFixed(2)); }   // fase del "respirar" de las letras (~12 Hz)
  const bv = audio.bass.toFixed(2);          // solo se toca la variable CSS si cambia (evita recalcular estilos)
  if (BEAT && bv !== lastBeat) { lastBeat = bv; stage.style.setProperty("--beat", bv); }
  const sc = scenes[screen];
  if (sc && !OFF.has("canvas")) {
    // Solo se vuelve a dibujar si hay capas con movimiento, o cambió el tamaño / la pantalla (escenas estáticas: coste cero)
    if (dirty || screen !== lastScreen || (sc.dynamic && ms - lastScene >= 1000 / SCENE_FPS - 2)) {   // fondos lentos: se redibujan a menos fps que el texto
      lastScene = ms;
      const tf = [scale * dpr, 0, 0, scale * dpr, ox * scale * dpr, oy * scale * dpr];
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.setTransform(...tf);
      env.eq = EQ && !OFF.has("eq");
      sc.draw(ctx, t, env, tf);
      dirty = false;
    }
  } else if (last !== 0 && lastScreen !== screen) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); }
  lastScreen = screen; last = ms;
  costAcc += performance.now() - f0;
  rafId = requestAnimationFrame(frame);
}
let lastScreen = "hud";

// ------------------------------------------------------------ arranque
buildMenu();
syncOff();
if (OVERLAY) {
  // El overlay siempre se muestra en el menú principal (no hay pantalla de "reposo").
  const reset = () => { busy = false; wipeEl.innerHTML = ""; setScreen("menu"); renderMenu(true); };
  T.event.listen("config-changed", () => location.reload());   // preferencias guardadas
  T.event.listen("overlay-shown", reset);
  T.event.listen("overlay-hidden", () => { busy = false; wipeEl.innerHTML = ""; setScreen("menu"); });
  addEventListener("contextmenu", e => { e.preventDefault(); if (!busy) back(); });   // clic derecho = volver
  // Datos nativos (Rust): pausa, sistema, audio real, canción
  T.event.listen("pause-changed", e => setPaused(e.payload.paused, e.payload.reason));
  T.event.listen("sysinfo", e => { Object.assign(live, e.payload); refreshLive(); });
  T.event.listen("audio", e => { const d = e.payload; audio.bands = d.bands; audio.bass = d.bass; audio.mid = d.mid; audio.hi = d.hi; audio.nativeAt = performance.now(); });
  T.event.listen("nowplaying", e => setNowPlaying(e.payload));
  const logs = [];
  T.event.listen("native-log", e => { logs.push(e.payload); if (logs.length > 3) logs.shift(); diagSet("log", logs.join("\n")); });
  // Panel de desarrollo: solo existe si se activa en Preferencias → Avanzado (C.dev).
  if (C.dev) diagEl = document.createElement("pre");
  if (diagEl) diagEl.style.cssText = "position:fixed;left:8px;top:8px;z-index:999;margin:0;padding:8px 12px;background:rgba(0,0,0,.78);color:#8f8;font:13px/1.4 monospace;white-space:pre-wrap;max-width:55vw;pointer-events:none";
  if (diagEl) document.body.appendChild(diagEl);
  diagSet("fps", "fps: …");
  const gpu = gpuInfo();
  diagSet("gpu", "gpu: " + gpu.name + (gpu.soft ? "   ⚠ POR SOFTWARE (sin aceleración de GPU)" : "   ✓ aceleración por hardware"));
  diagSet("off", "efectos apagados: ninguno (teclas 1 lienzo · 2 letras · 3 desenfoque · 4 sombras · 5 ecualizador)");
  addEventListener("keydown", e => {
    if (!C.dev) return;
    const k = OFF_KEYS[e.key]; if (!k) return;
    OFF.has(k) ? OFF.delete(k) : OFF.add(k); syncOff();
    diagSet("off", "efectos apagados: " + ([...OFF].join(", ") || "ninguno") + " (teclas 1-5)");
  });
  setScreen("menu"); renderMenu(true);
} else setScreen("hud");
(document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => { fitMenuText(); });
requestAnimationFrame(frame);

// Parámetros útiles para pruebas: ?screen=menu  ?screen=list&entry=1
const q = new URLSearchParams(location.search);
if (q.get("still")) document.body.classList.add("still");
if (q.get("screen")) {
  const go = () => {
    sel = +(q.get("entry") || 0); fitMenuText();
    if (q.get("screen") === "menu") { setScreen("menu"); renderMenu(true); }
    if (q.get("screen") === "list") { tab = 0; lsel = +(q.get("row") || 1); setScreen("list"); buildList(true); }
  };
  go();
  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(fitMenuText);
}
})();
