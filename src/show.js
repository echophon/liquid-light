// The performer: dye recipes, the hands that pour and squeeze, the glass, the beat, and the music.
window.LL = window.LL || {};

// Dyes are written as the colour white light becomes after passing through them, then kept as absorbance.
LL.DYES = [
  { id: 'magenta', name: 'Magenta', t: [1, .035, .42] }, { id: 'crimson', name: 'Crimson', t: [.9, .015, .05] },
  { id: 'orange', name: 'Orange', t: [1, .3, .012] }, { id: 'yellow', name: 'Yellow', t: [1, .82, .03] },
  { id: 'green', name: 'Emerald', t: [.04, .78, .22] }, { id: 'cyan', name: 'Cyan', t: [.015, .74, .95] },
  { id: 'blue', name: 'Ultramarine', t: [.03, .1, .9] }, { id: 'violet', name: 'Violet', t: [.4, .04, .86] },
];
LL.absorb = (id, amount = 1) => { const d = LL.DYES.find((x) => x.id === id); return d ? d.t.map((v) => -Math.log(v) * amount) : [.03, .02, .02]; };

// [dye, strength] lists: upper dish water and oils, lower dish water and oils.
LL.RECIPES = [
  { name: 'Ballroom', water: [['magenta', .8], ['crimson', .7], ['violet', .6]], oils: [['yellow', .9], ['orange', .9], ['cyan', .5]], lowWater: [['yellow', .7], ['orange', .6], ['magenta', .4]], lowOils: [['magenta', .8], ['cyan', .6], ['yellow', .4]], lamp: [[1, .95, .84], [1, .62, .8], [1, .85, .45]], tablet: .15 },
  { name: 'Deep reef', water: [['blue', .75], ['cyan', .8], ['green', .5]], oils: [['cyan', .35], ['violet', .7], ['yellow', .5]], lowWater: [['cyan', .5], ['blue', .4], ['violet', .4]], lowOils: [['green', .5], ['magenta', .45], ['cyan', .7]], lamp: [[.94, .98, 1], [.5, .9, 1], [.85, .7, 1]], tablet: .3 },
  { name: 'Ember', water: [['crimson', .8], ['orange', .8], ['crimson', .45]], oils: [['yellow', .7], ['orange', .35], ['crimson', 1.1]], lowWater: [['orange', .5], ['yellow', .7], ['magenta', .35]], lowOils: [['crimson', .6], ['yellow', .5], ['violet', .4]], lamp: [[1, .92, .78], [1, .75, .45], [1, .6, .55]], tablet: .1 },
  { name: 'Acid garden', water: [['green', .7], ['yellow', .9], ['cyan', .6]], oils: [['magenta', .8], ['yellow', .5], ['violet', .7]], lowWater: [['yellow', .8], ['green', .4], ['yellow', .3]], lowOils: [['cyan', .5], ['magenta', .35], ['orange', .5]], lamp: [[1, .98, .9], [.8, 1, .55], [1, .7, .95]], tablet: .25 },
  { name: 'Blue hour', water: [['violet', .7], ['blue', .7], ['magenta', .7]], oils: [['orange', .55], ['magenta', .4], ['cyan', .5]], lowWater: [['magenta', .4], ['violet', .35], ['cyan', .4]], lowOils: [['blue', .5], ['orange', .4], ['violet', .5]], lamp: [[1, .95, .95], [.75, .7, 1], [1, .65, .75]], tablet: .35 },
  { name: 'Ink and clear', water: [['none', 1], ['blue', .25], ['none', 1]], oils: [['blue', 1.25], ['violet', 1.1], ['crimson', .9]], lowWater: [['none', 1], ['cyan', .15], ['none', 1]], lowOils: [['cyan', .5], ['blue', .5], ['magenta', .4]], lamp: [[1, .97, .92], [1, .9, .85], [.9, .95, 1]], tablet: 0 },
];

