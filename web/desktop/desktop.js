// Modo Escritorio: fondo animado + widgets, un diseño por monitor. El diseño se guarda en desktop.json (Rust).
(async () => {
  "use strict";
  const D = window.P6D, T = D.T, el = D.el;
  const S = D.S = { key: new URLSearchParams(location.search).get("mon") || "navegador", layout: { bg: { type: "none" }, widgets: [] }, inst: new Map(), bg: null, bgBox: null, raised: false };

  document.body.append(el("div", { id: "d-bg" }), el("div", { id: "d-layer" }), el("div", { id: "d-ui" }));
  const bgEl = document.getElementById("d-bg"), layer = document.getElementById("d-layer");

  // ---- escala: la capa mide 1080 de alto y se estira con la ventana (el ancho sobrante queda a la derecha)
  const fit = () => { const s = innerHeight / 1080; S.scale = s; layer.style.width = innerWidth / s + "px"; layer.style.transform = `scale(${s})`; };
  addEventListener("resize", fit); fit();

  // ---- monitor y diseño
  if (T) { try { S.key = (await D.inv("monitor_info")).key; } catch (e) { console.warn(e); } }
  const fromDesk = (window.P6_DESK && window.P6_DESK.monitors || {})[S.key];
  let layout = fromDesk;
  if (!layout && !T) { try { layout = JSON.parse(localStorage.getItem("p6d:" + S.key) || "null"); } catch {} }
  if (!layout) layout = await (await fetch("desktop/default.json", { cache: "no-cache" })).json();
  S.layout = { bg: layout.bg || { type: "none" }, widgets: Array.isArray(layout.widgets) ? layout.widgets : [] };

  // ---- guardado (con pausa para no escribir en cada píxel que se arrastra)
  let st = 0;
  D.save = () => {
    clearTimeout(st);
    st = setTimeout(() => {
      const json = JSON.stringify(S.layout);
      if (T) D.inv("save_monitor_layout", { key: S.key, json }).catch(e => D.toast("No se pudo guardar: " + e));
      else localStorage.setItem("p6d:" + S.key, json);
    }, 350);
  };

  // ---- fondo
  D.setBg = (cfg, save = true) => {
    if (S.bg) S.bg.destroy();
    S.layout.bg = cfg; bgEl.replaceChildren();
    S.bg = D.bg.mount(bgEl, cfg);
    if (D.paused) S.bg.setPaused(true);
    if (save) D.save();
  };
  D.updateBg = () => { if (S.bg) S.bg.update(S.layout.bg); D.save(); };

  // ---- widgets
  const api = {
    on: D.on, last: D.last, paused: () => D.paused,
    launch: cmd => D.inv("launch", { cmd }).then(() => { if (S.raised && !D.editing) D.inv("lower_menu"); }).catch(e => D.toast(String(e))),
    media: kind => D.inv("media_key", { kind }).catch(e => D.toast(String(e))),
  };
  const propsOf = w => ({ ...D.commonDefaults, ...(D.widgets[w.type] || {}).defaults, ...w.props });
  D.box = id => { const i = S.inst.get(id); return i && i.box; };
  D.placeBox = w => { const b = D.box(w.id); if (b) Object.assign(b.style, { left: w.x + "px", top: w.y + "px", width: w.w + "px", height: w.h + "px" }); };
  D.buildWidget = w => {
    const def = D.widgets[w.type]; if (!def) return;
    D.destroyWidget(w.id, false);
    let box = (S.inst.get(w.id) || {}).box;
    if (!box) {
      box = el("div", { className: "w w-" + w.type }); box.dataset.id = w.id;
      for (const c of ["nw", "ne", "sw", "se"]) { const h = el("div", { className: "hd " + c }); h.dataset.h = c; box.append(h); }
      layer.append(box);
    }
    const body = el("div", { className: "wb" }); box.append(body);
    const p = propsOf(w);
    D.applySkin(box, p);
    let inst = {};
    try { inst = def.mount(body, p, api) || {}; } catch (e) { console.error(e); body.textContent = "Error: " + e.message; }
    S.inst.set(w.id, { box, body, inst });
    D.placeBox(w);
    if (D.paused && inst.pause) inst.pause(true);
  };
  D.destroyWidget = (id, removeBox = true) => {
    const i = S.inst.get(id); if (!i) return;
    try { if (i.inst.destroy) i.inst.destroy(); } catch {}
    i.body.remove();
    if (removeBox) { i.box.remove(); S.inst.delete(id); }
  };
  D.restyle = w => { const b = D.box(w.id); if (b) D.applySkin(b, propsOf(w)); };
  D.newId = () => "w" + Math.random().toString(36).slice(2, 8);
  D.addWidget = (type, over = {}) => {
    const def = D.widgets[type];
    const w = { id: D.newId(), type, x: Math.round(((innerWidth / S.scale) - def.w) / 2 / 10) * 10, y: Math.round((1080 - def.h) / 2 / 10) * 10, w: def.w, h: def.h, props: {}, ...over };
    S.layout.widgets.push(w); D.buildWidget(w); D.save(); return w;
  };
  D.removeWidget = id => { D.destroyWidget(id); S.layout.widgets = S.layout.widgets.filter(w => w.id !== id); D.save(); };
  D.propsOf = propsOf;

  // ---- pausa (juego a pantalla completa, ventana encima…)
  const setPaused = p => {
    if (p === D.paused) return;
    D.paused = p; document.body.classList.toggle("paused", p);
    if (S.bg) S.bg.setPaused(p);
    for (const { inst } of S.inst.values()) if (inst.pause) inst.pause(p);
  };

  // ---- arranque
  D.setBg(S.layout.bg, false);
  for (const w of S.layout.widgets) D.buildWidget(w);

  if (T) {
    const L = (n, f) => T.event.listen(n, f);
    for (const n of ["sysinfo", "audio", "nowplaying"]) L(n, e => D.emit(n, e.payload));
    L("pause-changed", e => setPaused(!!(e.payload.paused || (e.payload.covered || []).includes(S.key))));
    L("config-changed", () => location.reload());
    L("overlay-shown", () => { S.raised = true; });
    L("overlay-hidden", () => { S.raised = false; if (D.editing) D.edit.exit(false); });
    L("edit-mode", e => { if (e.payload) D.edit.enter(); else if (D.editing) D.edit.exit(false); });
  }
  addEventListener("keydown", e => { if (e.key === "Escape" && !D.editing && S.raised) D.inv("lower_menu").catch(() => {}); });
  if (new URLSearchParams(location.search).has("edit") || (T && await D.inv("get_editing").catch(() => false))) D.edit.enter();
})().catch(e => { document.body.style.cssText = "background:#200;color:#fcc;font:16px monospace;padding:24px;white-space:pre-wrap"; document.body.textContent = "P6 Menu (escritorio): " + e.message; });
