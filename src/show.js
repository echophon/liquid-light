// The performer: dye recipes, the hands that pour and squeeze, the glass, the beat, and the music.
window.LL = window.LL || {};

// Dyes are written as the colour white light becomes after passing through them, then kept as absorbance. A thicker dose
// keeps only the light it absorbs least, so some change hue: rose runs from pink to red, honey from gold to red.
// glow: fluorescent, it gives off light of its own, most of it under the blacklight.
LL.DYES = [
  { id: 'magenta', name: 'Magenta', t: [1, .035, .42] }, { id: 'crimson', name: 'Crimson', t: [.9, .015, .05] },
  { id: 'orange', name: 'Orange', t: [1, .3, .012] }, { id: 'yellow', name: 'Yellow', t: [1, .82, .03] },
  { id: 'green', name: 'Emerald', t: [.04, .78, .22] }, { id: 'cyan', name: 'Cyan', t: [.015, .74, .95] },
  { id: 'blue', name: 'Ultramarine', t: [.03, .1, .9] }, { id: 'violet', name: 'Violet', t: [.4, .04, .86] },
  { id: 'rose', name: 'Rose', t: [.97, .3, .44] }, { id: 'honey', name: 'Honey', t: [.99, .72, .2] },
  { id: 'lime', name: 'Lime', t: [.6, .95, .05] }, { id: 'teal', name: 'Teal', t: [.1, .9, .78] },
  { id: 'plum', name: 'Plum', t: [.74, .1, .42] }, { id: 'smoke', name: 'Smoke', t: [.64, .62, .67] },
  { id: 'neongreen', name: 'Neon green', t: [.5, 1, .12], glow: 1 }, { id: 'neonpink', name: 'Neon pink', t: [1, .28, .62], glow: 1 },
  { id: 'neonblue', name: 'Neon blue', t: [.3, .62, 1], glow: 1 },
  { id: 'neonorange', name: 'Neon orange', t: [1, .2, .03], glow: 1 }, { id: 'neonaqua', name: 'Neon aqua', t: [.08, 1, .72], glow: 1 },
];
// Absorbance (rgb), then how much glows. An id that is no dye ('clear') leaves the liquid clear.
LL.absorb = (id, amount = 1) => { const d = LL.DYES.find((x) => x.id === id); return d ? [...d.t.map((v) => -Math.log(v) * amount), (d.glow || 0) * amount] : [0, 0, 0, 0]; };
LL.OIL_DYE = .8;   // how strongly tinted oil is dyed: it lies thick, so it needs far less than a drop in water

// The colour of one dye at unit strength, scaled so its strongest channel is 1: what a drop carries, per unit of dye.
LL.ink = (id) => { const a = LL.absorb(id, 1).slice(0, 3), m = Math.max(...a); return a.map((v) => v / m); };

/* Everything starts clear: water and mineral oil under a white lamp. All the colour comes from a few drops of
   concentrated, water-soluble dye. A kit is the bottles the performer reaches for (upper, middle and lower dish),
   and the lamp: a bulb (lamp[0]) and, for the LED tablet, two more colours. Some kits also tint the oil (oils, for the
   same three dishes; without it the oil is clear) or come with the blacklight on. */
LL.RECIPES = [
  { name: 'Primaries', dyes: [['yellow', 'blue', 'cyan'], ['magenta', 'yellow'], ['cyan', 'orange']], lamp: [[.93, .97, 1], [1, .8, .7], [.8, .9, 1]], tablet: 0 },
  { name: 'Ballroom', dyes: [['magenta', 'crimson', 'yellow', 'violet'], ['yellow', 'orange'], ['magenta', 'violet']], lamp: [[1, .95, .84], [1, .62, .8], [1, .85, .45]], tablet: .1 },
  { name: 'Deep reef', dyes: [['blue', 'cyan', 'green'], ['cyan', 'violet'], ['green', 'blue']], lamp: [[.94, .98, 1], [.5, .9, 1], [.85, .7, 1]], tablet: .2 },
  { name: 'Ember', dyes: [['crimson', 'orange', 'yellow'], ['yellow', 'orange'], ['crimson', 'violet']], lamp: [[1, .92, .78], [1, .75, .45], [1, .6, .55]], tablet: .05 },
  { name: 'Acid garden', dyes: [['green', 'yellow', 'magenta'], ['yellow', 'cyan'], ['magenta', 'green']], lamp: [[1, .98, .9], [.8, 1, .55], [1, .7, .95]], tablet: .15 },
  { name: 'Ink', dyes: [['blue', 'violet'], ['blue'], ['violet']], lamp: [[1, .97, .92], [1, .9, .85], [.9, .95, 1]], tablet: 0 },
  { name: 'Blue hour', dyes: [['violet', 'blue', 'magenta'], ['cyan', 'violet'], ['magenta', 'violet']], oils: [['orange', 'magenta', 'cyan'], ['rose', 'cyan'], ['blue', 'orange']], lamp: [[1, .95, .95], [.75, .7, 1], [1, .65, .75]], tablet: .1 },
  { name: 'Stained glass', dyes: [['blue', 'teal', 'plum'], ['yellow', 'lime'], ['cyan', 'rose']], oils: [['crimson', 'yellow', 'orange'], ['green', 'blue'], ['honey', 'rose']], lamp: [[1, .97, .9], [1, .85, .6], [.8, .9, 1]], tablet: 0 },
  { name: 'Blacklight', dyes: [['neongreen', 'neonpink', 'neonblue'], ['neonpink', 'violet'], ['neonblue', 'neongreen']], oils: [['clear', 'neonpink', 'neongreen'], ['clear'], ['neonblue', 'clear']], lamp: [[.93, .95, 1], [.7, .6, 1], [.5, .7, 1]], tablet: 0, blacklight: 1 },
  { name: 'Day-Glo', dyes: [['neonorange', 'neonpink', 'neonaqua'], ['neonorange', 'neongreen'], ['neonaqua', 'neonpink']], oils: [['neonaqua', 'clear', 'neonorange'], ['clear'], ['neonpink', 'clear']], lamp: [[1, .9, .95], [1, .6, .9], [.6, .8, 1]], tablet: 0, blacklight: .88 },
];
/* One drop of concentrated dye. mass: dye times area, so a drop mixed through a whole dish tints it to about 1
   (absorbance, strongest channel). A drop on water sinks and spreads as a dense disc with a lobed front: radius from
   r0 toward about `bloom` in `tau` seconds, its core dark until it thins. A drop on oil beads up instead, a dark bead
   of dyed water that bursts into the water when it touches it. */
LL.DROP = { core: 30, ring: 3, r0: .008, tau: [1.4, 3.6], bead: .0075 };
/* What one drop leaves behind, spread over a disc of radius R: a dark core, a saturated ring, and a denser front. In
   ink units, so the mass a drop adds to the dish is R^2 * MASS(core, ring). */
LL.dropMass = (R, core, ring) => Math.PI * R * R * (core * .16 + ring * 1.16);

LL.DEFAULTS = {
  recipe: 'Primaries', layers: 1, auto: false, scene: 1, offset: 0, squeeze: .55, speaker: .6, brightness: 1, tablet: 0, blacklight: 0, newton: .5, feedback: 0, zoom: 1.2, size: .5, grain: .4, detail: 'auto', picSize: .85,
};
// What each dish has its own of: the key is the name and the dish, as in tensionTop or lensBottom.
LL.SIDES = ['Top', 'Middle', 'Bottom'];
LL.PER_DISH = { spin: 0, curve: .5, heat: 0, tension: .5, thick: .3, oilThick: .3, dye: 1.15, lens: .35 };
for (const [k, v] of Object.entries(LL.PER_DISH)) for (const s of LL.SIDES) LL.DEFAULTS[k + s] = v;
/* How the autopilot works each dish: its pace (0 leaves the dish alone), how much oil it keeps on the plate, and how
   often it reaches for each tool, against its usual rate. The upper dish gets the most attention, as before. autoMusic:
   how closely it follows its dish's band of the music (see LL.GROOVE). */
