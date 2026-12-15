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

  function hook(video) {
    if (!video || boost <= 1 || (hooked && hooked.has(video))) return;
    try {
      // «playback»: búferes más grandes, para que el sonido no dé chasquidos si el móvil va justo
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
      var go = function () {
        if (ctx.state !== 'running' || (hooked && hooked.has(video))) return;
        var src = ctx.createMediaElementSource(video);
        var gain = ctx.createGain();
        var sync = function () {
          // cambio suave (50 ms): un salto de golpe suena como un clic
          gain.gain.setTargetAtTime(video.muted ? 0 : video.volume * boost, ctx.currentTime, 0.05);
        };
        sync();
        syncs.push(sync);
        video.addEventListener('volumechange', sync);
        // Limitador: al amplificar evita que el sonido se rompa.
        var limit = ctx.createDynamicsCompressor();
        // Limitador suave: uno muy brusco (ataque de 2 ms) deforma los golpes y se oye como chispazos.
        limit.threshold.value = -3;
        limit.knee.value = 6;
        limit.ratio.value = 12;
        limit.attack.value = 0.006;
        limit.release.value = 0.25;
        src.connect(gain);
        gain.connect(limit);
        limit.connect(ctx.destination);
        if (hooked) hooked.add(video);
      };
      if (ctx.state === 'running') go();
      else ctx.resume().then(go, function () {});
    } catch (e) {}
  }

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
