// Widgets del modo Escritorio. Cada tipo: { name, w, h (tamaño inicial), defaults, schema, mount(body, props, api) }.
//   schema: campos editables en el panel: { k, l, t: bool|number|text|color|select|list|place, ... }
//   mount devuelve { destroy?, pause?(bool) }.  api = { on, last, paused(), launch(cmd), media(kind) }
(() => {
  "use strict";
  const D = window.P6D, el = D.el;
  const W = D.widgets = {};

  // Campos comunes a todos los widgets (los aplica desktop.js sobre la caja, sin recrear el contenido).
  D.commonSchema = [
    { k: "skin", l: "Fondo", t: "select", o: [["glass", "Cristal"], ["dark", "Oscuro"], ["accent", "Color de acento"], ["none", "Sin fondo"]] },
    { k: "accent", l: "Acento", t: "color" },
    { k: "fg", l: "Color del texto", t: "color" },
    { k: "opacity", l: "Opacidad", t: "number", min: 20, max: 100, step: 5 },
    { k: "font", l: "Letra", t: "select", o: [["", "Predeterminada"], ["Bahnschrift, 'Segoe UI', sans-serif", "Moderna"], ["Georgia, serif", "Clásica"], ["Consolas, monospace", "Monoespaciada"], ["Impact, 'Arial Black', sans-serif", "Grande"]] },
    { k: "radius", l: "Esquinas", t: "number", min: 0, max: 60, step: 2 },
  ];
  D.commonDefaults = { skin: "glass", accent: "#77ccff", fg: "#ffffff", opacity: 100, font: "", radius: 18 };
  D.applySkin = (box, p) => {
    p = { ...D.commonDefaults, ...p };
    box.className = box.className.replace(/\bskin-\S+/g, "").trim() + " skin-" + p.skin;
    box.style.setProperty("--acc", p.accent); box.style.setProperty("--fg", p.fg);
    box.style.opacity = String(p.opacity / 100); box.style.borderRadius = p.radius + "px";
    if (p.font) box.style.setProperty("--ff", p.font); else box.style.removeProperty("--ff");
  };

  const CITIES = [
    ["Boulogne (San Isidro)", -34.4956, -58.5500], ["San Isidro", -34.4708, -58.5286], ["Martínez", -34.4900, -58.5025],
    ["Vicente López", -34.5264, -58.4750], ["San Fernando", -34.4423, -58.5594], ["Tigre", -34.4260, -58.5796],
    ["San Miguel", -34.5439, -58.7117], ["Pilar", -34.4587, -58.9142], ["Buenos Aires (CABA)", -34.6037, -58.3816]];
  D.cities = CITIES;
  const pad = n => String(n).padStart(2, "0");

  // ------------------------------------------------------------------ reloj
  W.clock = {
    name: "Reloj", icon: "🕒", w: 460, h: 220,
    defaults: { mode: "digital", h24: true, sec: false, date: true },
    schema: [
      { k: "mode", l: "Estilo", t: "select", o: [["digital", "Digital"], ["analog", "Analógico"]] },
      { k: "h24", l: "24 horas", t: "bool" }, { k: "sec", l: "Segundos", t: "bool" }, { k: "date", l: "Mostrar fecha", t: "bool" }],
    mount(body, p, api) {
      body.classList.add("w-clock");
      let upd;
      if (p.mode === "analog") {
        const NS = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", "-100 -100 200 200");
        const mk = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); svg.append(e); return e; };
        mk("circle", { r: 96, fill: "none", stroke: "currentColor", "stroke-opacity": .35, "stroke-width": 2 });
        for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, l = i % 3 ? 5 : 10; mk("line", { x1: Math.sin(a) * 88, y1: -Math.cos(a) * 88, x2: Math.sin(a) * (88 - l), y2: -Math.cos(a) * (88 - l), stroke: "currentColor", "stroke-width": i % 3 ? 2 : 4, "stroke-linecap": "round" }); }
        const hh = mk("line", { y2: -48, stroke: "currentColor", "stroke-width": 6, "stroke-linecap": "round" });
        const mm = mk("line", { y2: -72, stroke: "currentColor", "stroke-width": 4, "stroke-linecap": "round" });
        const ss = mk("line", { y2: -80, stroke: "var(--acc)", "stroke-width": 2, "stroke-linecap": "round" });
        mk("circle", { r: 5, fill: "var(--acc)" });
        body.append(svg);
        upd = () => { const d = new Date(), s = d.getSeconds() + d.getMilliseconds() / 1000; hh.setAttribute("transform", `rotate(${(d.getHours() % 12 + d.getMinutes() / 60) * 30})`); mm.setAttribute("transform", `rotate(${(d.getMinutes() + s / 60) * 6})`); ss.setAttribute("transform", `rotate(${p.sec ? s * 6 : 0})`); ss.style.display = p.sec ? "" : "none"; };
      } else {
        const t = el("div", { className: "time" }), d = el("div", { className: "date" }); body.append(t); if (p.date) body.append(d);
        upd = () => {
          const n = new Date(); let h = n.getHours(); if (!p.h24) h = h % 12 || 12;
          t.textContent = `${p.h24 ? pad(h) : h}:${pad(n.getMinutes())}${p.sec ? ":" + pad(n.getSeconds()) : ""}`;
          const ds = n.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" }); d.textContent = ds[0].toUpperCase() + ds.slice(1);
        };
      }
      upd();
      const iv = setInterval(() => { if (!api.paused()) upd(); }, p.sec || p.mode === "analog" ? 1000 : 10000);
      return { destroy() { clearInterval(iv); }, pause(v) { if (!v) upd(); } };
    },
  };

  // ------------------------------------------------------------------ clima (Open-Meteo, sin clave)
  const WX = { 0: ["☀️", "Despejado"], 1: ["🌤️", "Mayormente despejado"], 2: ["⛅", "Parcialmente nublado"], 3: ["☁️", "Nublado"], 45: ["🌫️", "Niebla"], 48: ["🌫️", "Niebla"],
    51: ["🌦️", "Llovizna"], 53: ["🌦️", "Llovizna"], 55: ["🌦️", "Llovizna"], 61: ["🌧️", "Lluvia"], 63: ["🌧️", "Lluvia"], 65: ["🌧️", "Lluvia fuerte"],
    71: ["🌨️", "Nieve"], 73: ["🌨️", "Nieve"], 75: ["❄️", "Nieve fuerte"], 80: ["🌦️", "Chubascos"], 81: ["🌧️", "Chubascos"], 82: ["⛈️", "Chubascos fuertes"], 95: ["⛈️", "Tormenta"], 96: ["⛈️", "Tormenta"], 99: ["⛈️", "Tormenta"] };
  W.weather = {
    name: "Clima", icon: "⛅", w: 380, h: 200,
    defaults: { city: "Boulogne (San Isidro)", lat: -34.4956, lon: -58.55, feels: true },
    schema: [{ k: "city", l: "Lugar", t: "place" }, { k: "feels", l: "Sensación y humedad", t: "bool" }],
    mount(body, p, api) {
      body.classList.add("w-weather");
      const ico = el("div", { className: "ico", textContent: "…" }), temp = el("div", { className: "temp" }), desc = el("div", { className: "desc" }), meta = el("div", { className: "meta" });
      body.append(el("div", { className: "row1" }, [ico, temp]), desc, meta);
      let at = 0, dead = false;
      const load = async () => {
        try {
          const r = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto`)).json();
          if (dead) return;
          const c = r.current, w = WX[c.weather_code] || ["🌡️", ""];
          ico.textContent = w[0]; temp.textContent = Math.round(c.temperature_2m) + "°"; desc.textContent = `${w[1]} · ${p.city || ""}`;
          meta.textContent = (p.feels ? `Sensación ${Math.round(c.apparent_temperature)}° · Humedad ${c.relative_humidity_2m}% · ` : "") + `Máx ${Math.round(r.daily.temperature_2m_max[0])}° / Mín ${Math.round(r.daily.temperature_2m_min[0])}°`;
          at = Date.now();
        } catch { desc.textContent = "Sin conexión"; }
      };
      load();
      const iv = setInterval(() => { if (!api.paused() && Date.now() - at > 30 * 60e3) load(); }, 60e3);
      return { destroy() { dead = true; clearInterval(iv); } };
    },
  };

  // ------------------------------------------------------------------ sistema
  const gb = b => (b / 2 ** 30).toFixed(1) + " GB", mbs = b => (b / 2 ** 20).toFixed(1) + " MB/s";
  W.system = {
    name: "Sistema", icon: "📊", w: 380, h: 250,
    defaults: { cpu: true, ram: true, disk: true, net: true },
    schema: [{ k: "cpu", l: "Procesador", t: "bool" }, { k: "ram", l: "Memoria", t: "bool" }, { k: "disk", l: "Disco", t: "bool" }, { k: "net", l: "Red", t: "bool" }],
    mount(body, p, api) {
      body.classList.add("w-sys");
      const rows = {};
      const add = (k, label) => { const v = el("span"), f = el("div", { className: "fi" }); body.append(el("div", { className: "sbar" }, [el("div", { className: "bl" }, [el("span", { textContent: label }), v]), el("div", { className: "tr" }, [f])])); rows[k] = { v, f }; };
      if (p.cpu) add("cpu", "Procesador"); if (p.ram) add("ram", "Memoria"); if (p.disk) add("disk", "Disco"); if (p.net) add("net", "Red");
      const set = (k, pct, txt) => { if (rows[k]) { rows[k].f.style.width = Math.max(0, Math.min(100, pct)) + "%"; rows[k].v.textContent = txt; } };
      const draw = d => {
        if (!d) return;
        set("cpu", d.cpu, Math.round(d.cpu) + "%");
        set("ram", d.ramUsed / d.ramTotal * 100, `${gb(d.ramUsed)} / ${gb(d.ramTotal)}`);
        set("disk", d.diskUsed / d.diskTotal * 100, `${gb(d.diskUsed)} / ${gb(d.diskTotal)}`);
        set("net", Math.min(100, (d.netDown + d.netUp) / (12 * 2 ** 20) * 100), `↓ ${mbs(d.netDown)}  ↑ ${mbs(d.netUp)}`);
      };
      draw(api.last.sysinfo);
      const off = api.on("sysinfo", draw);
      return { destroy: off };
    },
  };

  // ------------------------------------------------------------------ lanzador
  W.launcher = {
    name: "Lanzador", icon: "🚀", w: 520, h: 230,
    defaults: {
      cols: 4, names: true, size: 64,
      items: [{ name: "Steam", cmd: "steam://open/games", color: "#1B2838", icon: "S" }, { name: "Discord", cmd: "discord://", color: "#5865F2", icon: "D" },
        { name: "Firefox", cmd: "firefox", color: "#E66000", icon: "F" }, { name: "Xbox", cmd: "xbox:", color: "#107C10", icon: "X" }],
    },
    schema: [{ k: "items", l: "Aplicaciones", t: "list" }, { k: "cols", l: "Columnas", t: "number", min: 1, max: 8, step: 1 },
      { k: "size", l: "Tamaño de icono", t: "number", min: 32, max: 120, step: 4 }, { k: "names", l: "Mostrar nombres", t: "bool" }],
    mount(body, p, api) {
      body.classList.add("w-launch");
      const g = el("div", { className: "grid" }); g.style.gridTemplateColumns = `repeat(${Math.max(1, p.cols | 0)}, auto)`; g.style.setProperty("--ts", p.size + "px");
      for (const it of p.items || []) {
        const sq = el("div", { className: "sq", textContent: (it.icon || it.name || "?").slice(0, 2) }); sq.style.background = it.color || "#335";
        const t = el("div", { className: "tile", title: it.name }, [sq, ...(p.names ? [el("span", { textContent: it.name })] : [])]);
        t.onclick = () => api.launch(it.cmd);
        g.append(t);
      }
      body.append(g);
      return {};
    },
  };

  // ------------------------------------------------------------------ música
  W.music = {
    name: "Música", icon: "🎵", w: 460, h: 230,
    defaults: { eq: true, controls: true },
    schema: [{ k: "eq", l: "Ecualizador", t: "bool" }, { k: "controls", l: "Botones", t: "bool" }],
    mount(body, p, api) {
      body.classList.add("w-music");
      const t1 = el("div", { className: "t1", textContent: "Nada en reproducción" }), t2 = el("div", { className: "t2" });
      body.append(el("div", { className: "np" }, [t1, t2]));
      let cv = null, cx = null;
      if (p.eq) { cv = el("canvas"); body.append(cv); cx = cv.getContext("2d"); }
      if (p.controls) {
        const b = (txt, k) => el("button", { textContent: txt, onclick: () => api.media(k), title: k });
        body.append(el("div", { className: "ctl" }, [b("⏮", "prev"), b("⏯", "playpause"), b("⏭", "next")]));
      }
      const np = d => { t1.textContent = d && d.title ? d.title : "Nada en reproducción"; t2.textContent = d && d.artist ? d.artist : ""; body.style.opacity = d && d.title && !d.playing ? .7 : 1; };
      np(api.last.nowplaying);
      let bands = new Array(32).fill(0);
      const draw = () => {
        if (!cv || api.paused() || !cv.clientWidth) return;
        const r = 1; if (cv.width !== cv.clientWidth * r) { cv.width = cv.clientWidth * r; cv.height = cv.clientHeight * r; }
        cx.clearRect(0, 0, cv.width, cv.height);
        const n = bands.length, bw = cv.width / n, acc = getComputedStyle(body.parentElement).getPropertyValue("--acc") || "#7cf";
        cx.fillStyle = acc;
        for (let i = 0; i < n; i++) { const h = Math.max(2, Math.min(1, bands[i]) * cv.height); cx.globalAlpha = .5 + bands[i] * .5; cx.fillRect(i * bw + bw * .15, cv.height - h, bw * .7, h); }
      };
      const offN = api.on("nowplaying", np), offA = api.on("audio", d => { bands = d.bands || bands; draw(); });
      return { destroy() { offN(); offA(); } };
    },
  };
})();
