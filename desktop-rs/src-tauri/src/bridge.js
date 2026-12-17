// Puente con la app de PC: lo mismo que exponía la versión de Electron (window.ondaDesktop),
// más los botones de la ventana (minimizar, maximizar y cerrar), que ahora dibuja Onda.
(function () {
  if (window !== window.top || location.origin !== '__ORIGIN__') return;
  var core = function () {
    return window.__TAURI_INTERNALS__;
  };
  var inv = function (cmd, args) {
    try {
      return core().invoke(cmd, args || {});
    } catch (e) {
      return Promise.reject(e);
    }
  };
  // escucha un aviso de la app; devuelve una promesa con la función para dejar de escuchar
  var on = function (ev, cb) {
    try {
      return window.__TAURI__.event.listen(ev, function (e) {
        cb(e.payload);
      });
    } catch (e) {
      return Promise.resolve(function () {});
    }
  };
  var fn = function (cb) {
    return typeof cb === 'function';
  };
  window.ondaDesktop = Object.freeze({
    discord: true,
    rust: true,
    // Actualizar también la app: baja el instalador nuevo y Onda se reabre actualizada
    installUpdate: function (url, onProgress) {
      var off = on('onda:update-progress', function (pct) {
        if (fn(onProgress)) onProgress(Number(pct));
      });
      return inv('install_update', { url: String(url) }).finally(function () {
        off.then(function (f) {
          f();
        });
      });
    },
    setActivity: function (a) {
      void inv('set_activity', { a: a || null }).catch(function () {});
    },
    setNowPlaying: function (a) {
      void inv('set_now_playing', { a: a || null }).catch(function () {});
    },
    onMedia: function (cb) {
      if (fn(cb)) on('onda:media', function (c) {
        cb(String(c));
      });
    },
    setMini: function (v) {
      void inv('set_mini_cmd', { on: !!v }).catch(function () {});
    },
    onMini: function (cb) {
      if (fn(cb)) on('onda:mini', function (v) {
        cb(!!v);
      });
    },
    setCloseToTray: function (v) {
      void inv('set_close_to_tray', { on: !!v }).catch(function () {});
    },
    // Ventana minimizada u oculta: Onda deja de dibujar animaciones (la música sigue)
    onHidden: function (cb) {
      if (fn(cb)) on('onda:hidden', function (v) {
        cb(!!v);
      });
    },
    // Otra ventana delante (jugando, trabajando…): fuera animaciones de adorno
    onFocus: function (cb) {
      if (fn(cb)) on('onda:focused', function (v) {
        cb(!!v);
      });
    },
    // Botones de la ventana (la barra de título la dibuja Onda)
    win: Object.freeze({
      minimize: function () {
        void inv('win_minimize').catch(function () {});
      },
      toggleMaximize: function () {
        void inv('win_toggle_maximize').catch(function () {});
      },
      close: function () {
        void inv('win_close').catch(function () {});
      },
      onMaximized: function (cb) {
        if (!fn(cb)) return;
        on('onda:maximized', function (v) {
          cb(!!v);
        });
        inv('win_is_maximized').then(function (v) {
          cb(!!v);
        }, function () {});
      },
    }),
  });
})();
