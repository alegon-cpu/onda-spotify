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

  // Sin bucles fijos: se vigila solo la clase del reproductor (cambia al empezar o acabar un anuncio
  // o un vídeo). Mientras hay anuncio se mira cada 0,5 s por si aparece el botón de saltar.
  var adTimer = 0;
  function onPlayerChange() {
    var player = document.querySelector('.html5-video-player');
    var ad = !!player && player.classList.contains('ad-showing');
    if (ad) {
      skipAd();
      if (!adTimer) adTimer = setInterval(onPlayerChange, 500);
    } else if (adTimer) {
      clearInterval(adTimer);
      adTimer = 0;
    }
    applyQuality();
  }
  function watchPlayer() {
    var player = document.querySelector('.html5-video-player');
    if (!player) return void setTimeout(watchPlayer, 500);
    new MutationObserver(onPlayerChange).observe(player, { attributes: true, attributeFilter: ['class'] });
    onPlayerChange();
  }
  watchPlayer();

  // 2b) Calidad mínima cuando el vídeo no se ve (tapado por la portada o con la app en segundo
  // plano): Onda lo pide con postMessage. Ahorra datos, batería y CPU; el audio no cambia.
  var wantSmall = false;
  // La calidad se pide UNA vez por vídeo (y si cambia lo que se quiere). Antes se pedía en cada cambio
  // del reproductor: muchas canciones no tienen la calidad más baja, YouTube seguía en otra, se volvía a
  // pedir sin parar y cada petición recargaba un trozo: de ahí los cortes de un instante en el sonido.
  var qualityDone = '';
  function applyQuality() {
    var mp = document.getElementById('movie_player');
    if (!mp || typeof mp.setPlaybackQualityRange !== 'function') return;
    try {
      var data = mp.getVideoData ? mp.getVideoData() : null;
      var id = (data && data.video_id) || '';
      if (!id) return;
      var key = id + '|' + (wantSmall ? 's' : 'a');
      if (key === qualityDone) return;
      qualityDone = key;
      if (wantSmall) mp.setPlaybackQualityRange('tiny', 'tiny');
      else mp.setPlaybackQualityRange('auto', 'auto');
    } catch (e) {}
  }
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || d.onda !== 'quality') return;
    wantSmall = d.level === 'small';
    applyQuality();
  });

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
