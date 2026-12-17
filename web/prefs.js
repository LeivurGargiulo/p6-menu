// Ventana de preferencias. Edita una copia de user.json y la guarda en %APPDATA% (Rust → save_user_config).
(async () => {
  const T = window.__TAURI__;
  const $ = (sel, el = document) => el.querySelector(sel);
  const app = $("#app"), status = $("#status");
  const say = (msg, kind = "") => { status.textContent = msg; status.className = kind; };

  if (!T || !T.core) { app.textContent = "Esta ventana solo funciona dentro de P6 Menu."; return; }

  // ---- cargar configuración actual (la del usuario, o la de fábrica)
  let cfg;
  try {
    const txt = await T.core.invoke("get_user_config");
    cfg = txt ? JSON.parse(txt) : await (await fetch("user.json", { cache: "no-cache" })).json();
  } catch (e) { app.textContent = "No se pudo leer la configuración: " + e; return; }
  let presets = [{ id: cfg.preset, name: cfg.preset }];
  try { presets = await (await fetch("presets/index.json", { cache: "no-cache" })).json(); } catch {}

  cfg.widgets = cfg.widgets || {};
  cfg.widgets.weather = cfg.widgets.weather || {};
  cfg.performance = cfg.performance || {};
  const apps = (cfg.entries.find(e => e.id === "apps") || {}).tabs?.[0];   // pestaña de favoritos

  // ---- utilidades de interfaz
  const el = (tag, props = {}, kids = []) => {
    const n = Object.assign(document.createElement(tag), props);
    for (const k of [].concat(kids)) n.append(k);
    return n;
  };
  const row = (label, ctrl, hint) => el("div", { className: "row" }, [
    el("label", { textContent: label }), ctrl, ...(hint ? [el("span", { className: "hint", textContent: hint })] : [])]);
  const check = (get, set) => { const c = el("input", { type: "checkbox", checked: !!get() }); c.onchange = () => set(c.checked); return c; };
  const select = (opts, cur, set) => {
    const s = el("select"); for (const [v, t] of opts) s.append(el("option", { value: v, textContent: t, selected: String(v) === String(cur) }));
    s.onchange = () => set(s.value); return s;
  };
  const text = (get, set, ph = "") => { const i = el("input", { type: "text", value: get() || "", placeholder: ph }); i.oninput = () => set(i.value); return i; };
  const section = (title, ...kids) => el("section", {}, [el("h2", { textContent: title }), ...kids]);

  // ---- modo: Menú (el de siempre) o Escritorio (fondo animado con widgets, un diseño por monitor). Se aplica al instante.
  let deskCfg = {};
  try { deskCfg = JSON.parse(await T.core.invoke("get_desktop_config")); } catch {}
  const modeSel = select([["menu", "Menú (estilo Persona)"], ["desktop", "Escritorio (fondo animado con widgets)"]], deskCfg.mode || "menu", async v => {
    try { await T.core.invoke("set_mode", { mode: v }); say(v === "desktop" ? "Modo Escritorio activado." : "Modo Menú activado.", "ok"); } catch (e) { say(String(e), "err"); }
  });
  const editBtn = el("button", { textContent: "Editar el escritorio…", className: "primary" });
  editBtn.onclick = async () => { try { await T.core.invoke("enter_edit"); say("Edición abierta en pantalla. Pulsa «Listo» o Esc para terminar.", "ok"); } catch (e) { say(String(e), "err"); } };
  const secMode = section("Modo",
    row("Qué se muestra", modeSel, "Cambiar de modo se aplica al instante, sin pulsar Guardar. También desde el icono de la bandeja."),
    row("Widgets y fondo", editBtn, "Arrastra y redimensiona relojes, clima, lanzador, música… y elige el fondo animado (shaders, vídeo, páginas web, Wallpaper Engine). Cada monitor tiene su propio diseño."));

  // ---- aspecto
  const secLook = section("Aspecto",
    row("Estilo", select(presets.map(p => [p.id, p.name]), cfg.preset, v => cfg.preset = v)),
    row("Idioma", select([["es-ES", "Español"], ["en-US", "English"]], cfg.locale, v => cfg.locale = v)),
    row("Sonidos del menú", check(() => cfg.sfx !== false, v => cfg.sfx = v)));

  // ---- fondo
  const prev = el("div", { className: "bgprev" });
  const showPrev = async () => {
    prev.replaceChildren(); prev.style.backgroundImage = "";
    const b = cfg.background;
    if (!b) { prev.textContent = "Fondo del estilo"; return; }
    const url = /^[a-zA-Z]:[\\/]/.test(b) ? T.core.convertFileSrc(b) : b;
    if (/\.(mp4|webm)$/i.test(b)) prev.append(Object.assign(document.createElement("video"), { src: url, muted: true, loop: true, autoplay: true }));
    else prev.style.backgroundImage = `url("${url}")`;
  };
  const pick = el("button", { textContent: "Elegir imagen, GIF o vídeo…" });
  pick.onclick = async () => {
    try {
      const f = await T.dialog.open({ multiple: false, directory: false,
        filters: [{ name: "Imagen, GIF o vídeo", extensions: ["png", "jpg", "jpeg", "webp", "gif", "mp4", "webm"] }] });
      if (!f) return;
      say("Copiando el fondo…");
      cfg.background = await T.core.invoke("set_background", { path: f });
      await showPrev(); say("Fondo elegido. Pulsa Guardar para aplicarlo.", "ok");
    } catch (e) { say(String(e), "err"); }
  };
  const clear = el("button", { textContent: "Quitar fondo", className: "ghost" });
  clear.onclick = () => { cfg.background = ""; showPrev(); say("Se usará el fondo del estilo. Pulsa Guardar."); };
  await showPrev();
  const secBg = section("Fondo",
    el("div", { className: "row" }, [prev, el("div", {}, [el("div", { className: "row" }, [pick, clear]),
      el("p", { className: "hint", textContent: "Admite imagen, GIF animado o vídeo MP4/WebM. Los vídeos se pausan solos cuando abres un juego." })])]));

  // ---- clima: lista de zonas con coordenadas (el buscador por nombre no conoce barrios) + «Otra…» por nombre
  const CITIES = [
    ["Boulogne (San Isidro)", -34.4956, -58.5500], ["San Isidro", -34.4708, -58.5286], ["Martínez", -34.4900, -58.5025],
    ["Vicente López", -34.5264, -58.4750], ["San Fernando", -34.4423, -58.5594], ["Tigre", -34.4260, -58.5796],
    ["San Miguel", -34.5439, -58.7117], ["Pilar", -34.4587, -58.9142], ["Buenos Aires (CABA)", -34.6037, -58.3816]];
  const short = n => n.replace(/ \(.*\)/, "");
  function cityRow() {
    const w = cfg.widgets.weather;
    const known = w.lat != null ? CITIES.find(c => Math.abs(c[1] - w.lat) < 1e-4 && Math.abs(c[2] - w.lon) < 1e-4) : null;
    const other = !known && !!w.city;
    const inp = el("input", { type: "text", value: other ? w.city : "", placeholder: "Nombre de la ciudad" });
    inp.style.display = other ? "" : "none";
    inp.oninput = () => { cfg.widgets.weather = inp.value.trim() ? { city: inp.value.trim() } : {}; };
    const sel = select([["", "Sin clima"], ...CITIES.map(c => [c[0], c[0]]), ["__otra", "Otra ciudad…"]], other ? "__otra" : known ? known[0] : "", v => {
      const c = CITIES.find(x => x[0] === v);
      inp.style.display = v === "__otra" ? "" : "none";
      cfg.widgets.weather = c ? { city: short(c[0]), lat: c[1], lon: c[2] } : v === "__otra" && inp.value.trim() ? { city: inp.value.trim() } : {};
    });
    return row("Zona del clima", el("span", {}, [sel, inp]), "Elige «Sin clima» para ocultarlo.");
  }

  // ---- widgets
  const secWidgets = section("Información en pantalla",
    row("Ecualizador (música)", check(() => cfg.widgets.equalizer !== false, v => cfg.widgets.equalizer = v)),
    row("Canción que suena", check(() => cfg.widgets.nowplaying !== false, v => cfg.widgets.nowplaying = v)),
    cityRow());

  // ---- rendimiento
  const secPerf = section("Rendimiento",
    row("Fluidez", select([[30, "Normal (30 imágenes/s) — gasta menos"], [60, "Alta (60 imágenes/s)"], [20, "Ahorro (20 imágenes/s)"]],
      cfg.performance.fps || 30, v => cfg.performance.fps = Number(v))),
    el("p", { className: "hint", textContent: "El menú se pausa solo cuando hay un juego o una ventana a pantalla completa." }));

  // ---- programas favoritos
  const favBox = el("div");
  const drawFavs = () => {
    favBox.replaceChildren();
    if (!apps) { favBox.append(el("p", { className: "hint", textContent: "Este estilo no tiene lista de favoritos." })); return; }
    apps.items.forEach((it, i) => {
      const color = el("input", { type: "color", value: /^#[0-9a-f]{6}$/i.test(it.icon || "") ? it.icon : "#ff3d8b", title: "Color" });
      color.oninput = () => it.icon = color.value;
      const name = text(() => it.name, v => it.name = v, "Nombre");
      const cmd = text(() => it.cmd, v => it.cmd = v, "Programa o dirección");
      const browse = el("button", { textContent: "Examinar…" });
      browse.onclick = async () => {
        try {
          const f = await T.dialog.open({ multiple: false, filters: [{ name: "Programas y accesos directos", extensions: ["exe", "lnk", "bat", "url"] }] });
          if (f) { it.cmd = f; cmd.value = f; if (!name.value) { it.name = name.value = f.split(/[\\/]/).pop().replace(/\.[^.]+$/, ""); } }
        } catch (e) { say(String(e), "err"); }
      };
      const del = el("button", { textContent: "Quitar", className: "danger" });
      del.onclick = () => { apps.items.splice(i, 1); drawFavs(); };
      favBox.append(el("div", { className: "fav" }, [color, name, cmd, browse, del]));
    });
    const add = el("button", { textContent: "+ Añadir programa" });
    add.onclick = () => { apps.items.push({ name: "", value: "", icon: "#35bccc", cmd: "" }); drawFavs(); };
    favBox.append(add);
  };
  drawFavs();
  const secFav = section("Programas favoritos",
    el("p", { className: "hint", textContent: "Aparecen en el menú «ITEM». Usa «Examinar» para elegir el programa; no hace falta escribir nada." }), favBox);

  // ---- sistema
  const auto = check(() => false, () => {});
  try { auto.checked = await T.autostart.isEnabled(); } catch { auto.disabled = true; }
  auto.onchange = async () => {
    try { auto.checked ? await T.autostart.enable() : await T.autostart.disable(); say(auto.checked ? "Se iniciará con Windows." : "Ya no se inicia con Windows.", "ok"); }
    catch (e) { auto.checked = !auto.checked; say("No se pudo cambiar: " + e, "err"); }
  };
  const secSys = section("Sistema",
    row("Iniciar con Windows", auto, "Se abre solo, en segundo plano, al encender el PC."),
    el("p", { className: "hint", textContent: "Para cerrar el menú del todo: clic derecho en su icono de la bandeja (junto al reloj) → Salir." }));

  const secDev = section("Avanzado",
    row("Panel de desarrollo", check(() => !!cfg.dev, v => cfg.dev = v),
      "Muestra datos técnicos (GPU, fps, pausa, audio) sobre el menú. Solo para diagnóstico."));

  app.replaceChildren(secMode, secLook, secBg, secWidgets, secPerf, secFav, secSys, secDev);

  // ---- guardar / restablecer
  $("#save").onclick = async () => {
    if (apps) apps.items = apps.items.filter(i => (i.name || "").trim() && (i.cmd || "").trim());
    try { await T.core.invoke("save_user_config", { json: JSON.stringify(cfg, null, 2) }); say("Guardado ✓", "ok"); drawFavs(); }
    catch (e) { say("No se pudo guardar: " + e, "err"); }
  };
  $("#reset").onclick = async () => {
    if (!confirm("¿Volver a la configuración de fábrica? Se pierden tus cambios y el fondo elegido.")) return;
    try { await T.core.invoke("reset_user_config"); location.reload(); } catch (e) { say(String(e), "err"); }
  };
})();
