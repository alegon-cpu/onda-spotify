// Volumen por encima del 100 % en la app de Android (hasta 200 %). Va dentro del reproductor de
// YouTube: Onda le manda cuánto amplificar con postMessage. Solo se toca el sonido cuando se pide
// más del 100 %: hasta entonces el vídeo suena como siempre.
(function () {
  if (!/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(location.hostname)) return;
  if (window === window.top || window.__ondaBoost) return;
  window.__ondaBoost = true;

  var boost = 1;
  var ctx = null;
  var hooked = typeof WeakSet === 'function' ? new WeakSet() : null;
  var syncs = [];
  // Ecualizador (graves y agudos, en dB). Solo se pasa el sonido por aquí si se amplifica o se ecualiza.
  var eqBass = 0, eqTreble = 0, eqs = [];
  // Igualar volumen entre canciones (Onda lo manda con postMessage; viene encendido)
  var normalize = false;
  var needed = function () {
    return boost > 1 || eqBass !== 0 || eqTreble !== 0 || normalize;
  };
  // Igualar volumen: YouTube sabe cuánto más alta o baja suena cada canción que la media
  // (loudnessDb). Las fuertes se bajan hasta 12 dB y las flojas se suben hasta 6 dB (el limitador
  // evita que se rompa el sonido).
  function level(video) {
    if (!normalize) return 1;
    try {
      var mp = document.getElementById('movie_player');
      var pr = mp && mp.getPlayerResponse && mp.getPlayerResponse();
      var db = pr && pr.playerConfig && pr.playerConfig.audioConfig && pr.playerConfig.audioConfig.loudnessDb;
      if (typeof db !== 'number' || !isFinite(db)) return 1;
      var target = Math.pow(10, -Math.max(-6, Math.min(12, db)) / 20);
      // YouTube a veces ya baja el volumen del vídeo en las canciones fuertes: se descuenta
      var asked = mp.getVolume ? mp.getVolume() / 100 : 0;
      var applied = asked > 0.01 && video.volume > 0 ? Math.min(1, video.volume / asked) : 1;
      return Math.max(0.25, Math.min(2, target / applied));
    } catch (e) {
      return 1;
    }
  }
  // Al cambiar de canción: la nueva empieza muy baja y sube en algo menos de un segundo hasta su
  // nivel ya igualado. Así nunca llega de golpe una canción mucho más fuerte que la anterior.
  function steady(video, gain, base) {
    var settle = function () {
      gain.gain.setTargetAtTime(base(), ctx.currentTime, 0.25);
    };
    video.addEventListener('emptied', function () {
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setTargetAtTime(normalize ? 0.0001 : base(), ctx.currentTime, 0.01);
    });
    video.addEventListener('loadstart', function () {
      if (normalize) gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.01);
    });
    // el volumen medio de la canción nueva llega con ella: se mira al empezar y otra vez al rato
    video.addEventListener('playing', function () {
      setTimeout(settle, 120);
      setTimeout(settle, 1200);
    });
  }

  function hook(video) {
    if (!video || !needed() || (hooked && hooked.has(video))) return;
    try {
      // «playback»: búferes más grandes, para que el sonido no dé chasquidos si el móvil va justo
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
      var go = function () {
        if (ctx.state !== 'running' || (hooked && hooked.has(video))) return;
        var src = ctx.createMediaElementSource(video);
        var gain = ctx.createGain();
        var sync = function () {
          // cambio suave (50 ms): un salto de golpe suena como un clic
          gain.gain.setTargetAtTime(video.muted ? 0 : video.volume * boost * level(video), ctx.currentTime, 0.05);
        };
        sync();
        syncs.push(sync);
        video.addEventListener('volumechange', sync);
        steady(video, gain, function () {
          return video.muted ? 0 : video.volume * boost * level(video);
        });
        // Limitador: al amplificar evita que el sonido se rompa.
        var limit = ctx.createDynamicsCompressor();
        // Limitador suave: uno muy brusco (ataque de 2 ms) deforma los golpes y se oye como chispazos.
        limit.threshold.value = -3;
        limit.knee.value = 6;
        limit.ratio.value = 12;
        limit.attack.value = 0.006;
        limit.release.value = 0.25;
        var low = ctx.createBiquadFilter();
        low.type = 'lowshelf';
        low.frequency.value = 150;
        var high = ctx.createBiquadFilter();
        high.type = 'highshelf';
        high.frequency.value = 4000;
        var setEq = function () {
          low.gain.setTargetAtTime(eqBass, ctx.currentTime, 0.05);
          high.gain.setTargetAtTime(eqTreble, ctx.currentTime, 0.05);
        };
        setEq();
        eqs.push(setEq);
        src.connect(gain);
        gain.connect(low);
        low.connect(high);
        high.connect(limit);
        limit.connect(ctx.destination);
        if (hooked) hooked.add(video);
      };
      if (ctx.state === 'running') go();
      else ctx.resume().then(go, function () {});
    } catch (e) {}
  }

  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.onda !== 'eq') return;
    eqBass = Math.max(-12, Math.min(12, Number(e.data.bass) || 0));
    eqTreble = Math.max(-12, Math.min(12, Number(e.data.treble) || 0));
    for (var i = 0; i < eqs.length; i++) eqs[i]();
    var video = document.querySelector('video');
    if (video && !video.paused) hook(video);
  });

  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.onda !== 'normalize') return;
    normalize = !!e.data.on;
    for (var i = 0; i < syncs.length; i++) syncs[i]();
    var video = document.querySelector('video');
    if (video && !video.paused) hook(video);
  });

  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.onda !== 'boost') return;
    var v = Number(e.data.value);
    boost = isFinite(v) ? Math.min(2, Math.max(1, v)) : 1;
    for (var i = 0; i < syncs.length; i++) syncs[i]();
    var video = document.querySelector('video');
    if (video && !video.paused) hook(video);
  });

  document.addEventListener(
    'playing',
    function (e) {
      if (e.target && e.target.tagName === 'VIDEO') hook(e.target);
    },
    true,
  );
})();
