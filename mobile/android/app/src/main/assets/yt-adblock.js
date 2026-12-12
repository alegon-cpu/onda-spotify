// Quita los anuncios del reproductor de YouTube incrustado.
// Se inyecta al principio de cada página de youtube.com / youtube-nocookie.com
// (app de PC: preload de Electron; app de Android: addDocumentStartJavaScript).
(function () {
  if (!/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(location.hostname)) return;
  if (window.__ondaAdblock) return;
  window.__ondaAdblock = true;

  // 1) Borrar los datos de anuncios de la respuesta del reproductor antes de que los lea.
  var AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams', 'adBreakParams'];
  var NESTED = ['playerResponse', 'response', 'playerConfig', 'embedded_player_response', 'raw_player_response'];

  function prune(obj, depth) {
    if (!obj || typeof obj !== 'object' || depth > 4) return obj;
    for (var i = 0; i < AD_KEYS.length; i++) {
      if (AD_KEYS[i] in obj) {
        try {
          delete obj[AD_KEYS[i]];
        } catch (e) {}
      }
    }
    for (var j = 0; j < NESTED.length; j++) {
      var v = obj[NESTED[j]];
      if (v && typeof v === 'object') prune(v, depth + 1);
    }
    return obj;
  }

  var origParse = JSON.parse;
  JSON.parse = function () {
    return prune(origParse.apply(this, arguments), 0);
  };

  if (window.Response && Response.prototype.json) {
    var origJson = Response.prototype.json;
    Response.prototype.json = function () {
      return origJson.apply(this, arguments).then(function (r) {
        return prune(r, 0);
      });
    };
  }

  ['ytInitialPlayerResponse', 'ytPlayerResponse'].forEach(function (name) {
    var value;
    try {
      Object.defineProperty(window, name, {
        configurable: true,
        get: function () {
          return value;
        },
        set: function (v) {
          value = prune(v, 0);
        },
      });
    } catch (e) {}
  });

  // 2) Plan B: si aun así empieza un anuncio, silenciarlo y saltarlo.
  var SKIP = '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .videoAdUiSkipButton';
  function skipAd() {
    var player = document.querySelector('.html5-video-player');
    if (!player || !player.classList.contains('ad-showing')) return;
    var btn = document.querySelector(SKIP);
    if (btn) btn.click();
    var video = player.querySelector('video');
    if (video) {
      video.muted = true;
      if (isFinite(video.duration) && video.duration > 0) video.currentTime = video.duration;
      video.addEventListener(
        'playing',
        function unmute() {
          if (!player.classList.contains('ad-showing')) video.muted = false;
          else video.addEventListener('playing', unmute, { once: true });
        },
        { once: true },
      );
    }
  }
  setInterval(skipAd, 300);

  // 3) Ocultar huecos de anuncios que queden en pantalla.
  var css =
    '.ytp-ad-module, .ytp-ad-overlay-container, .ytp-ad-image-overlay, .ytp-ad-text-overlay,' +
    '.video-ads, .ytp-ad-player-overlay, .ytp-ad-player-overlay-layout { display: none !important; }';
  function addCss() {
    var s = document.createElement('style');
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  }
  if (document.documentElement) addCss();
  else document.addEventListener('DOMContentLoaded', addCss);
})();
