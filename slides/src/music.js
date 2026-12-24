// Music, as the main show hears it (../src/show.js), cut down to one band for the whole slide: a track, or the
// microphone, its levels, its hits, how busy it is, and a tap of its sound for a recording.
window.LL = window.LL || {};

/* How the slide follows the music. Its band (lo..hi Hz) is the kick and the bass. A hit: the band jumping above where
   it just was (by rise, from at least floor, gap seconds after the last). The pace (calm..busy) follows how loud the
   band has been these last seconds (feel) against its loudest this last minute (memory; hush: what counts as near
   silence), and how many hits a second it has (beats: as many as count as full). A surge: the band jumping up from a
   quieter stretch, at most every rest seconds. The autopilot's moves wait up to wait seconds for a hit; a hit harder
   than accent can bring a hand down on the glass. */
LL.GROOVE = { lo: 40, hi: 160, rise: .2, floor: .3, gap: .16, follow: .2, feel: 1.5, memory: 60, hush: .03, beats: 2, calm: .35, busy: 2, surge: .35, rest: 12, wait: .6, accent: .5 };

LL.createMusic = (set) => {
  const A = { name: '', levels: { bass: 0, mid: 0, high: 0, band: 0 }, groove: { hit: 0, pace: 1, surge: false, on: false } };
  const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const ctx = () => {
    if (!A.ctx) {
      A.ctx = new (window.AudioContext || window.webkitAudioContext)(); A.an = A.ctx.createAnalyser(); A.an.fftSize = 1024; A.an.smoothingTimeConstant = 0;
      A.an.minDecibels = -70; A.an.maxDecibels = -10; A.bins = new Uint8Array(A.an.frequencyBinCount);
      // The band: two band-passes in a row (steep sides), then a short window for its level (the last 5 ms).
      const P = LL.GROOVE, f0 = Math.sqrt(P.lo * P.hi), w = Math.log2(P.hi / P.lo), Q = Math.sqrt(Math.pow(2, w)) / (Math.pow(2, w) - 1) / 1.55;
      A.f = [0, 1].map(() => Object.assign(A.ctx.createBiquadFilter(), { type: 'bandpass' }));
      for (const f of A.f) { f.frequency.value = f0; f.Q.value = Q; }
      A.bandAn = A.ctx.createAnalyser(); A.bandAn.fftSize = 256; A.wave = new Float32Array(256); A.max = .05;
      A.f[0].connect(A.f[1]); A.f[1].connect(A.bandAn);
    }
    A.ctx.resume(); return A.ctx;
  };
  A.stop = () => {
    if (A.el) { A.el.pause(); URL.revokeObjectURL(A.el.src); A.el = null; }
    if (A.stream) { A.stream.getTracks().forEach((t) => t.stop()); A.stream = null; }
    if (A.src) { A.src.disconnect(); A.src = null; } try { A.an?.disconnect(); } catch {} A.name = '';
  };
  const wire = (src) => { A.src = src; src.connect(A.an); src.connect(A.f[0]); if (A.tapIn) src.connect(A.tapIn); };
  // How long what the analyser hears is held back before the show acts on it: until it would come out of the speakers.
  const lag = () => Math.max(0, (A.ctx?.outputLatency || A.ctx?.baseLatency || 0) - .03 + (set.offset || 0) / 1000);
  // For a recording: the music (or the microphone), held back as long as the show holds back what it hears, so the
  // sound stays in step with the light that moves to it.
  A.tap = () => {
    const c = ctx(); A.untap(); A.tapOut = c.createMediaStreamDestination(); A.tapIn = new DelayNode(c, { maxDelayTime: 1, delayTime: Math.min(1, lag()) });
    A.tapIn.connect(A.tapOut); A.src?.connect(A.tapIn); return A.tapOut.stream;
  };
  A.untap = () => { if (!A.tapIn) return; try { A.src?.disconnect(A.tapIn); } catch {} A.tapIn.disconnect(); A.tapOut.stream.getTracks().forEach((t) => t.stop()); A.tapIn = A.tapOut = null; };
  A.file = async (f) => { const c = ctx(); A.stop(); const el = new Audio(URL.createObjectURL(f)); el.loop = true; A.el = el; wire(c.createMediaElementSource(el)); A.an.connect(c.destination); A.name = f.name; await el.play(); };
  A.mic = async () => { const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); const c = ctx(); A.stop(); A.stream = st; wire(c.createMediaStreamSource(st)); A.name = 'Microphone'; };

  // Music reaches the analyser before it leaves the speakers: hold what it heard until it would be heard.
  const log = [];
  const delayed = (t, v) => { log.push([t, v]); const held = lag(); while (log.length > 2 && log[1][0] <= t - held) log.shift(); return log[0][1]; };
  const G = { avg: 0, feel: 0, fast: 0, slow: 0, ref: 0, rate: 0, last: -9, surged: -99, heard: null };
  let time = 0;
  // Each frame: the levels (0..1, against their own recent range), and the groove. Returns A.groove.
  A.listen = (dt) => {
    time += dt; const L = A.levels, out = A.groove; out.hit = 0; out.surge = false;
    if (!A.src) { L.bass = L.mid = L.high = L.band = 0; out.on = false; out.pace = 1; Object.assign(G, { avg: 0, feel: 0, fast: 0, slow: 0, ref: 0, rate: 0, heard: null }); log.length = 0; return out; }
    out.on = true;
    A.an.getByteFrequencyData(A.bins); const hz = A.ctx.sampleRate / A.an.fftSize;
    const band = (lo, hi) => { let s = 0, n = 0; for (let i = Math.max(1, (lo / hz) | 0); i <= hi / hz; i++) { s += A.bins[i]; n++; } return s / Math.max(1, n) / 255; };
    for (const [k, lo, hi] of [['bass', 40, 140], ['mid', 300, 2000], ['high', 4000, 10000]]) {
      const v = band(lo, hi); A['max' + k] = Math.max(.08, v, (A['max' + k] || .2) * Math.exp(-dt * .12)); A['min' + k] = Math.min(v, (A['min' + k] ?? v) + dt * .12);
      let n = Math.max(0, (v - A['min' + k]) / Math.max(.06, A['max' + k] - A['min' + k])); n *= n; L[k] += (n - L[k]) * (1 - Math.exp(-dt * (n > L[k] ? 30 : 9)));
    }
    A.bandAn.getFloatTimeDomainData(A.wave); let e = 0; for (const v of A.wave) e += v * v;
    const amp = Math.sqrt(e / 256) * 1.41; A.max = Math.max(.012, amp, A.max * Math.exp(-dt * .08));
    const [level, loud] = delayed(performance.now() / 1000, [Math.max(0, amp / A.max - .12) / .88, amp]);
    L.band = level;
    const P = LL.GROOVE, k = (tau) => 1 - Math.exp(-dt / tau), rise = level - G.avg;
    G.heard ??= time;   // music just started: that rise is not a surge
    if (rise > P.rise && level > P.floor && time - G.last > P.gap) { out.hit = Math.min(1, rise / .6); G.last = time; }
    G.avg += (level - G.avg) * k(P.follow);
    G.rate = G.rate * Math.exp(-dt / 2) + (out.hit ? .5 : 0);   // hits a second, over the last couple of seconds
    G.feel += (loud - G.feel) * k(P.feel); G.fast += (loud - G.fast) * k(.8); G.slow += (loud - G.slow) * k(8);
    G.ref = Math.max(P.hush, G.feel, G.ref * Math.exp(-dt / P.memory));
    // Busy when the band is near its loudest and full of hits; calm when it's gone quiet.
    const full = ease((G.feel / G.ref - .15) / .6), drive = .5 * full + .5 * Math.min(1, G.rate / P.beats);
    out.pace = P.calm + (P.busy - P.calm) * drive;
    if ((G.fast - G.slow) / G.ref > P.surge && time - G.surged > P.rest && time - G.heard > 4) { out.surge = true; G.surged = time; }
    return out;
  };
  return A;
};
