// P6 Menu: emulación mínima de la API web de Wallpaper Engine para los fondos HTML.
// Se inyecta al principio de cada página servida por wall:// y habla con la ventana principal por postMessage.
(() => {
  "use strict";
  if (window.__p6shim) return;
  window.__p6shim = true;
  const lists = { audio: [], status: [], props: [], thumb: [], playback: [], timeline: [] };
  const reg = k => cb => { if (typeof cb === "function") lists[k].push(cb); };
  window.wallpaperRegisterAudioListener = reg("audio");
  window.wallpaperRegisterMediaStatusListener = reg("status");
  window.wallpaperRegisterMediaPropertiesListener = reg("props");
  window.wallpaperRegisterMediaThumbnailListener = reg("thumb");
  window.wallpaperRegisterMediaPlaybackListener = reg("playback");
  window.wallpaperRegisterMediaTimelineListener = reg("timeline");
  window.wallpaperRequestRandomFileForProperty = () => {};
  window.wallpaperPluginDefaults = window.wallpaperPluginDefaults || {};

  const L = () => window.wallpaperPropertyListener || {};
  const call = (name, arg) => { try { const f = L()[name]; if (typeof f === "function") f.call(L(), arg); } catch (e) { console.error(e); } };
  const each = (k, arg) => { for (const cb of lists[k]) { try { cb(arg); } catch (e) { console.error(e); } } };

  let props = null, paused = false, general = { fps: 30 };
  const flush = () => {
    call("applyGeneralProperties", general);
    if (props) call("applyUserProperties", props);
    if (paused) call("setPaused", true);
  };

  addEventListener("message", e => {
    const m = e.data;
    if (!m || typeof m !== "object" || !("p6" in m)) return;
    switch (m.p6) {
      case "audio": each("audio", m.data); break;
      case "props": props = Object.assign(props || {}, m.props); call("applyUserProperties", m.props); break;
      case "general": general = Object.assign(general, m.general); call("applyGeneralProperties", m.general); break;
      case "paused": paused = !!m.v; call("setPaused", paused); break;
      case "media": {
        const d = m.data || {};
        each("status", { enabled: !!d.title });
        each("props", { title: d.title || "", artist: d.artist || "", albumTitle: "", albumArtist: "", subTitle: "", genres: "", contentType: "" });
        each("playback", { state: d.playing ? 1 : 2 });
        break;
      }
      case "start": flush(); break;
    }
  });
  const ready = () => { try { parent.postMessage({ p6: "ready" }, "*"); } catch {} };
  if (document.readyState === "complete") ready(); else addEventListener("load", ready);
})();
