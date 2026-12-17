// Modo edición del escritorio: arrastrar/redimensionar widgets, panel de propiedades y selector de fondos.
(() => {
  "use strict";
  const D = window.P6D, T = D.T, el = D.el;
  let bar = null, panel = null, menu = null, sel = null, snap = true, tab = "shaders";
  let weList = null, weBusy = false;

  const S = () => D.S;
  const findW = id => S().layout.widgets.find(w => w.id === id);
  const ui = () => document.getElementById("d-ui");

  // ------------------------------------------------------------------ campos de formulario (widgets y propiedades de fondos)
  const hex2 = n => Math.round(Math.max(0, Math.min(1, n)) * 255).toString(16).padStart(2, "0");
  const weToHex = v => { const a = String(v || "1 1 1").split(/\s+/).map(Number); return "#" + hex2(a[0]) + hex2(a[1]) + hex2(a[2]); };
  const hexToWe = h => [1, 3, 5].map(i => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4)).join(" ");

  /** Dibuja los campos de `schema` dentro de `host`. `get(k)`/`set(k, v, live)`. */
  function fields(host, schema, get, set) {
    for (const f of schema) {
      const row = (ctrl, wide) => host.append(wide ? ctrl : el("div", { className: "f" }, [el("label", { textContent: f.l }), ctrl]));
      const v = get(f.k);
      switch (f.t) {
        case "bool": { const c = el("input", { type: "checkbox", checked: !!v }); c.onchange = () => set(f.k, c.checked); row(c); break; }
        case "number": {
          const r = el("input", { type: "range", min: f.min, max: f.max, step: f.step || 1, value: v ?? f.min });
          const out = el("span", { textContent: String(r.value), style: "margin-left:6px;color:#8fb0e8" });
          r.oninput = () => { out.textContent = r.value; set(f.k, +r.value); };
          row(el("div", { style: "display:flex;align-items:center" }, [r, out])); break;
        }
        case "text": { const c = el("input", { type: "text", value: v ?? "" }); c.oninput = () => set(f.k, c.value); row(c); break; }
        case "color": { const c = el("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(v) ? v : "#ffffff" }); c.oninput = () => set(f.k, c.value); row(c); break; }
        case "wecolor": { const c = el("input", { type: "color", value: weToHex(v) }); c.oninput = () => set(f.k, hexToWe(c.value)); row(c); break; }
        case "select": {
          const c = el("select"); for (const [val, name] of f.o) c.append(el("option", { value: val, textContent: name, selected: String(val) === String(v ?? "") }));
          c.onchange = () => set(f.k, c.value); row(c); break;
        }
        case "place": {
          const c = el("select"); c.append(el("option", { value: "", textContent: "Elegir…" }));
          for (const [n, la, lo] of D.cities) c.append(el("option", { value: n, textContent: n, selected: n === v }));
          c.onchange = () => { const x = D.cities.find(q => q[0] === c.value); if (x) set("@place", { city: x[0], lat: x[1], lon: x[2] }); };
          row(c); break;
        }
        case "list": {
          const box = el("div"), items = v || [];
          const redraw = () => {
            box.replaceChildren();
            items.forEach((it, i) => {
              const nm = el("input", { type: "text", value: it.name || "", placeholder: "Nombre" }), cmd = el("input", { type: "text", value: it.cmd || "", placeholder: "Programa o enlace" });
              const col = el("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(it.color) ? it.color : "#335577" });
              const del = el("button", { textContent: "✕", title: "Quitar" });
              nm.oninput = () => { it.name = nm.value; it.icon = (nm.value[0] || "?").toUpperCase(); set(f.k, items); };
              cmd.oninput = () => { it.cmd = cmd.value; set(f.k, items); };
              col.oninput = () => { it.color = col.value; set(f.k, items); };
              del.onclick = () => { items.splice(i, 1); set(f.k, items); redraw(); };
              box.append(el("div", { className: "li" }, [nm, cmd, col, del]));
            });
            const add = el("button", { textContent: "＋ Añadir aplicación" });
            add.onclick = () => { items.push({ name: "Nueva", cmd: "", color: "#335577", icon: "N" }); set(f.k, items); redraw(); };
            box.append(add);
            box.append(el("div", { className: "hint", textContent: "Programa: firefox, notepad… · Enlace: steam://…, discord://, https://…" }));
          };
          redraw(); host.append(el("div", { className: "f", style: "grid-template-columns:1fr" }, [el("label", { textContent: f.l }), box])); break;
        }
      }
    }
  }

  // ------------------------------------------------------------------ selección, arrastre y redimensión
  function select(id) {
    sel = id;
    for (const [i, x] of S().inst) x.box.classList.toggle("sel", i === id);
    if (id) { if (D.S.layout.widgets.find(w => w.id === id)) { const w = findW(id); const b = D.box(id); if (b && b.parentNode) b.parentNode.append(b); void w; } }
    drawPanel();
  }

  function pointerDown(e) {
    if (!D.editing || e.button !== 0) return;
    const box = e.target.closest(".w");
    if (!box) { if (!e.target.closest("#d-ui")) select(null); return; }
    const w = findW(box.dataset.id); if (!w) return;
    if (sel !== w.id) select(w.id);
    const handle = e.target.dataset && e.target.dataset.h;
    const sx = e.clientX, sy = e.clientY, o = { x: w.x, y: w.y, w: w.w, h: w.h }, k = 1 / S().scale;
    const g = v => snap ? Math.round(v / 10) * 10 : Math.round(v);
    try { box.setPointerCapture(e.pointerId); } catch {}
    const move = ev => {
      const dx = (ev.clientX - sx) * k, dy = (ev.clientY - sy) * k;
      if (!handle) { w.x = g(o.x + dx); w.y = g(o.y + dy); }
      else {
        let { x, y, w: ww, h } = o;
        if (handle.includes("e")) ww = o.w + dx; if (handle.includes("s")) h = o.h + dy;
        if (handle.includes("w")) { x = o.x + dx; ww = o.w - dx; } if (handle.includes("n")) { y = o.y + dy; h = o.h - dy; }
        ww = Math.max(80, g(ww)); h = Math.max(60, g(h));
        if (handle.includes("w")) x = o.x + o.w - ww; if (handle.includes("n")) y = o.y + o.h - h;
        Object.assign(w, { x: g(x), y: g(y), w: ww, h });
      }
      D.placeBox(w);
    };
    const up = () => { box.removeEventListener("pointermove", move); box.removeEventListener("pointerup", up); D.save(); };
    box.addEventListener("pointermove", move); box.addEventListener("pointerup", up);
    e.preventDefault();
  }

  function onKey(e) {
    if (!D.editing) return;
    const inField = /^(INPUT|SELECT|TEXTAREA)$/.test((e.target || {}).tagName || "");
    if (e.key === "Escape") { if (sel && !inField) select(null); else if (menu) closeMenu(); else exit(true); return; }
    if (inField) return;
    const w = sel && findW(sel); if (!w) return;
    const st = e.shiftKey ? 10 : 1;
    if (e.key === "Delete") { D.removeWidget(w.id); select(null); }
    else if (e.key.startsWith("Arrow")) { w.x += st * (e.key === "ArrowRight") - st * (e.key === "ArrowLeft"); w.y += st * (e.key === "ArrowDown") - st * (e.key === "ArrowUp"); D.placeBox(w); D.save(); e.preventDefault(); }
    else if (e.key.toLowerCase() === "d" && e.ctrlKey) { e.preventDefault(); duplicate(w); }
  }
  function duplicate(w) { const n = D.addWidget(w.type, { x: w.x + 30, y: w.y + 30, w: w.w, h: w.h, props: JSON.parse(JSON.stringify(w.props || {})) }); select(n.id); }

  // ------------------------------------------------------------------ barra superior
  function closeMenu() { if (menu) { menu.remove(); menu = null; } }
  function buildBar() {
    const add = el("button", { textContent: "＋ Widget" });
    add.onclick = () => {
      if (menu) return closeMenu();
      menu = el("div", { className: "menu" });
      for (const [type, def] of Object.entries(D.widgets)) menu.append(el("button", { textContent: `${def.icon || ""} ${def.name}`, onclick: () => { const n = D.addWidget(type); closeMenu(); select(n.id); } }));
      ui().append(menu);
    };
    const bg = el("button", { textContent: "🖼 Fondo" });
    bg.onclick = () => { select(null); const t = bgOf().type; tab = t === "shader" || t === "none" ? "shaders" : t === "web" ? "we" : "file"; drawPanel(true); };
    const grid = el("label", {}, [Object.assign(el("input", { type: "checkbox", checked: snap }), { onchange: e => { snap = e.target.checked; } }), "Cuadrícula"]);
    const done = el("button", { className: "primary", textContent: "✔ Listo (Esc)", onclick: () => exit(true) });
    const info = el("span", { style: "color:#8fb0e8", textContent: `Monitor: ${S().key}` });
    bar = el("div", { className: "bar" }, [add, bg, grid, info, done]);
    ui().append(bar);
  }

  // ------------------------------------------------------------------ panel lateral
  let bgPanel = false, dockLeft = false;
  function mount(p) {                                   // panel acoplado a la derecha o a la izquierda (⇄) para no tapar widgets
      p.classList.toggle("left", dockLeft);
      p.prepend(el("button", { textContent: dockLeft ? "⇨" : "⇦", title: "Mover el panel al otro lado", style: "position:absolute;top:10px;right:10px", onclick: () => { dockLeft = !dockLeft; drawPanel(); } }));
      p.style.position = "fixed"; ui().append(p);
  }
  function drawPanel(forceBg) {
    if (forceBg) bgPanel = true; else if (sel) bgPanel = false;
    if (panel) { panel.remove(); panel = null; }
    if (!D.editing) return;
    if (sel) return drawWidgetPanel();
    if (bgPanel) return drawBgPanel();
    panel = el("div", { className: "pn" }, [el("h3", { textContent: "Edición del escritorio" }),
      el("div", { className: "hint", textContent: "Haz clic en un widget para moverlo, cambiar su tamaño (esquinas) o editar sus opciones. Usa «＋ Widget» para añadir y «🖼 Fondo» para cambiar el fondo animado. Suprimir borra el widget seleccionado; Ctrl+D lo duplica." })]);
    mount(panel);
  }

  function drawWidgetPanel() {
    const w = findW(sel), def = w && D.widgets[w.type]; if (!def) return;
    w.props = w.props || {};
    panel = el("div", { className: "pn" }, [el("h3", { textContent: `${def.icon || ""} ${def.name}` })]);
    const get = k => (k in w.props ? w.props[k] : D.propsOf(w)[k]);
    const common = D.commonSchema.map(f => f.k);
    const set = (k, v) => {
      if (k === "@place") Object.assign(w.props, v); else w.props[k] = v;
      if (common.includes(k)) D.restyle(w); else { clearTimeout(set.t); set.t = setTimeout(() => { D.buildWidget(w); select(w.id); }, 250); }
      D.save();
    };
    // `select()` vuelve a dibujar el panel: se conserva el scroll para que no salte mientras se ajusta un control.
    panel.append(el("h4", { textContent: "Contenido" })); fields(panel, def.schema, get, set);
    panel.append(el("h4", { textContent: "Apariencia" })); fields(panel, D.commonSchema, get, set);
    panel.append(el("h4", { textContent: "Acciones" }), el("div", { className: "f", style: "grid-template-columns:1fr 1fr" }, [
      el("button", { textContent: "Duplicar", onclick: () => duplicate(w) }),
      el("button", { textContent: "Al frente", onclick: () => { const a = S().layout.widgets; a.splice(a.indexOf(w), 1); a.push(w); D.box(w.id).parentNode.append(D.box(w.id)); D.save(); } }),
      el("button", { className: "danger", textContent: "Eliminar", onclick: () => { D.removeWidget(w.id); select(null); } })]));
    mount(panel);
  }

  // ------------------------------------------------------------------ fondos
  const bgOf = () => S().layout.bg;
  async function pickFile(filters, directory = false) {
    if (!T || !T.dialog) { D.toast("Elegir archivos solo funciona dentro de la app"); return null; }
    return T.dialog.open({ multiple: false, directory, filters: directory ? undefined : filters });
  }
  async function importAndUse(path, extra = {}) {
    try {
      D.toast("Importando el fondo…", 60000);
      const r = await D.inv("import_wallpaper", { path });
      const type = r.kind === "shader" ? "shader" : r.kind;
      const cfg = { type, pkg: r.pkg, file: r.file, title: r.title, ...extra };
      if (type === "web" || type === "video") { cfg.schema = r.props && Object.keys(r.props).length ? r.props : null; cfg.props = {}; for (const [k, p] of Object.entries(r.props || {})) if (p && p.value !== undefined) cfg.props[k] = p.value; }
      if (type === "shader") Object.assign(cfg, { speed: 1, scale: .6, fps: 30 });
      D.setBg(cfg); D.toast("Fondo aplicado: " + r.title); drawPanel(true);
    } catch (e) { D.toast(String(e), 7000); }
  }

  function weSchema(schema) {
    // Propiedades de Wallpaper Engine → campos del panel (los textos son de terceros: siempre como texto plano).
    const out = [];
    const items = Object.entries(schema || {}).sort((a, b) => (a[1].order || 0) - (b[1].order || 0));
    const nice = (k, p) => { let t = String(p.text || k); if (/^ui_/.test(t)) t = t === "ui_browse_properties_scheme_color" ? "Color del esquema" : t.replace(/^ui_(browse_)?(properties_)?/, "").replace(/_/g, " "); return t.replace(/<[^>]*>/g, "").slice(0, 60); };
    for (const [k, p] of items) {
      if (!p || typeof p !== "object") continue;
      const l = nice(k, p);
      if (p.type === "bool") out.push({ k, l, t: "bool" });
      else if (p.type === "slider") out.push({ k, l, t: "number", min: p.min ?? 0, max: p.max ?? 100, step: p.step || ((p.max - p.min) > 20 ? 1 : .05) });
      else if (p.type === "color") out.push({ k, l, t: "wecolor" });
      else if (p.type === "combo") out.push({ k, l, t: "select", o: (p.options || []).map(o => [o.value, String(o.label || o.value)]) });
      else if (p.type === "textinput") out.push({ k, l, t: "text" });
    }
    return out;
  }

  function drawBgPanel() {
    const b = bgOf();
    panel = el("div", { className: "pn" }, [el("h3", { textContent: "Fondo de este monitor" })]);
    const tabs = el("div", { className: "tabs" });
    for (const [id, name] of [["shaders", "Shaders"], ["file", "Imagen / vídeo"], ["web", "Página web"], ["we", "Wallpaper Engine"]])
      tabs.append(el("button", { className: tab === id ? "on" : "", textContent: name, onclick: () => { tab = id; drawPanel(true); } }));
    panel.append(tabs);
    const cur = b.type === "none" ? "Sin fondo" : (b.type === "shader" && !b.pkg ? (D.shaders.byId[b.id] || {}).name : b.title) || b.type;
    panel.append(el("div", { className: "hint", textContent: "Fondo actual: " + cur }));

    if (tab === "shaders") {
      const cards = el("div", { className: "cards" });
      for (const s of D.shaders.list) cards.append(el("div", { className: "card" + (b.type === "shader" && b.id === s.id && !b.pkg ? " on" : ""), onclick: () => { D.setBg({ type: "shader", id: s.id, speed: 1, scale: .6, fps: 30 }); drawPanel(true); }, style: `background:linear-gradient(135deg,${s.colors[0]},${s.colors[1]},${s.colors[2]})` }, [el("div", { className: "cap", style: "background:rgba(0,0,0,.55);margin-top:46px", textContent: s.name })]));
      panel.append(cards);
      if (b.type === "shader") {
        panel.append(el("h4", { textContent: "Ajustes del shader" }));
        const def = (D.shaders.byId[b.id] || {}).colors || ["#ffffff", "#aaaaaa", "#000000"];
        const get = k => b[k] ?? ({ c1: def[0], c2: def[1], c3: def[2], speed: 1, scale: .6, fps: 30 })[k];
        fields(panel, [{ k: "c1", l: "Color 1", t: "color" }, { k: "c2", l: "Color 2", t: "color" }, { k: "c3", l: "Color 3", t: "color" },
          { k: "speed", l: "Velocidad", t: "number", min: .1, max: 3, step: .1 }, { k: "scale", l: "Calidad", t: "number", min: .3, max: 1, step: .05 }, { k: "fps", l: "Fotogramas/s", t: "number", min: 15, max: 60, step: 5 }],
          get, (k, v) => { b[k] = v; D.updateBg(); });
        panel.append(el("div", { className: "hint", textContent: "Menos calidad y menos fotogramas = menos consumo de tarjeta gráfica mientras juegas (se pausa solo con juegos a pantalla completa)." }));
      }
      panel.append(el("button", { textContent: "Usar un shader propio (.glsl / Shadertoy)…", onclick: async () => { const f = await pickFile([{ name: "Shader", extensions: ["glsl", "frag", "txt"] }]); if (f) importAndUse(f); } }));
    }
    if (tab === "file") {
      panel.append(el("button", { className: "primary", textContent: "Elegir imagen, GIF o vídeo…", onclick: async () => { const f = await pickFile([{ name: "Imagen, GIF o vídeo", extensions: ["png", "jpg", "jpeg", "webp", "gif", "avif", "mp4", "webm"] }]); if (f) importAndUse(f, { fit: "cover" }); } }));
      if (b.type === "image" || b.type === "video") {
        panel.append(el("h4", { textContent: "Ajustes" }));
        fields(panel, [{ k: "fit", l: "Ajuste", t: "select", o: [["cover", "Rellenar"], ["contain", "Entero"], ["fill", "Estirar"]] }, ...(b.type === "video" ? [{ k: "speed", l: "Velocidad", t: "number", min: .25, max: 2, step: .05 }] : [])],
          k => b[k] ?? (k === "speed" ? 1 : "cover"), (k, v) => { b[k] = v; D.updateBg(); });
      }
      panel.append(el("div", { className: "hint", textContent: "Admite imagen, GIF animado, MP4 o WebM. Se copia a la carpeta de la app." }));
    }
    if (tab === "web") {
      panel.append(el("button", { className: "primary", textContent: "Elegir carpeta de un fondo web…", onclick: async () => { const f = await pickFile(null, true); if (f) importAndUse(f); } }));
      panel.append(el("div", { className: "hint", textContent: "La carpeta debe tener un index.html (o un project.json de Wallpaper Engine). Se copia entera a la app." }));
    }
    if (tab === "we") {
      panel.append(el("div", { className: "hint", textContent: "Trae los fondos de Wallpaper Engine que ya tienes. Se admiten los de tipo Vídeo y Web; los de tipo Scene todavía no." }));
      const row = el("div", { className: "f", style: "grid-template-columns:1fr 1fr" }, [
        el("button", { className: "primary", textContent: weBusy ? "Buscando…" : "Buscar en este PC", onclick: async () => { if (weBusy) return; weBusy = true; drawPanel(true); try { weList = await D.inv("scan_we"); if (!weList.length) D.toast("No se encontraron fondos de Wallpaper Engine en Steam"); } catch (e) { D.toast(String(e)); } weBusy = false; drawPanel(true); } }),
        el("button", { textContent: "Elegir carpeta…", onclick: async () => { const f = await pickFile(null, true); if (f) importAndUse(f); } })]);
      panel.append(row);
      if (weList) {
        panel.append(el("h4", { textContent: `${weList.length} encontrados` }));
        const cards = el("div", { className: "cards" });
        for (const it of weList) {
          const cap = el("div", { className: "cap", textContent: `${it.title || "(sin título)"} · ${it.kind}` });
          const card = el("div", { className: "card" + (it.supported ? "" : " no"), title: it.supported ? "Usar este fondo" : "Tipo no compatible todavía" }, [it.preview ? el("img", { src: it.preview }) : el("div", { style: "height:80px" }), cap]);
          if (it.supported) card.onclick = () => importAndUse(it.path);
          cards.append(card);
        }
        panel.append(cards);
      }
    }
    // Propiedades editables del fondo importado (Wallpaper Engine)
    if (b.schema) {
      const f = weSchema(b.schema);
      if (f.length) { panel.append(el("h4", { textContent: "Propiedades del fondo" })); b.props = b.props || {}; fields(panel, f, k => b.props[k] ?? (b.schema[k] || {}).value, (k, v) => { b.props[k] = v; D.updateBg(); }); }
    }
    panel.append(el("h4", { textContent: "Quitar" }), el("button", { className: "danger", textContent: "Sin fondo animado", onclick: () => { D.setBg({ type: "none" }); drawPanel(true); } }));
    mount(panel);
  }

  // ------------------------------------------------------------------ entrar / salir
  function enter() {
    if (D.editing) return;
    D.editing = true; document.body.classList.add("editing");
    buildBar(); drawPanel(true);
    addEventListener("pointerdown", pointerDown, true); addEventListener("keydown", onKey, true);
  }
  function exit(lower) {
    if (!D.editing) return;
    D.editing = false; document.body.classList.remove("editing"); sel = null; bgPanel = false;
    for (const x of D.S.inst.values()) x.box.classList.remove("sel");
    for (const n of [bar, panel, menu]) if (n) n.remove();
    bar = panel = menu = null;
    removeEventListener("pointerdown", pointerDown, true); removeEventListener("keydown", onKey, true);
    D.save();
    if (lower && T) D.inv("lower_menu").catch(() => {});
  }
  D.edit = { enter, exit };
})();