LL.DEFAULTS = {
  recipe: 'Ballroom', auto: true, energy: .55, offset: 0, squeeze: .55, speaker: .6, spinTop: 1.2, spinMiddle: .45, spinBottom: -.7, curveTop: .5, curveMiddle: .5, curveBottom: .5, heat: .6, tension: .4, thick: .3,
  oilThick: .3, dye: 1.15, lens: .6, brightness: 1, tablet: .15, feedback: 0, zoom: 1.2, size: .5, grain: .4, detail: 'auto',
};

/* The clock glass is a rigid curved lid floating on a thin film. Its gap is g(q) = h + curve*|q|^2 + a.q (q from the centre).
   A squeeze film resists closing with a force that grows as the gap shrinks, so a press lands fast and then cushions,
   and the lid lifts back slowly. K: the film's spring back to rest; c: its viscous damping; Kt, kT, ct: the same for tipping. */
LL.GLASS = { K: 2.4, c: .2, Kt: 5, kT: 24, ct: .4, curve: 3, min: .22, max: 1.8, couple: .8, hand: 22, handTilt: 40, reach: .485 };
/* A big speaker under the platter. Its cone shakes the glass in one of a drum's standing waves (the rim stays still), and
   the bass note picks which: [m, zero of J_m, frequency over the lowest]. In a Hele-Shaw cell any change of gap pushes
   liquid out of where it closes and draws it into where it opens, so each kick moves the whole dish at once, in that
   shape. Loud bass also raises Faraday ripples, which bend the projected light. */
LL.SPEAKER = {
  modes: [[0, 2.405, 1], [1, 3.832, 1.593], [2, 5.136, 2.136], [0, 5.520, 2.295], [3, 6.380, 2.653], [1, 7.016, 2.917]],
  low: 40, depth: .34, lid: .3, response: 95, ripple: .32,
};