LL.AUTO_DISH = { autoPace: .3, autoOil: .45, autoDye: 1, autoWater: 1, autoAlcohol: 1, autoStir: 1, autoSqueeze: 1, autoTilt: 1, autoMusic: .7 };
for (const [k, v] of Object.entries(LL.AUTO_DISH)) for (const s of LL.SIDES) LL.DEFAULTS[k + s] = k === 'autoPace' && s !== 'Top' ? .2 : v;
/* How the autopilot's hand presses a rim. attack, hold, release: seconds to come down, stay and let go, each drawn from its
   range (short ones as likely as long). wave: how far the pressure lets up while it holds, rate times a second.
   odds: how often it's chosen; beat: the same when it lands on a hit in the music, where a hand comes down quick. */
LL.TOUCH = {
  press: { odds: 3, beat: 5, attack: [.08, .35], hold: [0, .5], release: [1.2, 4] },                             // down quick, up slowly
  swell: { odds: 3, beat: 1, attack: [1.2, 3.5], hold: [0, .4], release: [.15, .5] },                            // builds, then lets go
  lean:  { odds: 3, beat: 1, attack: [1, 3], hold: [.2, 1.5], release: [1, 3.5] },                               // slow both ways
  hold:  { odds: 2, beat: 2, attack: [.2, 1.2], hold: [1.5, 4], release: [.5, 2.5], wave: [.2, .5], rate: [.15, .45] },   // stays, never quite still
  knead: { odds: 2, beat: 2, attack: [.12, .5], hold: [1.2, 3.5], release: [.3, 1.2], wave: [.65, 1], rate: [.5, 1.2] },   // works it, push after push
  tap:   { odds: 1, beat: 3, attack: [.05, .15], hold: [0, .15], release: [.2, .7] },
};
/* What each dish hears of the speaker: a band of the music (its centre in Hz, its width in octaves) and how hard that
   band shakes it. Like an EQ: the upper dish takes the kick, the middle the low mids, the lower the snap up top. */
LL.BANDS = { band: { Top: 70, Middle: 400, Bottom: 2500 }, bandWidth: 1.5, bandGain: 1, lo: 25, hi: 12000 };
for (const s of LL.SIDES) Object.assign(LL.DEFAULTS, { ['band' + s]: LL.BANDS.band[s], ['bandWidth' + s]: LL.BANDS.bandWidth, ['bandGain' + s]: LL.BANDS.bandGain });

/* The clock glass is a rigid curved lid floating on a thin film. Its gap is g(q) = h + curve*|q|^2 + a.q (q from the centre).
   A squeeze film resists closing with a force that grows as the gap shrinks, so a press lands fast and then cushions,
   and the lid lifts back slowly. K: the film's spring back to rest; c: its viscous damping; Kt, kT, ct: the same for tipping. */
LL.GLASS = { K: 2.4, c: .2, Kt: 5, kT: 24, ct: .4, curve: 3, min: .22, max: 1.8, couple: .8, hand: 22, handTilt: 40, reach: .485,
  // Tipping has inertia, so a glass let go rocks back to level. The film damps it, the more the thinner it is (a hard
  // press stays cushioned; on a deeper film the glass rocks a few times), and a fingertip on the rim damps it too.
  inertia: .03, film: .2, air: .03, finger: 1.5,
  // Sideways and around: friction at the fingertip drags the rim with the hand (mu, by how hard it presses). The glass
  // rests centred in the dish below (k, c: a soft, lightly damped spring), and a rocking curved glass rolls, so it sways
  // a little as it rocks (roll). Twisting turns the dish, and its turntable settles it back. slosh: how much the liquid
  // feels the glass's sideways acceleration (as it feels tilt).
  slide: { k: 48, c: 3.2, mu: 5, max: .05, roll: .014, twist: .3, inertia: .11, slosh: .3 },
  // What the moving glass does to the light: tipped, the liquid under it is a wedge, a prism that shifts the view of
  // everything beneath (wedge); the tipped lid also shifts the view of its own dish (lid).
  optics: { wedge: .012, lid: .005 } };
/* Tipping a dish: one side held down. Liquid can't pile up between two glasses, so only what is lighter or heavier than
   the rest moves: oil climbs (oil: how hard), dye runs down (dye), and clear water just makes way. rate: how fast the dish
   follows the hand, and levels out again; slide: how far the glass slips downhill; reach: how far out from the middle a
   hand tips it all the way. */
LL.TILT = { oil: 1.5, dye: .85, rate: 5, slide: .014, reach: .4 };
/* A big speaker under the platter. Its cone shakes the glass in one of a drum's standing waves (the rim stays still), and
   the bass note picks which: [m, zero of J_m, frequency over the lowest]. In a Hele-Shaw cell any change of gap pushes
   liquid out of where it closes and draws it into where it opens, so each kick moves the whole dish at once, in that
   shape. Loud bass also raises Faraday ripples, which bend the projected light. */
/* How the autopilot follows the music, each dish by its own band. A hit: the band jumping above where it just was.
   The pace (calm..busy, times the dish's Pace) follows how loud the band has been these last seconds (feel), against
   its loudest this last minute (memory; hush: what counts as near silence), and how many hits a second it has (beats:
   as many as count as full). Its moves wait for the next hit (up to wait seconds), strong hits press the rim, and a
   surge (the band jumping up from a quieter stretch) sets off a burst, at most every rest seconds. */
