// Espacio común del modo Escritorio (window.P6D): eventos entre módulos, último valor de cada evento y utilidades.
window.P6D = (() => {
  "use strict";
  const T = window.__TAURI__ || null;
  const subs = {}, last = {};
  const P6D = {
    T, last,
    inv: (cmd, args) => (T && T.core ? T.core.invoke(cmd, args) : Promise.reject(new Error("solo disponible dentro de la app"))),
    on(name, fn) { (subs[name] = subs[name] || new Set()).add(fn); return () => subs[name].delete(fn); },
    emit(name, data) { last[name] = data; for (const f of subs[name] || []) { try { f(data); } catch (e) { console.error(e); } } },
    // Los fondos importados los sirve Rust con el protocolo wall:// (en Windows: http://wall.localhost/).
    wallUrl(pkg, file) {
      const base = !T ? "wallpapers/" : /Windows/i.test(navigator.userAgent) ? "http://wall.localhost/" : "wall://localhost/";
      return base + encodeURIComponent(pkg) + "/" + String(file).split("/").map(encodeURIComponent).join("/");
    },
    el(tag, props = {}, kids = []) { const n = Object.assign(document.createElement(tag), props); for (const k of [].concat(kids)) if (k != null) n.append(k); return n; },
    toast(msg, ms = 2800) {
      let t = document.getElementById("d-toast");
      if (!t) { t = P6D.el("div", { id: "d-toast" }); document.body.append(t); }
      t.textContent = msg; t.classList.add("on"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("on"), ms);
    },
    paused: false,
  };
  return P6D;
})();
