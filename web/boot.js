// Cargador: user.json (contenido del usuario) + presets/<id>/preset.json (aspecto) → motor.
// Query de prueba: ?preset=<id> fuerza otro preset sin tocar user.json.
(async () => {
  const SAFE = /^[a-z0-9][a-z0-9_-]*$/i;            // ids de preset/renderer: sin rutas
  const getJSON = async url => {
    const r = await fetch(url, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
    return r.json();
  };
  const isAbs = u => /^(https?:|data:|blob:|\/)/.test(u);
  try {
    // En la app, la configuración del usuario vive en %APPDATA% (la edita la ventana de preferencias);
    // si aún no existe, o está dañada, se usa la de fábrica incluida en la app.
    const T = window.__TAURI__;
    const qs = new URLSearchParams(location.search);
    // Modo Escritorio (fondo animado + widgets): otro motor, mismo ejecutable. El modo lo guarda Rust en desktop.json.
    let desk = {};
    if (T && T.core) { try { desk = JSON.parse(await T.core.invoke("get_desktop_config")); } catch (e) { console.warn("desktop.json ilegible:", e); } }
    if ((qs.get("mode") || desk.mode) === "desktop") {
      window.P6_DESK = desk;
      document.body.replaceChildren();
      for (const css of ["desktop/desktop.css"]) await new Promise((res, rej) => { const l = Object.assign(document.createElement("link"), { rel: "stylesheet", href: css }); l.onload = res; l.onerror = rej; document.head.appendChild(l); });
      for (const js of ["bus", "shaders", "bg", "widgets", "edit", "desktop"]) await new Promise((res, rej) => { const s = Object.assign(document.createElement("script"), { src: `desktop/${js}.js` }); s.onload = res; s.onerror = () => rej(new Error("no se pudo cargar desktop/" + js + ".js")); document.body.appendChild(s); });
      return;
    }
    let user = null;
    if (T && T.core && !new URLSearchParams(location.search).has("factory")) {
      try { const txt = await T.core.invoke("get_user_config"); if (txt) user = JSON.parse(txt); }
      catch (e) { console.warn("configuración del usuario ilegible, se usa la de fábrica:", e); }
    }
    if (!user) user = await getJSON("user.json");
    const id = new URLSearchParams(location.search).get("preset") || user.preset;
    if (!SAFE.test(id || "")) throw new Error(`id de preset no válido: «${id}»`);
    const base = `presets/${id}/`;
    const preset = await getJSON(base + "preset.json");
    // (el motor es único: engine/core.js + engine/layers.js; cada preset solo aporta datos y estilo)

    // Un fondo elegido por el usuario es una ruta de disco (C:\...): se sirve con el protocolo de assets.
    if (T && T.core && /^[a-zA-Z]:[\\/]/.test(user.background || "")) user.background = T.core.convertFileSrc(user.background);
    const bg = user.background || (preset.background && (isAbs(preset.background) ? preset.background : base + preset.background)) || "";
    // El usuario manda sobre el preset (p. ej. su propia paleta o fondo); las entradas son siempre del usuario.
    window.P6_CONFIG = { ...user, background: bg, palette: { ...preset.palette, ...user.palette }, slots: preset.slots, preset };

    const load = (tag, attrs) => new Promise((res, rej) => { const n = document.createElement(tag); Object.assign(n, attrs); n.onload = res; n.onerror = () => rej(new Error("no se pudo cargar " + (attrs.href || attrs.src))); (tag === "link" ? document.head : document.body).appendChild(n); });
    if (preset.font) {                                // @font-face a partir del preset (fuente propia en su carpeta)
      const st = document.createElement("style");
      st.textContent = `@font-face{font-family:"PresetFont";src:url("${base}${preset.font.file}");font-weight:${preset.font.weight || "100 900"};font-style:${preset.font.style || "normal"};font-display:block}`;
      document.head.appendChild(st);
    }
    await load("link", { rel: "stylesheet", href: "engine/base.css" });
    await load("link", { rel: "stylesheet", href: base + "style.css" }).catch(() => {});   // el CSS del preset es opcional
    await load("script", { src: "engine/layers.js" });
    await load("script", { src: "engine/core.js" });
  } catch (e) {
    document.body.style.cssText = "background:#200;color:#fcc;font:16px monospace;padding:24px;white-space:pre-wrap";
    document.body.textContent = "P6 Menu: no se pudo iniciar\n\n" + e.message +
      (location.protocol === "file:" ? "\n\nAbre la página con un servidor local (npm run web) o con la app Tauri: el navegador bloquea fetch() en file://." : "");
  }
})();
