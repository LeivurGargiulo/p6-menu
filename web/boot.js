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
    const user = await getJSON("user.json");
    const id = new URLSearchParams(location.search).get("preset") || user.preset;
    if (!SAFE.test(id || "")) throw new Error(`id de preset no válido: «${id}»`);
    const base = `presets/${id}/`;
    const preset = await getJSON(base + "preset.json");
    if (!SAFE.test(preset.renderer || "")) throw new Error(`renderer no válido: «${preset.renderer}»`);

    const bg = user.background || (preset.background && (isAbs(preset.background) ? preset.background : base + preset.background)) || "";
    // El usuario manda sobre el preset (p. ej. su propia paleta o fondo); las entradas son siempre del usuario.
    window.P6_CONFIG = { ...user, background: bg, palette: { ...preset.palette, ...user.palette }, slots: preset.slots, preset };

    await new Promise(res => {
      const l = document.createElement("link");
      l.rel = "stylesheet"; l.href = base + "style.css"; l.onload = l.onerror = res;
      document.head.appendChild(l);
    });
    await new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = `renderers/${preset.renderer}.js`; s.onload = res; s.onerror = () => rej(new Error(`no se pudo cargar renderers/${preset.renderer}.js`));
      document.body.appendChild(s);
    });
  } catch (e) {
    document.body.style.cssText = "background:#200;color:#fcc;font:16px monospace;padding:24px;white-space:pre-wrap";
    document.body.textContent = "P6 Menu: no se pudo iniciar\n\n" + e.message +
      (location.protocol === "file:" ? "\n\nAbre la página con un servidor local (npm run web) o con la app Tauri: el navegador bloquea fetch() en file://." : "");
  }
})();
