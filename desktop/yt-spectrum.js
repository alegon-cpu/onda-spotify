// Gráfica de sonido real (solo app de PC): mide las frecuencias del vídeo de YouTube que suena
// y se las pasa a la ventana de Onda, que las dibuja. Si algo falla, Onda vuelve a la animación
// por ritmo, así que nunca deja la música sin sonido.
(function () {
  if (!/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(location.hostname)) return;
  if (window === window.top || window.__ondaSpectrum) return;
  window.__ondaSpectrum = true;

  var BINS = 64;
  var ctx = null;
  var analyser = null;
  var data = null;
  var hooked = typeof WeakSet === 'function' ? new WeakSet() : null;
  var timer = 0;
  // Volumen por encima del 100 % (Onda lo manda con postMessage): 1 = normal, 2 = 200 %.
  var boost = 1;
  var syncs = [];
  // Onda dice si hay alguna gráfica dibujándose; si no, no se mide (ahorra CPU)
  var want = true;
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.onda !== 'spectrum') return;
    want = !!e.data.want;
    if (want) start();
    else stop();
  });
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.onda !== 'boost') return;
    var v = Number(e.data.value);
    boost = isFinite(v) ? Math.min(2, Math.max(1, v)) : 1;
    for (var i = 0; i < syncs.length; i++) syncs[i]();
  });

  var normalize = true;
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.onda !== 'normalize') return;
    normalize = !!e.data.on;
    for (var i = 0; i < syncs.length; i++) syncs[i]();
  });
  // Ecualizador (graves y agudos, en dB): Onda lo manda con postMessage
  var eqBass = 0, eqTreble = 0, eqs = [];
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.onda !== 'eq') return;
    eqBass = Math.max(-12, Math.min(12, Number(e.data.bass) || 0));
    eqTreble = Math.max(-12, Math.min(12, Number(e.data.treble) || 0));
    for (var i = 0; i < eqs.length; i++) eqs[i]();
  });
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
    if (!video || (hooked && hooked.has(video))) return;
    try {
      // «playback»: búferes más grandes, para que el sonido no dé chasquidos con el PC ocupado
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
      var go = function () {
        if (ctx.state !== 'running' || (hooked && hooked.has(video))) return;
        // Una vez conectado, el sonido pasa por este AudioContext: solo se hace si está en marcha.
        var src = ctx.createMediaElementSource(video);
        analyser = analyser || ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.55;
        src.connect(analyser);
        // Chrome no aplica el volumen del vídeo al sonido que pasa por Web Audio: se copia aquí.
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
        src.connect(gain);
        // Ecualizador: graves (por debajo de ~150 Hz) y agudos (por encima de ~4 kHz)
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
        gain.connect(low);
        low.connect(high);
        // Limitador: al subir por encima del 100 % evita que el sonido se rompa (no cambia nada a volumen normal).
        var limit = ctx.createDynamicsCompressor();
        // Limitador suave: uno muy brusco (ataque de 2 ms) deforma los golpes y se oye como chispazos.
        limit.threshold.value = -3;
        limit.knee.value = 6;
        limit.ratio.value = 12;
        limit.attack.value = 0.006;
        limit.release.value = 0.25;
        high.connect(limit);
        limit.connect(ctx.destination);
        data = new Uint8Array(analyser.frequencyBinCount);
        if (hooked) hooked.add(video);
        start();
        // pregunta a Onda si hay alguna gráfica a la vista (si no, se para)
        try {
          window.parent.postMessage({ onda: 'spectrum-ready' }, '*');
        } catch (e) {}
      };
      if (ctx.state === 'running') go();
      else ctx.resume().then(go, function () {});
    } catch (e) {}
  }

  // Reparte los bins del FFT en BINS bandas con escala logarítmica (de ~40 Hz a ~16 kHz).
  function bands() {
    var out = new Array(BINS);
    var n = data.length;
    var nyq = ctx.sampleRate / 2;
    var lo = Math.log(40), hi = Math.log(16000);
    for (var b = 0; b < BINS; b++) {
      var f0 = Math.exp(lo + ((hi - lo) * b) / BINS);
      var f1 = Math.exp(lo + ((hi - lo) * (b + 1)) / BINS);
      var i0 = Math.max(0, Math.floor((f0 / nyq) * n));
      var i1 = Math.min(n - 1, Math.max(i0, Math.ceil((f1 / nyq) * n)));
      var peak = 0;
      for (var i = i0; i <= i1; i++) if (data[i] > peak) peak = data[i];
      out[b] = peak;
    }
    return out;
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = 0;
  }
  var video = null;
  function start() {
    if (timer || !want || !analyser) return;
    timer = setInterval(function () {
      var v = video && video.isConnected ? video : (video = document.querySelector('video'));
      if (!v || v.paused) return;
      analyser.getByteFrequencyData(data);
      try {
        window.parent.postMessage({ onda: 'spectrum', bands: bands() }, '*');
      } catch (e) {}
    }, 40); // 25 veces por segundo: de sobra para las barras (van a 20-30 fps)
  }

  document.addEventListener(
    'playing',
    function (e) {
      if (e.target && e.target.tagName === 'VIDEO') hook(e.target);
    },
    true,
  );
})();