LL.GROOVE = { rise: .2, floor: .3, gap: .16, follow: .2, feel: 1.5, memory: 60, hush: .03, beats: 2, calm: .35, busy: 2, wait: .6, accent: .5, surge: .35, rest: 12 };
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
  const S = { time: 0, hands: [], rims: [], tips: [], blooms: [], user: new Map(), levels: { bass: 0, mid: 0, high: 0 }, clock: {} };
  const recipe = () => LL.RECIPES.find((r) => r.name === set.recipe) || LL.RECIPES[0];
  S.recipe = recipe;
  // The dye bottles the performer reaches for on each dish.
  const kit = (d) => recipe().dyes[Math.max(0, E.all.indexOf(d))];
  const oilKit = (d) => recipe().oils?.[Math.max(0, E.all.indexOf(d))] || ['clear'];   // and what it tints that dish's oil with
  const CLEAR = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const SPIN = ['spinTop', 'spinMiddle', 'spinBottom'], CURVE = ['curveTop', 'curveMiddle', 'curveBottom'];
  const per = (d, k) => set[k + LL.SIDES[E.all.indexOf(d)]] ?? LL.PER_DISH[k];   // one dish's own setting

  // oil: how much of it, as pools and droplets; 0 is a blank plate of water.
  S.freshPlate = (oil) => {
    // Clear water, and oil as the kit has it (most leave it clear): the rest of the colour comes later, a drop at a time.
    E.all.forEach((d, i) => { d.seed({ seed: rnd(90), scale: [rnd(3, 4.4), rnd(2.4, 3.4), rnd(1.9, 2.6)][i], oil, water: CLEAR, oils: CLEAR.map((_, j) => LL.absorb(oilKit(d)[j % oilKit(d).length], LL.OIL_DYE)) }); d.ink = null; });
    S.blooms = [];
    S.applyRecipe();
  };
  S.applyRecipe = () => { for (const d of E.all) d.base = [0, 0, 0]; };
  S.drain = () => { S.draining = 2; S.hands = []; S.rims = []; S.tips = []; S.blooms = []; for (const d of E.dishes) d.ink = null; };

  /* ----- drops of dye -----
     A drop that lands on water sinks and spreads across the bottom as a dense disc, its front lobed, its middle staying
     dark: the dye a drop leaves is revealed as the front passes, so it all ends where it began and the flow can carry
     it off meanwhile. On oil the same drop beads up: the engine sees the oil and makes a bead of dyed water instead. */
  const drop = (dish, x, y, ink, size = 1, delay = 0) => {
    if (!ink || Math.hypot(x - .5, y - .5) > .47) return;
    const K = LL.DROP, Rm = (.045 + .065 * Math.random()) * Math.sqrt(size), core = K.core * rnd(.8, 1.25), ring = K.ring * rnd(.7, 1.4);
    S.blooms.push({ dish, x, y, ink, t: -delay, R: 0, sent: 0, Rm, r0: Math.min(K.r0, Rm * .4) * Math.sqrt(size), tau: rnd(...K.tau) * (.5 + .5 * Math.sqrt(size)), core, ring,
      bead: Math.max(.004, K.bead * Math.sqrt(size)), seed: rnd(99), amp: rnd(.06, .22), size });
    dish.ink = (dish.ink || 0) + LL.dropMass(Rm, core, ring);
  };
  // Each frame, every bloom's front moves out; the engine adds the dye between the front it last painted and this one.
  // It takes SLOTS blooms a dish per frame. One that waits keeps the front it last painted (sent), so it loses nothing:
  // when its turn comes it paints all it grew meanwhile. Fresh landings go first, then whatever has most left to paint.
  const SLOTS = 24;
  const bloom = (dt) => {
    for (const d of E.dishes) d.blooms = [];
    const live = [];
    for (const b of S.blooms) {
      b.t += dt; if (b.t < 0) continue;
      b.done = b.t > b.tau * 5; b.R = b.done ? b.Rm * 1.35 : b.r0 + (b.Rm - b.r0) * (1 - Math.exp(-b.t / b.tau));
      if (b.R > b.sent) live.push(b);
    }
    const owed = (b) => (b.sent === 0 ? 9 : 0) + (b.R - b.sent) / b.Rm;
    live.sort((a, c) => owed(c) - owed(a));
    const used = new Map();
    for (const b of live) {
      const k = used.get(b.dish) || 0; if (k >= SLOTS) continue; used.set(b.dish, k + 1);
      const R0 = b.sent;
      // A drop's own volume nudges the liquid aside as it lands.
      if (R0 === 0 && b.dish.presses.length < 8) b.dish.presses.push({ x: b.x, y: b.y, r: Math.max(.012, b.Rm * .4), rate: 1.4 * b.size });
      b.dish.blooms.push({ x: b.x, y: b.y, R0, R1: b.R, Rm: b.Rm, core: b.core, ring: b.ring, seed: b.seed, ink: b.ink, amp: b.amp, bead: R0 === 0 ? b.bead : 0 });
      b.sent = b.R;
    }
    S.blooms = S.blooms.filter((b) => !(b.done && b.sent >= b.R));
  };
  S.drop = drop;

  /* ----- one continuous hand movement: pour, drop, spatter or stir ----- */
  const apply = (dish, tool, a, b, o) => {
    const p = { x0: a[0], y0: a[1], x: b[0], y: b[1], r: o.r, seed: o.seed, color: o.color || [0, 0, 0, 0], amount: 1, type: 0 };
    const push = (rate, r = o.r * 1.1) => dish.presses.push({ x: b[0], y: b[1], r, rate });
    if (tool === 'dye') drop(dish, b[0], b[1], o.ink, o.size ?? 1);
    else if (tool === 'oil') {
      p.type = 1; dish.pours.push(p); push(3.2);   // mineral oil: clear unless it comes tinted (o.color)
      if (Math.random() < .08) dish.sprays.push({ x: b[0], y: b[1], r: o.r * .8, n: 6 + rnd(10), kind: 1, rmin: .0009, rmax: .0022, rate: .12 });   // water caught under the pour
    } else if (tool === 'spatter') {
      // Dye flicked off a fingertip: a spray of small drops, thrown one way, each its own little bloom or bead.
      const n = 5 + rnd(9) | 0, th = o.dir ?? rnd(6.283);
      for (let i = 0; i < n; i++) {
        const along = rnd(-.4, 1) * o.r * 2.2, side = rnd(-1, 1) * o.r * .9;
        drop(dish, b[0] + Math.cos(th) * along - Math.sin(th) * side, b[1] + Math.sin(th) * along + Math.cos(th) * side, o.ink, rnd(.12, .45) ** 1.5, rnd(.6));
      }
    } else if (tool === 'alcohol') {
      p.type = 2; p.amount = .95; p.r *= .75; dish.pours.push(p);
      dish.sprays.push({ x: b[0], y: b[1], r: o.r * 1.8, n: 25 + rnd(35), kind: 0, rmin: .0009, rmax: .0025, fromOil: true, rate: .3 });   // oil shattered into beads that soon dissolve
    } else if (tool === 'mist') {
      // A spray bottle of clear water: a cloud of drops. On oil each sinks in as a clear bead, the finest as particles;
      // on water each lands as a spot of clear water in the dye. Each puff adds a little volume.
      p.type = 5; dish.pours.push(p); push(.6, o.r * .8);
      dish.sprays.push({ x: b[0], y: b[1], r: o.r, n: 30 + rnd(40), kind: 1, rmin: .0007, rmax: .002, rate: .08 });
      dish.ink = (dish.ink || 0) * .997;
    } else if (tool === 'water') { p.type = 3; p.amount = .6; p.color = [0, 0, 0]; dish.pours.push(p); push(2.4); dish.ink = (dish.ink || 0) * .985; }   // clear water thins the dye
    else if (tool === 'stir') dish.stirs.push({ x: b[0], y: b[1], vx: o.vx, vy: o.vy, r: o.r * 1.3, k: .5 });
  };
  S.apply = apply;

  const hand = (dish, tool, o = {}) => {   // o.reach: how far from the middle it may start
    const a = rnd(6.283), d = Math.sqrt(Math.random()) * (o.reach ?? .36);
    S.hands.push({ dish, tool, age: 0, life: 1, x: .5 + Math.cos(a) * d, y: .5 + Math.sin(a) * d, dir: rnd(6.283), turn: rnd(-2, 2), speed: rnd(.03, .16), r: .03, seed: rnd(99), ...o });
  };
  const clock = (key, mean, fn, dt) => { S.clock[key] = (S.clock[key] ?? rnd(mean)) - dt; if (S.clock[key] <= 0) { S.clock[key] = mean * rnd(.5, 1.5); fn(); } };

  // One dish's autopilot setting (see LL.AUTO_DISH).
  const auto = (d, k) => set[k + LL.SIDES[E.all.indexOf(d)]] ?? LL.AUTO_DISH[k];
  // One touch on a dish's rim: never the same kind twice running, and somewhere else on the edge each time.
  const span = ([a, b]) => a > 0 ? a * Math.pow(b / a, Math.random()) : rnd(a, b);
  const squeeze = (d, m) => {
    const kinds = Object.entries(LL.TOUCH).filter(([k]) => k !== d.lastTouch), w = ([, t]) => t.odds + (t.beat - t.odds) * m;
    let n = rnd(kinds.reduce((a, k) => a + w(k), 0)); const [kind, T] = kinds.find((k) => (n -= w(k)) < 0) || kinds[0]; d.lastTouch = kind;
    const attack = span(T.attack), release = span(T.release), life = attack + span(T.hold) + release;
    const th = d.lastTouchAt = (d.lastTouchAt ?? rnd(6.283)) + rnd(1, 5.283), lift = Math.random() < .15;
    // A long touch is a lighter one, or it would push everything to one side; its roll is slower too.
    const peak = (lift ? -rnd(.25, .6) : rnd(.3, 1)) * (1.1 - .45 * Math.min(1, life / 6)), roll = Math.random() < .45 ? rnd(-1, 1) * Math.min(3, 4.5 / life) : 0;
    const h = { dish: d, th, roll, peak, age: 0, life, attack, release, bendIn: rnd(.7, 1.8), bendOut: rnd(.7, 1.8), wave: T.wave ? rnd(...T.wave) : 0, rate: T.rate ? span(T.rate) : 0 };
    S.rims.push(h); if (!lift && Math.random() < .2) S.rims.push({ ...h, th: th + Math.PI, peak: peak * rnd(.6, 1) });
  };
  const perform = (dt) => {
    // How much dye each dish should hold: a fresh plate fills fast, a full one is left to thin and be stirred.
    const INK = .45, want = (d) => Math.max(0, 1 - (d.ink || 0) / INK), ink = (d) => LL.absorb(pick(kit(d)));
    const dropper = (d) => {
      // One bottle: one drop, or a few in a row or in one place. Sometimes a second colour right beside it. The
      // performer works one patch of each dish at a time, so the colour builds up in places and clear water stays clear.
      const P = d.patch = d.patch && Math.random() < .8 ? d.patch : { a: rnd(6.283), r: Math.sqrt(Math.random()) * .3 };
      P.a += rnd(-.5, .5); P.r = Math.max(0, Math.min(.32, P.r + rnd(-.05, .05)));
      const a = P.a + rnd(-.35, .35), r = Math.max(0, P.r + rnd(-.06, .06)), x = .5 + Math.cos(a) * r, y = .5 + Math.sin(a) * r, c = ink(d), n = Math.random() < .7 ? 1 : 2 + rnd(2) | 0, dir = rnd(6.283), gap = rnd(.01, .06);
      for (let i = 0; i < n; i++) drop(d, x + Math.cos(dir) * gap * i, y + Math.sin(dir) * gap * i, c, rnd(.5, 1.3), i * rnd(.15, .5));
      if (Math.random() < .2) drop(d, x + rnd(-.05, .05), y + rnd(-.05, .05), ink(d), rnd(.5, 1), rnd(.3, 1.2));
    };
    // Each dish has its own clocks, run at its own pace: a dish at pace 0 is left alone, clocks and all.
    for (const d of E.dishes) {
      const G = d.groove, m = G?.on ? auto(d, 'autoMusic') : 0, P = LL.GROOVE;
      // With music, the band's loudness of the last few seconds sets the pace: calmer in a breakdown, busier when it's full.
      const s = LL.SIDES[E.all.indexOf(d)], q = dt * 2.5 * auto(d, 'autoPace') * (1 + m * ((G?.pace ?? 1) - 1)), level = auto(d, 'autoOil');
      // A rough tally, which also forgets the dye that landed on oil, spread too thin to see, or faded.
      d.ink = (d.ink || 0) * Math.exp(-dt * .02);
      if (G && !m) for (const c of G.cues.splice(0)) c.fn();   // the music stopped, or the dish stopped listening: do what was waiting
      if (q <= 0) continue;
      // A move waits for the next hit in the dish's band (as often as it follows the music), but never for long.
      const every = (key, mean, fn, rate) => clock(key, mean, () => { if (m && Math.random() < m) G.cues.push({ fn, by: S.time + P.wait }); else fn(); }, rate);
      const tool = (k) => q * auto(d, k);
      every('dye' + s, 4, () => { if (want(d) > .05) dropper(d); }, tool('autoDye'));
      every('fleck' + s, 16, () => { if (want(d) > .2) apply(d, 'spatter', [.5, .5], [.5 + rnd(-.25, .25), .5 + rnd(-.25, .25)], { r: rnd(.02, .05), ink: ink(d) }); }, tool('autoDye'));
      // Oil comes faster the further the dish is below its level, and stops once it is there.
      // Under a curved glass it slides outward by itself, so the more the curve, the nearer the middle it is poured.
      every('oil' + s, 3, () => { if (d.coverage < level + .1) hand(d, 'oil', { reach: .36 - .04 * Math.min(6, d.curve ?? 3), color: LL.absorb(pick(oilKit(d)), LL.OIL_DYE), life: rnd(.2, .9), r: rnd(.018, .05), speed: rnd(.02, .25) }); }, q * (1 + Math.max(-.8, (level - d.coverage) * 8)));
      every('water' + s, 6, () => { if (d.coverage > level - .06) hand(d, 'water', { life: rnd(.2, .6), r: rnd(.015, .035), speed: rnd(.1, .4) }); }, tool('autoWater'));
      every('alcohol' + s, 16, () => { const n = 1 + (rnd(4) | 0), a = rnd(6.283), o = rnd(.3); for (let i = 0; i < n; i++) hand(d, 'alcohol', { wait: i * rnd(.12, .3), life: .05, r: rnd(.02, .045), x: .5 + Math.cos(a) * o + rnd(-.1, .1), y: .5 + Math.sin(a) * o + rnd(-.1, .1) }); }, tool('autoAlcohol'));
      // The performer's hand on the rim, one touch at a time (LL.TOUCH): sometimes rolled around the edge (the wobble), now
      // and then a lift, and once in a while both hands on opposite edges for an even squeeze.
      every('rim' + s, 5, () => { if (!S.rims.some((h) => h.dish === d)) squeeze(d, m); }, tool('autoSqueeze'));
      // Now and then it tips the dish and lets it run, sometimes swinging the low side round.
      every('tilt' + s, 14, () => {
        if (S.tips.some((h) => h.dish === d)) return; const attack = rnd(.5, 1.6), release = rnd(.6, 2), life = attack + release + rnd(.5, 3);
        S.tips.push({ dish: d, th: rnd(6.283), roll: Math.random() < .4 ? rnd(-1.6, 1.6) : 0, peak: rnd(.35, .9), age: 0, life, attack, release });
      }, tool('autoTilt'));
      every('stir' + s, 6, () => hand(d, 'stir', { life: rnd(.8, 2), r: rnd(.03, .07), speed: rnd(.12, .4), turn: rnd(-4, 4) }), tool('autoStir'));
      if (m) {
        // A surge (the drop after a build): a few drops on the next hits, and both hands bearing down on the rim.
        if (G.surge) {
          for (let i = 0, n = 2 + (rnd(3) | 0); i < n; i++) G.cues.push({ fn: () => (want(d) > .05 ? dropper(d) : hand(d, 'stir', { life: rnd(.8, 1.6), r: rnd(.04, .07), speed: rnd(.2, .4), turn: rnd(-4, 4) })), by: S.time + P.wait * (2 + i) });
          const th = rnd(6.283), peak = rnd(.6, .9) * Math.min(1, auto(d, 'autoSqueeze'));
          if (peak > 0) for (const a of [th, th + Math.PI]) { const attack = span([.05, .2]), release = span([.4, 1.8]); S.rims.push({ dish: d, th: a, roll: 0, peak: peak * rnd(.75, 1), age: 0, life: attack + release + rnd(.1, .7), attack, release }); }
        }
        // On a hit, the oldest waiting move lands; any that have waited long enough land anyway. A strong hit may also
        // be a quick press on the rim, on the beat.
        if (G.hit && G.cues.length) G.cues.shift().fn();
        for (const c of G.cues.filter((c) => S.time >= c.by)) { G.cues.splice(G.cues.indexOf(c), 1); c.fn(); }
        if (G.hit > P.accent && Math.random() < m * auto(d, 'autoSqueeze') * .3 * Math.min(1, auto(d, 'autoPace') / .3))
{ const attack = rnd(.03, .07), release = span([.15, .9]); S.rims.push({ dish: d, th: rnd(6.283), roll: 0, peak: rnd(.35, .85) * G.hit, age: 0, life: attack + release + rnd(.12), attack, release }); }
      }
      // Keep the oil level steady, as a careful operator would. The engine applies this to big pools only.
      d.bias = Math.max(-.02, Math.min(.02, (level - d.coverage) * .12));
    }
  };

  /* ----- music ----- */
  const A = {}; S.music = A;
  const ctx = () => {
    if (!A.ctx) {
      A.ctx = new (window.AudioContext || window.webkitAudioContext)(); A.an = A.ctx.createAnalyser(); A.an.fftSize = 1024; A.an.smoothingTimeConstant = 0;
      A.an.minDecibels = -70; A.an.maxDecibels = -10; A.bins = new Uint8Array(A.an.frequencyBinCount);
      // A long window over the whole mix: the spectrum the EQ draws, and where each band finds its note.
      A.lo = A.ctx.createAnalyser(); A.lo.fftSize = 4096; A.lo.smoothingTimeConstant = 0; A.spec = new Float32Array(A.lo.frequencyBinCount);
      // Each dish's band: two band-passes in a row (steep sides), then a short window for its level (the last 5 ms).
      A.bands = LL.SIDES.map(() => {
        const f = [0, 1].map(() => Object.assign(A.ctx.createBiquadFilter(), { type: 'bandpass' })), an = A.ctx.createAnalyser(); an.fftSize = 256;
        f[0].connect(f[1]); f[1].connect(an); return { f, an, wave: new Float32Array(256), max: .05, at: [0, 0] };
      });
    }
    A.ctx.resume(); return A.ctx;
  };
  A.stop = () => { if (A.el) { A.el.pause(); URL.revokeObjectURL(A.el.src); A.el = null; } if (A.stream) { A.stream.getTracks().forEach((t) => t.stop()); A.stream = null; } if (A.src) { A.src.disconnect(); A.src = null; } try { A.an?.disconnect(); } catch {} A.name = ''; };
  const wire = (src) => { A.src = src; src.connect(A.an); src.connect(A.lo); for (const b of A.bands) src.connect(b.f[0]); if (A.tapIn) src.connect(A.tapIn); };
  // How long what the analyser hears is held back before the show acts on it: until it would come out of the speakers.
  const lag = () => Math.max(0, (A.ctx?.outputLatency || A.ctx?.baseLatency || 0) - .03 + set.offset / 1000);
  // For a recording: the music (or the microphone), held back as long as the show holds back what it hears, so the sound
  // stays in step with the light that moves to it. It follows whatever plays while the tap is open.
  A.tap = () => {
    const c = ctx(); A.untap(); A.tapOut = c.createMediaStreamDestination(); A.tapIn = new DelayNode(c, { maxDelayTime: 1, delayTime: Math.min(1, lag()) });
    A.tapIn.connect(A.tapOut); A.src?.connect(A.tapIn); return A.tapOut.stream;
  };
  A.untap = () => { if (!A.tapIn) return; try { A.src?.disconnect(A.tapIn); } catch {} A.tapIn.disconnect(); A.tapOut.stream.getTracks().forEach((t) => t.stop()); A.tapIn = A.tapOut = null; };
  A.file = async (f) => { const c = ctx(); A.stop(); const el = new Audio(URL.createObjectURL(f)); el.loop = true; A.el = el; wire(c.createMediaElementSource(el)); A.an.connect(c.destination); A.name = f.name; await el.play(); };
  A.mic = async () => { const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); const c = ctx(); A.stop(); A.stream = st; wire(c.createMediaStreamSource(st)); A.name = 'Microphone'; };
  // A band's edges, from its centre and width in octaves.
  S.band = (i) => { const s = LL.SIDES[i], f = set['band' + s] ?? LL.BANDS.band[s], w = set['bandWidth' + s] ?? LL.BANDS.bandWidth; return { f, w, lo: f / Math.pow(2, w / 2), hi: f * Math.pow(2, w / 2), gain: set['bandGain' + s] ?? 1 }; };

  const listen = (dt) => {
    const L = S.levels; if (!A.src) { L.bass = L.mid = L.high = 0; return false; }
    A.an.getByteFrequencyData(A.bins); const hz = A.ctx.sampleRate / A.an.fftSize;
    const band = (lo, hi) => { let s = 0, n = 0; for (let i = Math.max(1, (lo / hz) | 0); i <= hi / hz; i++) { s += A.bins[i]; n++; } return s / Math.max(1, n) / 255; };
    for (const [k, lo, hi] of [['bass', 40, 140], ['mid', 300, 2000], ['high', 4000, 10000]]) {
      const v = band(lo, hi); A['max' + k] = Math.max(.08, v, (A['max' + k] || .2) * Math.exp(-dt * .12)); A['min' + k] = Math.min(v, (A['min' + k] ?? v) + dt * .12);
      let n = Math.max(0, (v - A['min' + k]) / Math.max(.06, A['max' + k] - A['min' + k])); n *= n; L[k] += (n - L[k]) * (1 - Math.exp(-dt * (n > L[k] ? 30 : 9)));
    }
    const busy = E.dishes.filter((d) => auto(d, 'autoPace') > 0);   // the hi-hats flick at the dishes the autopilot is working
    if (L.high > .8 && set.auto && busy.length) clock('hat', 1.5, () => { const d = pick(busy); if (Math.random() > auto(d, 'autoMusic') / LL.AUTO_DISH.autoMusic) return; const al = auto(d, 'autoAlcohol'), dy = auto(d, 'autoDye'); if (al + dy <= 0) return; if (Math.random() < al / (al + dy)) hand(d, 'alcohol', { life: .04, r: rnd(.015, .035) }); else if ((d.ink || 0) < .7) apply(d, 'spatter', [.5, .5], [rnd(.3, .7), rnd(.3, .7)], { r: rnd(.015, .035), ink: LL.absorb(pick(kit(d))) }); }, dt);
    return true;
  };

  /* ----- the speaker ----- */
  // What each dish hears: its band of the music, as a level 0..1 (against that band's own recent peak, so a quiet
  // band still moves its dish) and the band's strongest note. With no music it stays still.
  const hear = (dt) => {
    A.lo.getFloatFrequencyData(A.spec); const hz = A.ctx.sampleRate / A.lo.fftSize, out = [];
    A.bands.forEach((b, i) => {
      const B = S.band(i), Q = Math.sqrt(Math.pow(2, B.w)) / (Math.pow(2, B.w) - 1) / 1.55;   // two in a row are narrower: widen each to keep the width
      if (b.at[0] !== B.f || b.at[1] !== Q) { for (const f of b.f) { f.frequency.setValueAtTime(B.f, A.ctx.currentTime); f.Q.setValueAtTime(Q, A.ctx.currentTime); } b.at = [B.f, Q]; }
      b.an.getFloatTimeDomainData(b.wave); let e = 0; for (const v of b.wave) e += v * v;
      const amp = Math.sqrt(e / 256) * 1.41; b.amp = amp; b.max = Math.max(.012, amp, b.max * Math.exp(-dt * .08));
      let bi = 0, bv = -1e9; for (let k = Math.max(1, Math.floor(B.lo / hz)); k <= Math.min(A.spec.length - 2, Math.ceil(B.hi / hz)); k++) if (A.spec[k] > bv) { bv = A.spec[k]; bi = k; }
      const a = A.spec[bi - 1], c = A.spec[bi + 1], den = a - 2 * bv + c, off = den < 0 ? Math.max(-.5, Math.min(.5, .5 * (a - c) / den)) : 0;
      out.push(Math.max(0, amp / b.max - .12) / .88, bi ? (bi + off) * hz : B.f);
    });
    return out;
  };
  // Music reaches the analyser before it leaves the speakers: hold what it heard until it would be heard.
  const heardLog = [];
  const delayed = (t, v) => {
    heardLog.push([t, ...v]); const held = lag();
    while (heardLog.length > 2 && heardLog[1][0] <= t - held) heardLog.shift();
    return heardLog[0].slice(1);
  };
  S.spk = { ripple: 0, rphase: 0, psi: 0, pitch: 50 };
  /* What the autopilot hears in a dish's band. level: as the speaker plays it (against the band's recent peak, and in
     time with what you hear), null with no music; it finds the hits. amp: the band's loudness itself; against the loudest
     it has been this last minute or so, it finds the quiet stretches (the level, always against its own peak, can't).
     d.groove: hit (0, or how hard the band just jumped), pace (what it multiplies the dish's Pace by), surge. */
  const groove = (d, level, amp, dt) => {
    const G = d.groove = d.groove || { avg: 0, feel: 0, fast: 0, slow: 0, ref: 0, rate: 0, last: -9, surged: -99, hit: 0, pace: 1, surge: false, cues: [] }, P = LL.GROOVE;
    G.hit = 0; G.surge = false; G.on = level !== null;
    if (!G.on) { G.avg = G.feel = G.fast = G.slow = G.ref = G.rate = 0; G.pace = 1; G.heard = null; return; }
    G.heard ??= S.time;   // music just started: that rise is not a surge
    const k = (tau) => 1 - Math.exp(-dt / tau), rise = level - G.avg;
    if (rise > P.rise && level > P.floor && S.time - G.last > P.gap) { G.hit = Math.min(1, rise / .6); G.last = S.time; }
    G.avg += (level - G.avg) * k(P.follow);
    G.rate = G.rate * Math.exp(-dt / 2) + (G.hit ? .5 : 0);   // hits a second, over the last couple of seconds
    G.feel += (amp - G.feel) * k(P.feel); G.fast += (amp - G.fast) * k(.8); G.slow += (amp - G.slow) * k(8);
    G.ref = Math.max(P.hush, G.feel, G.ref * Math.exp(-dt / P.memory));
    // Busy when the band is near its loudest and full of hits; calm when it's gone quiet.
    const full = ease((G.feel / G.ref - .15) / .6), drive = .5 * full + .5 * Math.min(1, G.rate / P.beats);
    G.pace = P.calm + (P.busy - P.calm) * drive;
    if ((G.fast - G.slow) / G.ref > P.surge && S.time - G.surged > P.rest && S.time - G.heard > 4) { G.surge = true; G.surged = S.time; }
  };
  const speaker = (dt, hearing, wall) => {
    const K = S.spk, P = LL.SPEAKER, M = P.modes;
    const heardNow = hearing ? delayed(wall, hear(dt)) : null;
    if (!hearing) heardLog.length = 0;
    S.levels.bands = [0, 0, 0]; let rip = 0, ripPitch = K.pitch;
    E.all.forEach((d, i) => {
      // Each dish's cone and the glass on it: a stiff, well-damped spring, so a kick lands within a frame.
      // (d.woofer: its motion. The engines' d.cone is the drum-shape texture this drives: a different thing.)
      const C = d.woofer = d.woofer || { x: 0, v: 0, rate: 0, pitch: 0 }, B = S.band(i), on = E.dishes.includes(d);
      const level = heardNow && on ? heardNow[2 * i] : 0, pitch = heardNow ? heardNow[2 * i + 1] : B.f;
      S.levels.bands[i] = level; groove(d, on && heardNow ? level : null, A.bands?.[i]?.amp ?? 0, dt);
      const w = P.response, x0 = C.x, n = 8;
      for (let k = 0; k < n; k++) { const s = dt / n; C.v += (w * w * (level - C.x) - 1.7 * w * C.v) * s; C.x += C.v * s; }
      C.rate = (C.x - x0) / dt;
      if (!C.pitch || level > .08) C.pitch = C.pitch ? C.pitch + (pitch - C.pitch) * (1 - Math.exp(-dt * 14)) : pitch;
      // The note picks the drum shape: low in the band pumps the middle, higher rocks the dish or rings it.
      // Crossfade the two nearest shapes on a log scale.
      const t = Math.max(0, Math.min(1, Math.log(C.pitch / B.lo) / Math.log(B.hi / B.lo))), r = t * Math.log(M[M.length - 1][2]);
      let j = 0; while (j < M.length - 2 && Math.log(M[j + 1][2]) < r) j++;
      const f = Math.max(0, Math.min(1, (r - Math.log(M[j][2])) / (Math.log(M[j + 1][2]) - Math.log(M[j][2])))), sm = f * f * (3 - 2 * f);
      const amp = set.speaker * P.depth * B.gain;
      d.speaker = on ? [-C.x * amp, -C.rate * amp, K.psi - d.angle, 0, M[j][0], M[j][1], 1 - sm, 0, M[j + 1][0], M[j + 1][1], sm, 0] : new Array(12).fill(0);
      const drive = level * Math.min(1, B.gain); if (on && drive > rip) { rip = drive; ripPitch = Math.max(30, Math.min(170, C.pitch)); }
    });
    // Loud bands raise Faraday ripples: from whichever is shaking hardest.
    S.levels.speaker = rip; if (rip > .08) K.pitch += (ripPitch - K.pitch) * (1 - Math.exp(-dt * 14));
    K.ripple += (Math.max(0, rip - .35) / .65 - K.ripple) * (1 - Math.exp(-dt * (rip > K.ripple ? 25 : 5)));
    K.rphase += dt * (2.5 + 5 * ((K.pitch * .37) % 1)); K.psi += dt * .04;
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
      // The tip rocks: a push from the film's spring and the torques, damped implicitly, so any damping stays stable.
      const damp = G.ct * slow * G.film / w + G.air + (hand ? G.finger : 0); g.va = g.va || [0, 0];
      for (let j = 0; j < 2; j++) {
        g.va[j] = (g.va[j] + (-G.Kt * g.a[j] - G.kT * (Tq[j] + Th[j])) / G.inertia * s) / (1 + damp / G.inertia * s);
        g.a[j] += g.va[j] * s; if (Math.abs(g.a[j]) > 1.5) { g.a[j] = Math.sign(g.a[j]) * 1.5; g.va[j] = 0; }
      }
      out.F += (F + Fh) / n; out.T[0] += (Tq[0] + Th[0]) / n; out.T[1] += (Tq[1] + Th[1]) / n;
    }
    g.dh = (g.h - h0) / dt; g.da = [(g.a[0] - a0[0]) / dt, (g.a[1] - a0[1]) / dt];
    return out;
  };

  // The glass moving sideways and turning: dragged by fingertips at its rim, held centred by the dish it rests in,
  // swaying as it rocks. Then what that does to the light (d.look) and to the liquid (a sideways pull, like tilt).
  const slideStep = (d, grips, dt) => {
    const G = LL.GLASS.slide, O = LL.GLASS.optics, g = d.glass; g.p = g.p || [0, 0]; g.v = g.v || [0, 0];
    const c = Math.cos(d.angle), s = Math.sin(d.angle), aw = [c * g.a[0] - s * g.a[1], s * g.a[0] + c * g.a[1]];   // the tip, in the projection's frame
    const tip = d.tip || [0, 0], F = [0, 1].map((j) => -G.k * (g.p[j] + G.roll * aw[j] - LL.TILT.slide * tip[j])); let tq = 0, grip = 0;
    for (const h of grips) {
      const rx = h.x - g.p[0], ry = h.y - g.p[1], gv = [g.v[0] - d.omega * ry, g.v[1] + d.omega * rx];   // the glass's own motion under the finger
      const f = [G.mu * h.k * (h.v[0] - gv[0]), G.mu * h.k * (h.v[1] - gv[1])];
      F[0] += f[0]; F[1] += f[1]; tq += rx * f[1] - ry * f[0]; grip += G.mu * h.k;
    }
    const v0 = [...g.v], damp = G.c + grip;   // a finger pressing on it damps it too
    for (let j = 0; j < 2; j++) { g.v[j] = (g.v[j] + F[j] * dt) / (1 + damp * dt); g.p[j] += g.v[j] * dt; }
    const r = Math.hypot(g.p[0], g.p[1]); if (r > G.max) { g.p[0] *= G.max / r; g.p[1] *= G.max / r; const out = (g.v[0] * g.p[0] + g.v[1] * g.p[1]) / G.max; if (out > 0) { g.v[0] -= out * g.p[0] / G.max; g.v[1] -= out * g.p[1] / G.max; } }
    d.omega += tq * G.twist / G.inertia * dt;   // a twist turns the dish; its turntable eases it back to speed
    const acc = [(g.v[0] - v0[0]) / dt, (g.v[1] - v0[1]) / dt];
    d.tilt[0] -= (c * acc[0] + s * acc[1]) * G.slosh; d.tilt[1] -= (-s * acc[0] + c * acc[1]) * G.slosh;   // into the dish's frame
    d.look = [g.p[0] + aw[0] * O.lid, g.p[1] + aw[1] * O.lid, aw[0] * O.wedge, aw[1] * O.wedge];
  };

  /* ----- main update, once per frame, before the solver ----- */
  S.update = (dt) => {
    S.time += dt; const t = S.time, hearing = listen(dt), top = E.top, mid = E.middle, bot = E.bottom, wall = now();
    for (const d of E.dishes) { d.presses = []; d.pours = []; d.stirs = []; d.sprays = []; d.bias = 0; d.fade = 0; if (S.draining > 0) { d.bias = -.55; d.fade = 2.2; d.base = [.03, .02, .02]; } }
    if (S.draining > 0) S.draining -= dt;

    // Turntables have weight: they ease to speed unless a hand is on them.
    if (E.layers !== set.layers) E.setLayers(set.layers);
    E.dishes.forEach((d) => {
      const i = E.all.indexOf(d);
      d.curve = Math.max(0, Math.min(1, set[CURVE[i]] ?? .5)) * 6;   // a clock glass's sag: 0 is flat, 3 the usual
      const rpm = set[SPIN[i]] ?? 0, want = rpm * 6.2832 / 60 * (hearing ? .7 + S.levels.mid * .9 : 1);
      if (d.held) d.omega += (d.handOmega - d.omega) * (1 - Math.exp(-dt * 25)); else d.omega += (want - d.omega) * (1 - Math.exp(-dt * 1.6));
      d.angle += d.omega * dt;
    });

    // Forces on the glass: the beat, and your own presses. Each is a force at a point, so it also tips the lid.
    const force = { top: { F: 0, T: [0, 0] }, middle: { F: 0, T: [0, 0] }, bottom: { F: 0, T: [0, 0] } };
    const press = (key, F, x, y) => { const f = force[key]; f.F += F; f.T[0] += F * (x - .5); f.T[1] += F * (y - .5); };
    speaker(dt, hearing, wall);
    const KEY = (d) => ['top', 'middle', 'bottom'][E.all.indexOf(d)];
    for (const d of E.dishes) { const lid = set.speaker * d.woofer.x * S.band(E.all.indexOf(d)).gain * LL.SPEAKER.lid; if (lid > 0) press(KEY(d), lid, .5, .5); }   // the lid rides its cone a little too
    // Hands on the glass rims, as a performer squeezes. Each holds a point on a glass's edge (an angle on the projection,
    // so the dish turns under a still hand) and pushes it down (depth > 0) or lifts it (< 0). The glass tips, pivoting
    // near the far edge, so liquid is squeezed out from under the pressed side, and the dish tips with it (and whatever
    // rests on it), so its liquids run downhill. Two hands on opposite edges squeeze evenly.
    const ORDER = E.dishes, hold = ORDER.map(() => ({ n: 0, dh: 0, a: [0, 0] })), lean = E.all.map(() => [0, 0]);   // lean: by dish, top to bottom
    const grips = ORDER.map(() => []);   // where fingertips touch each rim, and how they move: they drag the glass with them
    const rim = (d, th, depth, hv = [0, 0]) => {
      const i = ORDER.indexOf(d); if (i < 0) return; const D = depth * (1.2 + set.squeeze * 1.6), e = th - d.angle, H = hold[i];
      const R = LL.GLASS.reach * d.scale, p = d.glass.p || [0, 0]; grips[i].push({ x: p[0] + Math.cos(th) * R, y: p[1] + Math.sin(th) * R, v: hv, k: Math.max(0, D) });
      H.n++; H.dh -= .45 * D; H.a[0] -= 1.13 * D * Math.cos(e); H.a[1] -= 1.13 * D * Math.sin(e);
      for (let j = 0; j <= i; j++) { const ej = th - ORDER[j].angle, L = lean[E.all.indexOf(ORDER[j])]; L[0] -= Math.cos(ej) * depth * .9; L[1] -= Math.sin(ej) * depth * .9; }
    };
    const view = E.view(set.zoom);
    for (const u of S.user.values()) if (u.tool === 'squeeze') {
      const x = (u.sx - .5) * view[0], y = (.5 - u.sy) * view[1], r = Math.hypot(x, y) / u.dish.scale;
      if (u.r0 === undefined) { u.r0 = r; u.press = 0; }
      u.press += (1 - u.press) * (1 - Math.exp(-dt * 12));   // the hand settles onto the rim
      // Holding presses; dragging toward the middle presses harder, dragging outward (there is less room that way) lifts.
      const drag = (u.r0 - r) / LL.GLASS.reach;
      u.edge = Math.atan2(y, x); u.depth = Math.max(-1, Math.min(1, .72 * u.press + drag * (drag > 0 ? 2.2 : 3.6)));
      // the fingertip's own motion, smoothed: it drags the rim along (twisting it, or sliding the glass)
      const hv = u.wl ? [(x - u.wl[0]) / dt, (y - u.wl[1]) / dt] : [0, 0]; u.wl = [x, y];
      u.hv = u.hv ? [u.hv[0] * .6 + hv[0] * .4, u.hv[1] * .6 + hv[1] * .4] : [0, 0];
      rim(u.dish, u.edge, u.depth, u.hv);
    }
    S.rims = S.rims.filter((h) => {
      h.age += dt; h.th += h.roll * dt;
      // A roll walks the press point around the rim, so the glass wobbles; the fingertip rocks rather than hauls, so it
      // leaves the dish where it is. (Only your own drags along a rim twist it.)
      // Its pressure: easing in, easing out, each at its own rate and curve, and letting up by `wave` at an uneven rhythm.
      h.beat = (h.beat || 0) + dt * (h.rate || 0) * (1 + .45 * Math.sin(h.age * 1.7 + h.th));
      const env = Math.pow(ease(h.age / (h.attack ?? .2)), h.bendIn ?? 1) * Math.pow(ease((h.life - h.age) / (h.release ?? .4)), h.bendOut ?? 1);
      rim(h.dish, h.th, h.peak * env * (1 - (h.wave || 0) * (.5 - .5 * Math.cos(6.283 * h.beat))));
      return h.age < h.life;
    });

    // Each glass rests in the liquid of the dish below: pressing it presses that film too, down the stack. Torques are
    // turned into the next dish's frame, since the dishes spin at different speeds.
    const c = LL.GLASS.couple; let carry = null;
    ORDER.map((d) => [d, force[KEY(d)], [1, 1.3, 1.6][E.all.indexOf(d)]]).forEach(([d, f, slow], i) => {
      let F = f.F, Tq = [...f.T];
      if (carry) { const r = carry.angle - d.angle, cs = Math.cos(r), sn = Math.sin(r); F += carry.F * c; Tq[0] += (cs * carry.T[0] - sn * carry.T[1]) * c; Tq[1] += (sn * carry.T[0] + cs * carry.T[1]) * c; }
      const H = hold[i], out = glassStep(d, F, Tq, dt, slow, H.n ? { h: 1 + H.dh, a: H.a } : null);
      carry = { ...out, angle: d.angle };
    });

    // Still liquid stays still: the dishes tilt only when hands press their rims.
    const sway = 0;
    top.tilt = [Math.sin(t * .37) * .5 * sway + lean[0][0], Math.cos(t * .29) * .5 * sway + lean[0][1]];
    mid.tilt = [Math.sin(t * .27 + 1) * .45 * sway + lean[1][0], Math.cos(t * .33 + 2) * .45 * sway + lean[1][1]];
    bot.tilt = [Math.cos(t * .23) * .4 * sway + lean[2][0], Math.sin(t * .31) * .4 * sway + lean[2][1]];
    // Tipped dishes: where each is being held down, as a push on the projection (length 1 is all the way). What rests on a
    // dish tips with it. Each follows with a little weight, then levels out.
    const tips = ORDER.map(() => [0, 0]), tipBy = (d, x, y) => { const i = ORDER.indexOf(d); for (let j = 0; j <= i; j++) { tips[j][0] += x; tips[j][1] += y; } };
    for (const u of S.user.values()) if (u.tool === 'tilt') { const k = 1 / (LL.TILT.reach * u.dish.scale); tipBy(u.dish, (u.sx - .5) * view[0] * k, (.5 - u.sy) * view[1] * k); }
    S.tips = S.tips.filter((h) => {
      h.age += dt; h.th += h.roll * dt; const p = h.peak * ease(h.age / h.attack) * ease((h.life - h.age) / h.release);
      tipBy(h.dish, Math.cos(h.th) * p, Math.sin(h.th) * p); return h.age < h.life;
    });
    ORDER.forEach((d, i) => {
      const T = tips[i], m = Math.max(1, Math.hypot(T[0], T[1])), k = 1 - Math.exp(-dt * LL.TILT.rate), c = Math.cos(d.angle), s = Math.sin(d.angle);
      d.tip = d.tip || [0, 0]; for (const j of [0, 1]) { d.tip[j] += (T[j] / m - d.tip[j]) * k; if (Math.abs(d.tip[j]) < 1e-4) d.tip[j] = 0; }
      const low = [c * d.tip[0] + s * d.tip[1], -s * d.tip[0] + c * d.tip[1]];   // the low side, in the dish's own frame
      d.tilt[0] -= low[0] * LL.TILT.oil; d.tilt[1] -= low[1] * LL.TILT.oil; d.run = [low[0] * LL.TILT.dye, low[1] * LL.TILT.dye];
    });
    ORDER.forEach((d, i) => slideStep(d, grips[i], dt));
    for (const d of E.all) if (!ORDER.includes(d)) d.look = [0, 0, 0, 0];

    if (set.auto && !(S.draining > 0)) perform(dt);
    bloom(dt);
    S.hands = S.hands.filter((h) => {
      if (h.wait > 0) { h.wait -= dt; return true; }
      const a = [h.x, h.y]; h.dir += h.turn * dt; const vx = Math.cos(h.dir) * h.speed, vy = Math.sin(h.dir) * h.speed; h.x += vx * dt; h.y += vy * dt;
      if (Math.hypot(h.x - .5, h.y - .5) > .45) return false;
      const swell = h.life > .15 ? Math.min(1, .35 + h.age / h.life * 1.4) : 1;
      apply(h.dish, h.tool, a, [h.x, h.y], { r: h.r * swell, color: h.color, ink: h.ink, seed: h.seed, vx, vy }); h.age += dt; return h.age < h.life;
    });

    // Your own hands, one per pointer.
    for (const [id, u] of S.user) {
      if (u.gone) S.user.delete(id);
      const r = .012 + set.size * set.size * .085, to = E.toDish(u.dish, u.sx, u.sy, set.zoom, [0, 0]), from = u.last || to; u.last = to; u.age = (u.age || 0) + dt;
      const vx = (to[0] - from[0]) / dt, vy = (to[1] - from[1]) / dt; u.vx = (u.vx || 0) * .6 + vx * .4; u.vy = (u.vy || 0) * .6 + vy * .4;
      if (u.tool === 'squeeze' || u.tool === 'tilt') { /* hands on the dish itself: handled above */ }
      else if (u.tool === 'alcohol') { u.drip = (u.drip ?? 0) - dt - Math.hypot(vx, vy) * dt * 4; if (u.drip <= 0) { u.drip = .16; u.seed = rnd(99); apply(u.dish, 'alcohol', to, to, { r: r * rnd(.7, 1.15), seed: u.seed }); } }
      else if (u.tool === 'mist') { u.drip = (u.drip ?? 0) - dt - Math.hypot(vx, vy) * dt * 6; if (u.drip <= 0) { u.drip = .14; apply(u.dish, 'mist', to, to, { r: r * 1.5 + .03, seed: rnd(99) }); } }
      else if (u.tool === 'spatter') { u.drip = (u.drip ?? 0) - dt - Math.hypot(vx, vy) * dt * 5; if (u.drip <= 0) { u.drip = .3; apply(u.dish, 'spatter', to, to, { r: r * .8, ink: u.ink, dir: Math.hypot(u.vx, u.vy) > .05 ? Math.atan2(u.vy, u.vx) : undefined }); } }
      // The dropper: a drop as you press, another every half second you hold, and one every so often as you drag.
      else if (u.tool === 'dye') { u.drip = (u.drip ?? 0) - dt - Math.hypot(vx, vy) * dt * 9; if (u.drip <= 0) { u.drip = .5; drop(u.dish, to[0], to[1], u.ink, .35 + set.size * 1.3); } }
      else apply(u.dish, u.tool, from, to, { r: r * (u.tool === 'stir' ? 1.4 : Math.min(1, .45 + u.age * 1.2)), seed: u.seed, color: u.color, vx: u.vx, vy: u.vy });
    }
  };
  // The glass lifts back by itself: that slow return is where the fingers grow. A tap shorter than a frame still counts:
  // a hand let go before the show has seen it stays for one update.
  S.letGo = (id) => { const u = S.user.get(id); if (u && u.age === undefined) u.gone = true; else S.user.delete(id); };

  // The liquids of one dish: each has its own heat, tension and thickness.
  S.physics = (d = E.top) => {
    const tension = per(d, 'tension'), thick = per(d, 'thick'), heat = per(d, 'heat');
    return {
      // Explicit tension is stable only up to a limit: past it, still edges grow a comb. 75% is the most both engines
      // take at every detail level, so the slider stops adding there.
      sigma: .00004 * Math.pow(22, Math.min(tension, .75)), visc: .00002 + .0005 * thick * thick, drag: .5 + 3.5 * thick, heat: .12 * heat * heat,
      swirl: .5 * (1 - thick), marangoni: .0011, evap: .85, linger: .03 + .25 * heat, fade: set.auto ? .01 : .002, gravity: .35, oilVisc: 1 + 3 * per(d, 'oilThick'), curve: LL.GLASS.curve,
    };
  };
  S.optics = () => {
    const r = recipe(), K = S.spk; return { ripple: [K.ripple * set.speaker * LL.SPEAKER.ripple, 2 * Math.PI / (.036 * Math.pow(50 / Math.max(20, K.pitch), 2 / 3)), K.rphase, set.newton], zoom: set.zoom, pan: [0, 0], picSize: set.picSize, lens: 1, density: 1, dishes: E.all.map((d) => ({ lens: per(d, 'lens'), dye: per(d, 'dye') })), feedback: set.feedback * .93, gain: 1.5, blacklight: set.blacklight, lamp: r.lamp.map((c) => c.map((v, j) => v + ([.03, .01, .1][j] - v) * set.blacklight)), tablet: set.tablet, brightness: set.brightness * (1 + S.levels.bass * .1), grain: set.grain * .09, bloom: .32 * (1 + set.blacklight), curve: LL.GLASS.curve };
  };
  return S;
};