LL.createShow = (E, set) => {
  const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
  const pick = (a) => a[(Math.random() * a.length) | 0];
  const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  // Wall time, for matching what the analyser heard to when it is played. Tests can swap in their own clock.
  const now = () => S.wallClock ? S.wallClock() : performance.now() / 1000;
  const S = { time: 0, hands: [], rims: [], user: new Map(), levels: { bass: 0, mid: 0, high: 0 }, clock: {} };
  const recipe = () => LL.RECIPES.find((r) => r.name === set.recipe) || LL.RECIPES[0];
  const mix = (l) => l.map(([id, a]) => LL.absorb(id, a));
  S.recipe = recipe;
  // Each dish's water and oils. The middle dish borrows from the other two, turned a step so it isn't a copy.
  const turn = (l, k, a) => l.map((_, i) => { const [id, s] = l[(i + k) % l.length]; return [id, s * a]; });
  const palette = (d) => { const r = recipe(); return d === E.top ? { water: r.water, oils: r.oils } : d === E.bottom ? { water: r.lowWater, oils: r.lowOils } : { water: r.midWater || turn(r.lowWater, 1, .8), oils: r.midOils || turn(r.oils, 2, .85) }; };
  const SPIN = ['spinTop', 'spinMiddle', 'spinBottom'], CURVE = ['curveTop', 'curveMiddle', 'curveBottom'];

  S.freshPlate = () => {
    const r = recipe();
    E.dishes.forEach((d, i) => { const p = palette(d); d.seed({ seed: rnd(90), scale: [rnd(3, 4.4), rnd(2.4, 3.4), rnd(1.9, 2.6)][i], oil: .5, water: mix(p.water), oils: mix(p.oils) }); });
    S.applyRecipe();
  };
  S.applyRecipe = () => { for (const d of E.dishes) d.base = LL.absorb(...palette(d).water[0]); };
  S.drain = () => { S.draining = 2; S.hands = []; S.rims = []; };

  /* ----- one continuous hand movement: pour, drop, spatter or stir ----- */
  const apply = (dish, tool, a, b, o) => {
    const p = { x0: a[0], y0: a[1], x: b[0], y: b[1], r: o.r, seed: o.seed, color: o.color || [0, 0, 0], amount: 1, type: 0 };
    const push = (rate, r = o.r * 1.1) => dish.presses.push({ x: b[0], y: b[1], r, rate });
    if (tool === 'dye') { p.amount = .3; dish.pours.push(p); push(1.2); }
    else if (tool === 'oil') {
      p.type = 1; dish.pours.push(p); push(3.2);
      if (Math.random() < .08) dish.sprays.push({ x: b[0], y: b[1], r: o.r * .8, n: 6 + rnd(10), kind: 1, rmin: .0009, rmax: .0022, rate: .12 });   // water caught under the pour
    } else if (tool === 'spatter') {
      // A few big drops land on the grid, where surface tension can hold them. Everything smaller is a particle:
      // radii are in dish widths (.0055 is about eight texels at the top detail), so every detail level looks alike.
      p.type = 4; p.r *= 2.4; dish.pours.push(p);
      // Spatter dissolves slowly (most of it lasts the better part of a minute); alcohol's beads go in seconds.
      dish.sprays.push({ x: b[0], y: b[1], r: o.r * 2.6, n: 70 + rnd(80), color: o.color, kind: 0, rmin: .0009, rmax: .0055, rate: .035 });
    } else if (tool === 'alcohol') {
      p.type = 2; p.amount = .95; p.r *= .75; dish.pours.push(p);
      dish.sprays.push({ x: b[0], y: b[1], r: o.r * 1.8, n: 25 + rnd(35), kind: 0, rmin: .0009, rmax: .0025, fromOil: true, rate: .3 });   // oil shattered into beads that soon dissolve
    } else if (tool === 'water') { p.type = 3; p.amount = .6; p.color = [.03, .02, .02]; dish.pours.push(p); push(2.4); }
    else if (tool === 'stir') dish.stirs.push({ x: b[0], y: b[1], vx: o.vx, vy: o.vy, r: o.r * 1.3, k: .5 });
  };

  const hand = (dish, tool, o = {}) => {
    const a = rnd(6.283), d = Math.sqrt(Math.random()) * .36;
    S.hands.push({ dish, tool, age: 0, life: 1, x: .5 + Math.cos(a) * d, y: .5 + Math.sin(a) * d, dir: rnd(6.283), turn: rnd(-2, 2), speed: rnd(.03, .16), r: .03, seed: rnd(99), ...o });
  };
  const every = (key, mean, fn, dt) => { S.clock[key] = (S.clock[key] ?? rnd(mean)) - dt; if (S.clock[key] <= 0) { S.clock[key] = mean * rnd(.5, 1.5); fn(); } };

  const LEVEL = .45;   // how much of a dish the autopilot likes to see covered in oil
  const perform = (dt) => {
    const e = .25 + set.energy * 1.7, q = dt * e;
    const dish = () => { const x = Math.random(); return x < .5 ? E.top : x < .75 ? E.middle : E.bottom; };
    const shade = (l) => { const [id, a] = pick(l); return LL.absorb(id, a * rnd(.7, 2.1)); };   // some drops thin, some nearly opaque
    const oils = (d) => shade(palette(d).oils), waters = (d) => shade(palette(d).water);
    every('dye', 1.1, () => { const d = dish(); hand(d, 'dye', { life: rnd(.3, 1.3), r: rnd(.025, .11), color: waters(d) }); }, q);
    const need = (d) => 1 + Math.max(-.8, (LEVEL - d.coverage) * 8);
    const neediest = () => E.dishes.reduce((a, d) => need(d) + rnd(-.6, .6) > need(a) ? d : a, E.top);
    every('oil', 3, () => { const d = neediest(); if (d.coverage < LEVEL + .1) hand(d, 'oil', { life: rnd(.2, .9), r: rnd(.018, .05), color: oils(d), speed: rnd(.02, .25) }); }, q * Math.max(...E.dishes.map(need)));
    every('water', 4.2, () => { const d = dish(); if (d.coverage > LEVEL - .06) hand(d, 'water', { life: rnd(.2, .6), r: rnd(.015, .035), speed: rnd(.1, .4) }); }, q);
    every('spatter', 1.7, () => { const d = dish(); hand(d, 'spatter', { life: .01, r: rnd(.02, .08), color: oils(d) }); }, q);
    every('alcohol', 3.2, () => { const n = 1 + (rnd(4) | 0), d = dish(), a = rnd(6.283), o = rnd(.3); for (let i = 0; i < n; i++) hand(d, 'alcohol', { wait: i * rnd(.12, .3), life: .05, r: rnd(.02, .045), x: .5 + Math.cos(a) * o + rnd(-.1, .1), y: .5 + Math.sin(a) * o + rnd(-.1, .1) }); }, q);
    // The performer's hands on the rims: a press, sometimes rolled around the edge (the wobble), now and then a lift,
    // and once in a while both hands on opposite edges for an even squeeze.
    every('rim', 5, () => {
      const d = pick([E.top, E.top, E.middle, E.bottom]), th = rnd(6.283), life = rnd(.7, 2.6), roll = Math.random() < .45 ? rnd(-3, 3) : 0;
      const peak = Math.random() < .18 ? -rnd(.3, .6) : rnd(.35, .9);
      S.rims.push({ dish: d, th, roll, peak, age: 0, life });
      if (peak > 0 && Math.random() < .2) S.rims.push({ dish: d, th: th + Math.PI, roll, peak, age: 0, life });
    }, q);
    every('stir', 6, () => hand(dish(), 'stir', { life: rnd(.8, 2), r: rnd(.03, .07), speed: rnd(.12, .4), turn: rnd(-4, 4) }), q);
    // Keep the oil level steady, as a careful operator would. The engine applies this to big pools only.
    for (const d of E.dishes) d.bias = Math.max(-.02, Math.min(.02, (LEVEL - d.coverage) * .12));
    // The plain tint drifts through the recipe, so long shows never settle on one colour.
    const drift = (l, o) => { const x = S.time / 38 + o, i = Math.floor(x), f = ease((x - i) * 2 - .5), a = LL.absorb(...l[i % l.length]), b = LL.absorb(...l[(i + 1) % l.length]); return a.map((v, j) => v + (b[j] - v) * f); };
    E.dishes.forEach((d, i) => { d.base = drift(palette(d).water, i * .33); });
  };

  /* ----- music ----- */
  const A = {}; S.music = A;
  const ctx = () => {
    if (!A.ctx) {
      A.ctx = new (window.AudioContext || window.webkitAudioContext)(); A.an = A.ctx.createAnalyser(); A.an.fftSize = 1024; A.an.smoothingTimeConstant = 0;
      A.an.minDecibels = -70; A.an.maxDecibels = -10; A.bins = new Uint8Array(A.an.frequencyBinCount);
      // The speaker's own path: two low-passes (24 dB an octave above 150 Hz), then a long window for the bass note.
      A.lp = [0, 1].map(() => Object.assign(A.ctx.createBiquadFilter(), { type: 'lowpass' })); A.lp.forEach((f) => { f.frequency.value = 150; f.Q.value = .6; });
      A.lo = A.ctx.createAnalyser(); A.lo.fftSize = 4096; A.lo.smoothingTimeConstant = 0; A.lp[0].connect(A.lp[1]); A.lp[1].connect(A.lo);
      A.wave = new Float32Array(A.lo.fftSize); A.spec = new Float32Array(A.lo.frequencyBinCount);
    }
    A.ctx.resume(); return A.ctx;
  };
  A.stop = () => { if (A.el) { A.el.pause(); URL.revokeObjectURL(A.el.src); A.el = null; } if (A.stream) { A.stream.getTracks().forEach((t) => t.stop()); A.stream = null; } if (A.src) { A.src.disconnect(); A.src = null; } try { A.an?.disconnect(); } catch {} A.name = ''; };
  A.file = async (f) => { const c = ctx(); A.stop(); const el = new Audio(URL.createObjectURL(f)); el.loop = true; A.el = el; A.src = c.createMediaElementSource(el); A.src.connect(A.an); A.src.connect(A.lp[0]); A.an.connect(c.destination); A.name = f.name; await el.play(); };
  A.mic = async () => { const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); const c = ctx(); A.stop(); A.stream = st; A.src = c.createMediaStreamSource(st); A.src.connect(A.an); A.src.connect(A.lp[0]); A.name = 'Microphone'; };

  const listen = (dt) => {
    const L = S.levels; if (!A.src) { L.bass = L.mid = L.high = 0; return false; }
    A.an.getByteFrequencyData(A.bins); const hz = A.ctx.sampleRate / A.an.fftSize;
    const band = (lo, hi) => { let s = 0, n = 0; for (let i = Math.max(1, (lo / hz) | 0); i <= hi / hz; i++) { s += A.bins[i]; n++; } return s / Math.max(1, n) / 255; };
    for (const [k, lo, hi] of [['bass', 40, 140], ['mid', 300, 2000], ['high', 4000, 10000]]) {
      const v = band(lo, hi); A['max' + k] = Math.max(.08, v, (A['max' + k] || .2) * Math.exp(-dt * .12)); A['min' + k] = Math.min(v, (A['min' + k] ?? v) + dt * .12);
      let n = Math.max(0, (v - A['min' + k]) / Math.max(.06, A['max' + k] - A['min' + k])); n *= n; L[k] += (n - L[k]) * (1 - Math.exp(-dt * (n > L[k] ? 30 : 9)));
    }
    if (L.high > .8 && set.auto) every('hat', .5, () => hand(pick([E.top, E.top, E.middle, E.bottom]), Math.random() < .5 ? 'alcohol' : 'spatter', { life: .04, r: rnd(.015, .035), color: LL.absorb(...pick(recipe().oils)) }), dt);
    return true;
  };

  /* ----- the speaker ----- */
  // What it plays: the music's bass, as a level 0..1 and its note. With no music it stays still.
  const hear = (dt) => {
    A.lo.getFloatTimeDomainData(A.wave); A.lo.getFloatFrequencyData(A.spec);
    let e = 0; for (let i = A.wave.length - 256; i < A.wave.length; i++) e += A.wave[i] * A.wave[i];   // the last 5 ms
    const amp = Math.sqrt(e / 256) * 1.41; A.bassMax = Math.max(.02, amp, (A.bassMax || .1) * Math.exp(-dt * .08));
    const level = Math.max(0, amp / A.bassMax - .12) / .88;
    const hz = A.ctx.sampleRate / A.lo.fftSize; let bi = 0, bv = -1e9;
    for (let i = Math.ceil(28 / hz); i <= 170 / hz; i++) if (A.spec[i] > bv) { bv = A.spec[i]; bi = i; }
    const a = A.spec[bi - 1], c = A.spec[bi + 1], den = a - 2 * bv + c, off = den < 0 ? Math.max(-.5, Math.min(.5, .5 * (a - c) / den)) : 0;
    return [level, (bi + off) * hz];
  };
  // Music reaches the analyser before it leaves the speakers: hold what it heard until it would be heard.
  const heardLog = [];
  const delayed = (t, v) => {
    heardLog.push([t, ...v]); const lag = Math.max(0, (A.ctx?.outputLatency || A.ctx?.baseLatency || 0) - .03 + set.offset / 1000);
    while (heardLog.length > 2 && heardLog[1][0] <= t - lag) heardLog.shift();
    return heardLog[0].slice(1);
  };
  S.spk = { x: 0, v: 0, rate: 0, pitch: 50, ripple: 0, rphase: 0, psi: 0 };
  const speaker = (dt, hearing, wall) => {
    const K = S.spk, P = LL.SPEAKER;
    let [level, pitch] = hearing ? delayed(wall, hear(dt)) : [0, K.pitch];
    if (!hearing) heardLog.length = 0;
    S.levels.speaker = level;
    // The cone and the glass on it: a stiff, well-damped spring, so a kick lands within a frame.
    const w = P.response, x0 = K.x, n = 8;
    for (let k = 0; k < n; k++) { const s = dt / n; K.v += (w * w * (level - K.x) - 1.7 * w * K.v) * s; K.x += K.v * s; }
    K.rate = (K.x - x0) / dt;
    if (level > .08) K.pitch += (pitch - K.pitch) * (1 - Math.exp(-dt * 14));
    K.ripple += (Math.max(0, level - .35) / .65 - K.ripple) * (1 - Math.exp(-dt * (level > K.ripple ? 25 : 5)));
    K.rphase += dt * (2.5 + 5 * ((K.pitch * .37) % 1)); K.psi += dt * .04;
    // Pick the drum shape for the note: crossfade the two nearest on a log scale.
    const r = Math.log(Math.max(1, K.pitch / P.low)), M = P.modes; let j = 0;
    while (j < M.length - 2 && Math.log(M[j + 1][2]) < r) j++;
    const f = Math.max(0, Math.min(1, (r - Math.log(M[j][2])) / (Math.log(M[j + 1][2]) - Math.log(M[j][2]))));
    const sm = f * f * (3 - 2 * f), amp = set.speaker * P.depth;
    for (const [d, scale] of [[E.bottom, 1], [E.middle, .85], [E.top, .7]])
      d.speaker = [-K.x * amp * scale, -K.rate * amp * scale, K.psi - d.angle, 0, M[j][0], M[j][1], 1 - sm, 0, M[j + 1][0], M[j + 1][1], sm, 0];
  };

  /* ----- the glass lid on each dish ----- */
  // F, Tq: forces on the glass. hand: where hands on its rim are holding it ({ h, a }), pulled toward by a firm spring;
  // the film still decides how fast it can get there. Returns the total force and torque, which the film passes down.
  const glassStep = (d, F, Tq, dt, slow, hand) => {
    const G = LL.GLASS, g = d.glass, n = 4, h0 = g.h, a0 = [...g.a], out = { F: 0, T: [0, 0] }, cv = d.curve ?? G.curve, R = G.reach;
    // The film is as stiff as it is thin, and a tipped glass is thinnest toward the pressed side: the low point of
    // h + curve*|q|^2 + a.q walks out from the middle as the glass tips, and stops at the rim.
    const thinnest = () => { const A = Math.hypot(g.a[0], g.a[1]); return Math.max(.1, cv > 0 && A / (2 * cv) < R ? g.h - A * A / (4 * cv) : g.h + cv * R * R - A * R); };
    for (let k = 0; k < n; k++) {
      const s = dt / n, gm = thinnest(), w = gm * gm;
      const Fh = hand ? G.hand * (g.h - hand.h) : 0, Th = hand ? [0, 1].map((j) => -G.handTilt * (hand.a[j] - g.a[j]) / G.kT) : [0, 0];
      g.h = Math.max(G.min, Math.min(G.max, g.h + (G.K * (1 - g.h) - F - Fh) * w / (G.c * slow) * s));
      for (let j = 0; j < 2; j++) g.a[j] = Math.max(-1.5, Math.min(1.5, g.a[j] + (-G.Kt * g.a[j] - G.kT * (Tq[j] + Th[j])) * w / (G.ct * slow) * s));
      out.F += (F + Fh) / n; out.T[0] += (Tq[0] + Th[0]) / n; out.T[1] += (Tq[1] + Th[1]) / n;
    }
    g.dh = (g.h - h0) / dt; g.da = [(g.a[0] - a0[0]) / dt, (g.a[1] - a0[1]) / dt];
    return out;
  };

  /* ----- main update, once per frame, before the solver ----- */
  S.update = (dt) => {
    S.time += dt; const t = S.time, hearing = listen(dt), top = E.top, mid = E.middle, bot = E.bottom, wall = now();
    for (const d of E.dishes) { d.presses = []; d.pours = []; d.stirs = []; d.sprays = []; d.bias = 0; d.fade = 0; if (S.draining > 0) { d.bias = -.55; d.fade = 2.2; d.base = [.03, .02, .02]; } }
    if (S.draining > 0) S.draining -= dt;

    // Turntables have weight: they ease to speed unless a hand is on them.
    E.dishes.forEach((d, i) => {
      d.curve = Math.max(0, Math.min(1, set[CURVE[i]] ?? .5)) * 6;   // a clock glass's sag: 0 is flat, 3 the usual
      const rpm = set[SPIN[i]] ?? 0, want = rpm * 6.2832 / 60 * (hearing ? .7 + S.levels.mid * .9 : 1);
      if (d.held) d.omega += (d.handOmega - d.omega) * (1 - Math.exp(-dt * 25)); else d.omega += (want - d.omega) * (1 - Math.exp(-dt * 1.6));
      d.angle += d.omega * dt;
    });

    // Forces on the glass: the beat, and your own presses. Each is a force at a point, so it also tips the lid.
    const force = { top: { F: 0, T: [0, 0] }, middle: { F: 0, T: [0, 0] }, bottom: { F: 0, T: [0, 0] } };
    const press = (key, F, x, y) => { const f = force[key]; f.F += F; f.T[0] += F * (x - .5); f.T[1] += F * (y - .5); };
    speaker(dt, hearing, wall);
    const K = S.spk, lid = set.speaker * K.x * LL.SPEAKER.lid;   // the lid rides the cone a little too
    if (lid > 0) { press('bottom', lid, .5, .5); press('middle', lid * .7, .5, .5); press('top', lid * .5, .5, .5); }
    // Hands on the glass rims, as a performer squeezes. Each holds a point on a glass's edge (an angle on the projection,
    // so the dish turns under a still hand) and pushes it down (depth > 0) or lifts it (< 0). The glass tips, pivoting
    // near the far edge, so liquid is squeezed out from under the pressed side, and the dish tips with it (and whatever
    // rests on it), so its liquids run downhill. Two hands on opposite edges squeeze evenly.
    const ORDER = [top, mid, bot], hold = ORDER.map(() => ({ n: 0, dh: 0, a: [0, 0] })), lean = ORDER.map(() => [0, 0]);
    const rim = (d, th, depth) => {
      const i = ORDER.indexOf(d), D = depth * (1.2 + set.squeeze * 1.6), e = th - d.angle, H = hold[i];
      H.n++; H.dh -= .45 * D; H.a[0] -= 1.13 * D * Math.cos(e); H.a[1] -= 1.13 * D * Math.sin(e);
      for (let j = 0; j <= i; j++) { const ej = th - ORDER[j].angle; lean[j][0] -= Math.cos(ej) * depth * .9; lean[j][1] -= Math.sin(ej) * depth * .9; }
    };
    const view = E.view(set.zoom);
    for (const u of S.user.values()) if (u.tool === 'squeeze') {
      const x = (u.sx - .5) * view[0], y = (.5 - u.sy) * view[1], r = Math.hypot(x, y) / u.dish.scale;
      if (u.r0 === undefined) { u.r0 = r; u.press = 0; }
      u.press += (1 - u.press) * (1 - Math.exp(-dt * 12));   // the hand settles onto the rim
      // Holding presses; dragging toward the middle presses harder, dragging outward (there is less room that way) lifts.
      const drag = (u.r0 - r) / LL.GLASS.reach;
      u.edge = Math.atan2(y, x); u.depth = Math.max(-1, Math.min(1, .72 * u.press + drag * (drag > 0 ? 2.2 : 3.6)));
      rim(u.dish, u.edge, u.depth);
    }
    S.rims = S.rims.filter((h) => {
      h.age += dt; h.th += h.roll * dt;
      const env = ease(h.age / .2) * ease((h.life - h.age) / .4); rim(h.dish, h.th, h.peak * env);
      return h.age < h.life;
    });

    // Each glass rests in the liquid of the dish below: pressing it presses that film too, down the stack. Torques are
    // turned into the next dish's frame, since the dishes spin at different speeds.
    const c = LL.GLASS.couple; let carry = null;
    [[top, force.top, 1], [mid, force.middle, 1.3], [bot, force.bottom, 1.6]].forEach(([d, f, slow], i) => {
      let F = f.F, Tq = [...f.T];
      if (carry) { const r = carry.angle - d.angle, cs = Math.cos(r), sn = Math.sin(r); F += carry.F * c; Tq[0] += (cs * carry.T[0] - sn * carry.T[1]) * c; Tq[1] += (sn * carry.T[0] + cs * carry.T[1]) * c; }
      const H = hold[i], out = glassStep(d, F, Tq, dt, slow, H.n ? { h: 1 + H.dh, a: H.a } : null);
      carry = { ...out, angle: d.angle };
    });

    const sway = set.auto ? set.energy : 0;
    top.tilt = [Math.sin(t * .37) * .5 * sway + lean[0][0], Math.cos(t * .29) * .5 * sway + lean[0][1]];
    mid.tilt = [Math.sin(t * .27 + 1) * .45 * sway + lean[1][0], Math.cos(t * .33 + 2) * .45 * sway + lean[1][1]];
    bot.tilt = [Math.cos(t * .23) * .4 * sway + lean[2][0], Math.sin(t * .31) * .4 * sway + lean[2][1]];

    if (set.auto && !(S.draining > 0)) perform(dt);
    S.hands = S.hands.filter((h) => {
      if (h.wait > 0) { h.wait -= dt; return true; }
      const a = [h.x, h.y]; h.dir += h.turn * dt; const vx = Math.cos(h.dir) * h.speed, vy = Math.sin(h.dir) * h.speed; h.x += vx * dt; h.y += vy * dt;
      if (Math.hypot(h.x - .5, h.y - .5) > .45) return false;
      const swell = h.life > .15 ? Math.min(1, .35 + h.age / h.life * 1.4) : 1;
      apply(h.dish, h.tool, a, [h.x, h.y], { r: h.r * swell, color: h.color, seed: h.seed, vx, vy }); h.age += dt; return h.age < h.life;
    });

    // Your own hands, one per pointer.
    for (const u of S.user.values()) {
      const r = .012 + set.size * set.size * .085, to = E.toDish(u.dish, u.sx, u.sy, set.zoom, [0, 0]), from = u.last || to; u.last = to; u.age = (u.age || 0) + dt;
      const vx = (to[0] - from[0]) / dt, vy = (to[1] - from[1]) / dt; u.vx = (u.vx || 0) * .6 + vx * .4; u.vy = (u.vy || 0) * .6 + vy * .4;
      if (u.tool === 'squeeze') { /* a hand on the rim: handled with the glass, above */ }
      else if (u.tool === 'alcohol') { u.drip = (u.drip ?? 0) - dt - Math.hypot(vx, vy) * dt * 4; if (u.drip <= 0) { u.drip = .16; u.seed = rnd(99); apply(u.dish, 'alcohol', to, to, { r: r * rnd(.7, 1.15), seed: u.seed }); } }
      else if (u.tool === 'spatter') { u.drip = (u.drip ?? 0) - dt - Math.hypot(vx, vy) * dt * 5; if (u.drip <= 0) { u.drip = .22; apply(u.dish, 'spatter', to, to, { r, seed: rnd(99), color: u.color }); } }
      else apply(u.dish, u.tool, from, to, { r: r * (u.tool === 'stir' ? 1.4 : Math.min(1, .45 + u.age * 1.2)), seed: u.seed, color: u.color, vx: u.vx, vy: u.vy });
    }
  };
  S.letGo = (id) => S.user.delete(id);   // the glass lifts back by itself: that slow return is where the fingers grow

  S.physics = () => ({
    sigma: .00004 * Math.pow(22, set.tension), visc: .00002 + .0005 * set.thick * set.thick, drag: .5 + 3.5 * set.thick, heat: .012 + .12 * set.heat * set.heat,
    swirl: .5 * (1 - set.thick), marangoni: .0011, evap: .85, fade: set.auto ? .012 : .002, gravity: .35, oilVisc: 1 + 3 * set.oilThick, curve: LL.GLASS.curve,
  });
  S.optics = () => {
    const r = recipe(), K = S.spk; return { ripple: [K.ripple * set.speaker * LL.SPEAKER.ripple, 2 * Math.PI / (.036 * Math.pow(50 / Math.max(20, K.pitch), 2 / 3)), K.rphase, 0], zoom: set.zoom, pan: [0, 0], lens: set.lens, density: set.dye, feedback: set.feedback * .93, gain: 1.5, lamp: r.lamp, tablet: set.tablet, brightness: set.brightness * (1 + S.levels.bass * .1), grain: set.grain * .09, bloom: .32, curve: LL.GLASS.curve };
  };
  return S;
};
