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
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      var go = function () {
        if (ctx.state !== 'running' || (hooked && hooked.has(video))) return;
        var src = ctx.createMediaElementSource(video);
        var gain = ctx.createGain();
        var sync = function () {
          gain.gain.value = video.muted ? 0 : video.volume * boost;
        };
        sync();
        syncs.push(sync);
        video.addEventListener('volumechange', sync);
        // Limitador: al amplificar evita que el sonido se rompa.
        var limit = ctx.createDynamicsCompressor();
        limit.threshold.value = -1;
        limit.knee.value = 0;
        limit.ratio.value = 20;
        limit.attack.value = 0.002;
        limit.release.value = 0.12;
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
