// The performer: the dyes, the bench where a slide is made, and the projector that heats it.
window.LL = window.LL || {};

// Dyes are written as the colour white light becomes after passing through them, then kept as absorbance. A thicker
// dose keeps only the light it absorbs least, so some change hue as they thin out. glow: fluorescent.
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
  { id: 'peach', name: 'Peach', t: [1, .72, .5] }, { id: 'mint', name: 'Mint', t: [.6, 1, .78] },
  { id: 'sky', name: 'Sky', t: [.55, .82, 1] }, { id: 'lilac', name: 'Lilac', t: [.82, .64, 1] },
  { id: 'umber', name: 'Umber', t: [.72, .44, .22] },
];
// Absorbance (rgb), then how much glows. An id that is no dye ('clear') leaves the liquid clear.
LL.absorb = (id, amount = 1) => { const d = LL.DYES.find((x) => x.id === id); return d ? [...d.t.map((v) => -Math.log(v) * amount), (d.glow || 0) * amount] : [0, 0, 0, 0]; };

/* A kit: the bottles of dyed water and of oil the autopilot reaches for ('clear' is undyed), the cellophane it lays
   between layers (null: plain cellophane, else the colour a tinted sheet lets through), and the projector's lamp. */
LL.KITS = [
  { name: 'Primaries', water: ['yellow', 'blue', 'magenta', 'cyan'], oil: ['clear', 'clear', 'yellow', 'magenta'], cello: [null], lamp: [1, .9, .76] },
  { name: 'Stained glass', water: ['blue', 'teal', 'plum', 'crimson'], oil: ['yellow', 'honey', 'orange', 'clear'], cello: [null, [1, .9, .55]], lamp: [1, .9, .76] },
  { name: 'Ember', water: ['crimson', 'orange', 'yellow'], oil: ['honey', 'clear', 'crimson'], cello: [null, [1, .72, .45]], lamp: [1, .86, .66] },
  { name: 'Deep reef', water: ['blue', 'cyan', 'green', 'teal'], oil: ['clear', 'cyan', 'yellow'], cello: [null, [.62, .88, 1]], lamp: [.95, .94, .9] },
  { name: 'Acid garden', water: ['green', 'yellow', 'magenta', 'lime'], oil: ['clear', 'lime', 'magenta'], cello: [null, [1, .62, .9]], lamp: [1, .92, .8] },
  { name: 'Ink', water: ['blue', 'violet', 'smoke'], oil: ['clear', 'clear', 'blue'], cello: [null], lamp: [1, .92, .82] },
  { name: 'Day-Glo', water: ['neonorange', 'neonpink', 'neonaqua', 'neongreen'], oil: ['neonpink', 'clear', 'neonaqua'], cello: [null, [1, .85, .95]], lamp: [1, .9, .8] },
  { name: 'Summer of Love', water: ['magenta', 'orange', 'violet', 'yellow'], oil: ['clear', 'lime', 'cyan', 'clear'], cello: [null, [1, .8, .62]], lamp: [1, .88, .72] },
  { name: 'Sunset', water: ['orange', 'rose', 'crimson', 'honey'], oil: ['clear', 'lilac', 'violet'], cello: [null, [1, .78, .55]], lamp: [1, .84, .64] },
  { name: 'Aurora', water: ['green', 'teal', 'violet', 'neongreen'], oil: ['clear', 'neonaqua', 'lilac'], cello: [null, [.72, 1, .88]], lamp: [.88, .94, 1] },
  { name: 'Jewel box', water: ['crimson', 'green', 'blue', 'violet'], oil: ['honey', 'clear', 'yellow', 'clear'], cello: [null, [1, .92, .7]], lamp: [1, .93, .84] },
  { name: 'Sherbet', water: ['peach', 'mint', 'sky', 'lilac'], oil: ['clear', 'honey', 'rose'], cello: [null, [1, .9, .92]], lamp: [1, .95, .9] },
  { name: 'Sepia', water: ['honey', 'umber', 'smoke'], oil: ['clear', 'clear', 'honey'], cello: [null, [1, .86, .6]], lamp: [1, .84, .62] },
  { name: 'Teal & tangerine', water: ['teal', 'cyan', 'cyan'], oil: ['orange', 'honey', 'clear'], cello: [null, [1, .8, .55]], lamp: [.98, .92, .84] },
  { name: 'Violet & gold', water: ['violet', 'lilac', 'violet'], oil: ['yellow', 'honey', 'clear'], cello: [null, [1, .9, .6]], lamp: [1, .9, .78] },
  { name: 'Blacklight', water: ['neonblue', 'neonpink', 'neongreen', 'violet'], oil: ['neonaqua', 'clear', 'neonorange'], cello: [null, [.85, .8, 1]], lamp: [.8, .78, 1] },
];
LL.WATER_DYE = 1.4;   // how strongly a bottle of dyed water is dyed (absorbance of its strongest colour, through the gap)
LL.OIL_DYE = 1;       // and a bottle of oil
LL.RAW_DYE = 9;       // and dye straight from its bottle: a drop of it colours a pool of water
// Raw dye: nine times as dark, but a fluorescent one glows no more than twice as bright, or it would only blow out.
LL.raw = (id, k = 1) => { const a = LL.absorb(id, LL.RAW_DYE * k), g = LL.DYES.find((x) => x.id === id)?.glow || 0; a[3] = Math.min(a[3], 2 * g); return a; };

/* The slide. A drop on bare glass wets it: it lands `bead` times as tall as the gap a glass laid on it can leave, and
   slumps by itself to `slump` of that over a few seconds (`slumpTime`), spreading into a puddle. A glass laid on the
   liquid sinks until the liquid fills the gap to the slide's edges (`full`, of its area) or, short of liquid, until it
   has spread as far as it can, to the gap `thin` (a gap of 1 is a slide just full): so a slide with plenty fills edge to edge, and a few drops spread about
   ten times and stop. What air is trapped between drops is squeezed down to small bubbles. Cellophane is light: it
   flattens the drops under it only to `cello` times the gap, until a glass goes on above it and presses through. A
   layer settles in about `settle` seconds (a time constant: most of it in the first). `drop`: a bead's radius, smallest
   to largest, on the 50 mm glass. `layers`: a base glass and up to two sheets, so three layers of liquid. In the projector the slide stands on its edge, so the liquid has an up: the lens turns the slide's
   image upside down (slides go in upside down to come out right), so what rises in the gate sinks on the screen. `up`
   is that direction as the screen shows it; [0, 1] would make bubbles rise. The mounts: half the window's width and
   height on the glass, a 36 x 24 mm frame, a 38 mm square, bare glass, or the round field of a projector's lens with no
   mount to frame it (third number: round). */
LL.SLIDE = { bead: 10, slump: .7, slumpTime: 4, full: .95, thin: .4, cello: 3.5, steam: .04, fix: 6, lately: 45,
  // Cellophane's ridges: how many across the slide, how deep (against the gap) fresh (cooked, they are 1.75 times as
  // deep: DEEP in common.wgsl), how fast the heat cooks the sheet where the glass is at a full boil (per second: most of
  // it in half a minute), how far a ridge bends out of line as it cooks (radians, all cooked), and how fast they creep
  // about when hot (radians a second). steer: how hard the channels decide where steam boils (their deeps) and
  // condenses (their shallows: see steer in common.wgsl). calm: a layer against cellophane boils this much as fiercely
  // past boiling (its channels hold the steam in lines, and churned hard they are lost). trapped: how many sausages of
  // air a sheet catches in its channels as it goes down on liquid.
  ridges: { across: [24, 34], cold: .4, cook: .035, bend: 9, creep: .25, steer: 1.2, calm: .3, trapped: [6, 12] },
  // Glass far past boiling: steam comes on 1 + fierce times as fast in the bubbles there, and starts at 1 + sparks
  // times as many specks, at 135 degrees and up.
  fierce: 3, sparks: 12,
  // How fast steam comes on in hot water (per second, in a bubble on glass at full boil).
  boil: .7,
  // How much the heat's pull on each edge across the gap (the meniscus) acts on the air around a drop as well as on the
  // bubbles inside liquid (0..1): air drawn into a drop's hot middle splits it into arms reaching for the heat.
  arms: 0,
  // How much lighter hot water is, per unit of temperature (80 degrees), for the convection of a slide standing hot in
  // the gate: rising in the hot middle, sinking down the cooler sides, it draws the colours out into long arms. (Truly
  // some 5% for 80 degrees; more here, for the streaming that real slides get from everything at once.)
  convect: 2,
  // At most how many times faster than it boils steam condenses, to keep a layer's steam in balance.
  condense: 30,
  // Your hands: how hard a fingertip pushes the glass in (against the autopilot's .6), and how fast a hot or cold tip
  // heats or cools the glass under it (a unit is 80 degrees, a second).
  hand: { press: 4, heat: 3, cool: 4 },
  // In the gate the slide turns slowly (up to spin turns a minute, at the slider's full), and the lamp's hot spot sits
  // off the middle (up to lampOff of the slide's width away): turning through it, every part of the slide takes its
  // turn in the heat and its turn to cool.
  spin: 4, lampOff: .25,
  settle: .5, layers: 3, drop: [.01, .03], up: [0, -1], mounts: { '35 mm': [.36, .24], 'Square': [.38, .38], 'Glass': [.46, .46], 'Round': [.44, .44, 1] } };

LL.DEFAULTS = {
  kit: 'Primaries', auto: false, scene: 1, heat: .6, fan: .45, gap: .5, tension: .5, finger: .5, oilThick: .4, dye: 1, size: .5,
  brightness: 1, focus: 0, lens: 1, zoom: 1, grain: .25, mount: 'Round', autoPace: .5, autoCook: 120, detail: 'auto',
  speaker: .5, autoMusic: .7, offset: 0, spin: .25, lampOff: .5,
};

/* The slide sits on a speaker, and its cone presses the glass in time with the music. The bass breathes the
   middle in and out (glass pressed in pushes the liquid outward from where it's pressed, and draws it back as it
   lifts), the mids rock it side to side about an axis that turns slowly. Each is a stiff, well-damped spring
   (response, per second), so a kick lands within a frame. reach: how wide the press is, against the window; depth:
   how hard at full. Each press is a change of volume, so even a cold, stiff slide must answer it: what heat changes
   is what the moving liquid does next. The glass presses in with the kick but lifts slowly (lift seconds): air drawn
   in fast behind a lifting glass fingers into the liquid (Saffman–Taylor), so a quick lift on every beat would shred
   every edge. The rock eases in and out (sway seconds) for the same reason. */
LL.SPEAKER = { response: 95, depth: .3, reach: .55, rock: .6, turn: .07, lift: .45, sway: .15 };

LL.createShow = (E, set) => {
  const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
  const pick = (a) => a[(Math.random() * a.length) | 0];
  const S = { time: 0, user: new Map(), touches: [], dents: [], pushes: [], queued: [], dim: 0, slide: null };   // queued: drops for the next step, whenever they came
  const kit = () => LL.KITS.find((k) => k.name === set.kit) || LL.KITS[0];
  S.music = LL.createMusic(set);
  S.kit = kit;
  const top = () => E.dishes[E.dishes.length - 1];
  S.top = top;

  /* ----- the bench ----- */
  // A clean slide: one bare glass, cold, waiting for drops.
  // A layer's gap, in units of the gap a glass leaves: h now, target where it is settling to. Open: nothing on it yet.
  // wet: the most of the slide its liquid has covered since it was sealed (from then on it can only lose some).
  const bare = () => ({ h: LL.SLIDE.bead, dh: 0, target: LL.SLIDE.bead * LL.SLIDE.slump, tau: LL.SLIDE.slumpTime, open: true, fill: false, wet: 0 });
  S.newSlide = () => {
    E.setLayers(1); for (const d of E.all) { d.seed(); d.lay(null); d.glass = bare(); d.coverage = 0; }
    E.cool(); E.spin = 0; S.slide = { stage: 'open', projecting: false }; S.dents = []; S.pushes = []; S.queued = []; S.heats = [];
  };
  // Something laid on the top layer. Glass is heavy: it flattens every layer under it, through any cellophane.
  const press = (kind) => {
    const L = E.dishes, d = L[L.length - 1]; d.glass.open = false; d.glass.tau = LL.SLIDE.settle;
    if (kind === 'glass') for (const e of L) { if (e.glass.h > LL.SLIDE.thin) { e.glass.target = LL.SLIDE.thin; e.glass.fill = true; e.glass.tau = LL.SLIDE.settle; } }
    else d.glass.target = Math.min(d.glass.target, LL.SLIDE.cello);
  };
  // A sheet over the drops so far, cellophane or another glass: it spreads them, the next drops go on it, and the layers
  // never mix.
  S.sheet = (kind = 'cello', tint) => {
    if (S.slide.stage !== 'open' || E.dishes.length >= LL.SLIDE.layers) return false;
    const under = top(); press(kind); E.setLayers(E.dishes.length + 1); const d = top(); d.seed(); d.glass = bare(); d.coverage = 0;
    // Its ridges run across the slide as it stands in the gate (give or take), and start shallow: the heat works them in.
    d.lay(kind === 'cello' ? { seed: rnd(90), facets: rnd(8, 15), ridges: rnd(...LL.SLIDE.ridges.across), angle: Math.PI / 2 + rnd(-.35, .35), tint: tint || [.97, .96, .91], w: { amp: LL.SLIDE.ridges.cold, ph: rnd(6.283), damp: 0, dph: 0 } } : null);
    if (kind === 'cello') trap(under);
    return true;
  };
  S.cellophane = (tint) => S.sheet('cello', tint);
  S.glass = () => S.sheet('glass');
  // The cover glass: lowered onto the top layer, it flattens the whole stack.
  S.cover = () => { const s = S.slide; if (s.stage !== 'open') return false; press('glass'); s.stage = 'covering'; return true; };
  // A sheet going down on liquid catches air in its channels here and there: lengths of them, sausages (where there is
  // only air already, nothing shows).
  const trap = (d) => { const [hw, hh] = E.window; for (let i = 0, n = rnd(...LL.SLIDE.ridges.trapped) | 0; i < n; i++) S.drop(d, .5 + rnd(-.85, .85) * hw, .5 + rnd(-.85, .85) * hh, 'trap', null, rnd(.4, 1.2)); };
  // Into the projector (heat on) or out of it. An open slide is covered first: its beads would run.
  S.project = (on = !S.slide.projecting) => { if (on && S.slide.stage === 'open') S.cover(); S.slide.projecting = on; };

  // One drop. On open glass it is a bead where it lands. Under glass it goes in through a fine needle, pushing the rest
  // of the liquid aside as it fills.
  // grow: how many drops' worth (a long press, building one puddle).
  S.drop = (d, x, y, kind, ink, size = .5, grow = 1) => {
    if (!d || x < .02 || y < .02 || x > .98 || y > .98) return;
    const [a, b] = LL.SLIDE.drop, sealed = !d.glass.open, r = (a + (b - a) * Math.min(1, size)) * Math.sqrt(Math.max(1, size) * grow) * (sealed ? .7 : 1) * (kind === 'dye' ? .4 : kind === 'trap' ? 1.8 : 1);
    S.queued.push([d, { x0: x, y0: y, x, y, r, type: { oil: 1, air: 4, alcohol: 5, dye: 6, trap: 7 }[kind] || 3, amount: 1, seed: rnd(99), color: ink || [0, 0, 0, 0] }]);
    if (sealed) S.pushes.push({ d, x, y, r: r * 1.4, rate: 2.2, life: .3 });
  };

  // A drop from your hand: never quite where you aim nor quite the size, and now and then a little one splashed off
  // beside it. The k-th of a long press lands in the same puddle, k + 1 drops' worth. Air comes as a clump of bubbles,
  // a few more (and a little wider) the longer you hold.
  S.hand = (d, x, y, kind, ink, size, k = 0) => {
    const [a, b] = LL.SLIDE.drop, r0 = (a + (b - a) * Math.min(1, size)) * (kind === 'dye' ? .4 : 1);
    if (kind === 'air' && (d.sheet || E.dishes[E.dishes.indexOf(d) + 1]?.sheet)) {   // against cellophane: air runs into its channels
      for (let i = 0, n = 1 + rnd(2 + Math.min(k, 4)) | 0; i < n; i++) S.drop(d, x + rnd(-1, 1) * r0 * .8, y + rnd(-1, 1) * r0 * .8, 'trap', null, Math.max(.4, size) * rnd(.8, 1.4));
      return;
    }
    if (kind === 'air') {
      // Each bubble clear of the others, a film of liquid between (touching, two bubbles would be one).
      const w = (.015 + .025 * size) * (1 + .25 * Math.min(k, 6)), put = [], rad = (z) => (a + (b - a) * z) * (d.glass.open ? 1 : .7);
      for (let i = 0, n = 3 + rnd(5) | 0, tries = 0; put.length < n && tries < 40; tries++) {
        const t = rnd(6.283), q = w * Math.sqrt(Math.random()), z = rnd(.08, .4) * Math.max(.4, size), bx = x + q * Math.cos(t), by = y + q * Math.sin(t), br = rad(z);
        if (put.some((o) => Math.hypot(o.x - bx, o.y - by) < 1.35 * (o.r + br))) continue;
        put.push({ x: bx, y: by, r: br }); S.drop(d, bx, by, 'air', null, z);
      }
      return;
    }
    const j = (k ? .08 : .3) * r0;
    S.drop(d, x + rnd(-j, j), y + rnd(-j, j), kind, ink, size * rnd(.8, 1.2), Math.min(12, k + 1));
    if (!k && Math.random() < .35) { const t = rnd(6.283), q = r0 * rnd(1.3, 1.9); S.drop(d, x + q * Math.cos(t), y + q * Math.sin(t), kind, ink, size * rnd(.12, .3)); }
  };

  /* ----- the autopilot: it makes a slide, cooks it in the projector, then changes it ----- */
  const A = S.auto = { phase: 'idle', t: 0, queue: [], clock: 0 };
  // Where the drops of one layer go: scattered, gathered in the middle, a spray of dots, or a big pair side by side.
  const compose = () => {
    const K = kit(), [hw, hh] = E.window, m = .05, out = [];
    // Alcohol is mostly clear: what it does is push the colour around it away.
    const ink = (kind) => kind === 'oil' ? LL.absorb(pick(K.oil), LL.OIL_DYE * rnd(.7, 1.2))
      : kind === 'alcohol' ? LL.absorb(Math.random() < .7 ? 'clear' : pick(K.water), LL.WATER_DYE * rnd(.5, 1))
      : kind === 'dye' ? LL.raw(pick(K.water), rnd(.7, 1.2)) : LL.absorb(pick(K.water), LL.WATER_DYE * rnd(.7, 1.3));
    // A drop of raw dye is small (a fifth the area of a drop of water at the same size): the autopilot gives it six times
    // the size, so a layer of mostly dye still spreads to the edges.
    const at = (x, y, kind, size) => out.push({ x: .5 + x, y: .5 + y, kind, size: kind === 'dye' ? size * 6 : size, ink: ink(kind) });
    // Raw dye from the bottle and oil (tinted with candle dye, or clear), which never mix: their edges stay sharp however
    // they are squeezed and stirred, where water, dye and alcohol alone run together into smooth gradients. A little
    // rubbing alcohol to push it all about, and a little water.
    const any = () => [rnd(-1, 1) * (hw - m), rnd(-1, 1) * (hh - m)], kind = (p = .1) => { const u = Math.random(); return u < .45 ? 'dye' : u < .85 ? 'oil' : u < .85 + p ? 'alcohol' : 'water'; };
    const style = pick(['scatter', 'scatter', 'cluster', 'dots', 'pair']);
    // Plenty of it: a layer is meant to spread to the slide's edges once the next glass is on.
    if (style === 'scatter') for (let i = 0, n = 10 + rnd(8) | 0; i < n; i++) at(...any(), kind(), rnd(1.4, 2.8));
    else if (style === 'cluster') { const c = [rnd(-.3, .3) * hw, rnd(-.3, .3) * hh]; for (let i = 0, n = 8 + rnd(6) | 0; i < n; i++) at(c[0] + rnd(-.14, .14), c[1] + rnd(-.12, .12), kind(), rnd(1.4, 2.6)); for (let i = 0; i < 4; i++) at(...any(), kind(), rnd(1, 2)); }
    else if (style === 'dots') for (let i = 0, n = 26 + rnd(18) | 0; i < n; i++) at(...any(), kind(), rnd(.6, 1.5));
    else { const y = rnd(-.3, .3) * hh, g = rnd(.05, .09); at(-g, y, 'dye', rnd(2.4, 3)); at(g, y, 'oil', rnd(2.4, 3)); for (let i = 0, n = 7 + rnd(6) | 0; i < n; i++) at(...any(), kind(), rnd(1.2, 2.2)); }
    // And a drop of raw dye on most of what water there is, to bleed its colour through it.
    for (const p of out.filter((p) => p.kind === 'water' && Math.random() < .6)) out.push({ ...p, kind: 'dye', size: rnd(.5, 1.2), ink: ink('dye'), x: p.x + rnd(-.01, .01), y: p.y + rnd(-.01, .01) });
    return out;
  };
  // One layer's worth of drops, [when, what], on the autopilot's own clock: onto whatever layer is on top. The slide,
  // its sheets and its cover are yours; the autopilot only adds drops to an empty one, and plays what you've built.
  const plan = () => { const q = []; let t = .5; for (const p of compose()) { q.push([t, () => S.drop(top(), p.x, p.y, p.kind, p.ink, p.size)]); t += rnd(.1, .4); } return q; };
  S.autoOn = () => { A.phase = 'idle'; A.layers = E.dishes.length; };
  // Whether a sheet is still coming down on the layer under it (within a percent is down).
  const settling = () => E.dishes.some((d) => !d.glass.open && Math.abs(d.glass.h - d.glass.target) > .01 * d.glass.target);
  // With music on, how closely the autopilot follows it (0..1), and its moves: they wait for the next hit (never more
  // than wait seconds), strong hits are a fingertip on the glass, and a surge is a burst of hands, or the slide change.
  const follow = () => S.music.groove.on ? set.autoMusic : 0;
  const tap = (k = 1) => { const [hw, hh] = E.window; S.dents.push({ x: .5 + rnd(-.6, .6) * hw, y: .5 + rnd(-.6, .6) * hh, r: rnd(.03, .06), depth: 0, target: k, hold: rnd(.08, .25), k: 14 }); };
  const perform = (dt) => {
    const g = S.music.groove, m = follow(), P = LL.GROOVE, sp = (.4 + 1.6 * set.autoPace) * (1 + m * (g.pace - 1)), sl = S.slide;
    // An open slide: an empty top layer gets a layer's worth of drops, then the autopilot waits for you to cover it.
    if (sl.stage === 'open') {
      // (A sheet you lay is a new empty layer on top: it gets its drops too, once the sheet has settled.)
      if (A.layers !== E.dishes.length && !settling()) { A.layers = E.dishes.length; A.phase = 'idle'; }
      if (A.phase !== 'build' && A.phase !== 'wait' && !settling()) { A.queue = top().coverage < .03 ? plan() : []; A.t = 0; A.phase = A.queue.length ? 'build' : 'wait'; }
      if (A.phase === 'build') {
        A.t += dt * sp;
        // On the beat: what is due waits for the next hit, or until it has waited long enough.
        const late = A.queue.length ? A.t - A.queue[0][0] : 0, go = !m || g.hit || late > P.wait * sp * m;
        if (go) while (A.queue.length && A.queue[0][0] <= A.t) A.queue.shift()[1]();
        if (!A.queue.length) A.phase = 'wait';
      }
      return;
    }
    if (sl.stage !== 'sealed') return;   // the cover still settling
    // Covered: into the projector once (taken out after, it stays out), then play it for as long as you let it.
    if (A.phase !== 'cook') { A.phase = 'cook'; A.t = 0; if (!sl.projecting) S.project(true); }
    A.t += dt;
    // Now and then a hand: a fingertip pressed on the glass and let go (the gap snaps back and air fingers in), or a hot
    // tip held to one spot. A strong hit is a fingertip; a surge in the music, a burst of hands.
    if (m && g.hit > P.accent && Math.random() < m * .35 && S.time - (A.tapped ?? -9) > .5) { A.tapped = S.time; tap(.5 + .5 * g.hit); }
    if (m && g.surge) { for (let i = 0, n = 2 + rnd(2) | 0; i < n; i++) tap(); const [hw, hh] = E.window; S.heats.push({ x: .5 + rnd(-.5, .5) * hw, y: .5 + rnd(-.5, .5) * hh, r: rnd(.025, .04), rate: .2, life: rnd(2, 4) }); }
    A.clock -= dt * sp; if (A.clock <= 0 && (!m || g.hit || A.clock < -P.wait * m)) {
      A.clock = rnd(6, 16); const [hw, hh] = E.window, x = .5 + rnd(-.7, .7) * hw, y = .5 + rnd(-.7, .7) * hh;
      if (Math.random() < .5) S.dents.push({ x, y, r: rnd(.03, .07), depth: 0, target: 1, hold: rnd(.4, 1.6), k: rnd(3, 7) });
      else S.heats.push({ x, y, r: rnd(.02, .04), rate: .15, life: rnd(1.5, 4) });
    }
  };
  S.heats = [];   // hot tips the autopilot holds to the glass

  /* ----- each frame, before the solver ----- */
  const spk = S.speaker = { bass: { x: 0, v: 0, g: 0, rate: 0 }, mid: { x: 0, v: 0, g: 0, rate: 0 }, axis: rnd(6.283) };
  // The cone (x), and the glass riding it (g): pressed in as fast as the cone goes, let up over up to tau seconds.
  const cone = (C, level, dt, down, up) => {
    const w = LL.SPEAKER.response, g0 = C.g; for (let k = 0, n = 8; k < n; k++) { const s = dt / n; C.v += (w * w * (level - C.x) - 1.7 * w * C.v) * s; C.x += C.v * s; }
    C.g += (C.x - C.g) * (1 - Math.exp(-dt / (C.x > C.g ? down : up))); C.rate = (C.g - g0) / dt;
  };
  const speaker = (dt) => {
    const L = S.music.levels, K = LL.SPEAKER, [hw, hh] = E.window, r = K.reach * Math.min(hw, hh), amp = set.speaker * K.depth;
    cone(spk.bass, S.music.src ? L.band : 0, dt, 1e-3, K.lift); cone(spk.mid, S.music.src ? L.mid : 0, dt, K.sway, K.sway); spk.axis += dt * K.turn * 6.283;
    if (amp <= 0) return;
    const ax = Math.cos(spk.axis) * r * .6, ay = Math.sin(spk.axis) * r * .6, b = spk.bass.rate * amp, m = spk.mid.rate * amp * K.rock;
    for (const d of E.dishes) {
      if (d.glass.open) continue;   // nothing on the drops yet for the cone to press
      if (Math.abs(b) > 1e-3) d.presses.push({ x: .5, y: .5, r, rate: b });
      if (Math.abs(m) > 1e-3) { d.presses.push({ x: .5 + ax, y: .5 + ay, r: r * .6, rate: m }); d.presses.push({ x: .5 - ax, y: .5 - ay, r: r * .6, rate: -m }); }
    }
  };
  S.update = (dt) => {
    // The slide turns while it's in the gate.
    if (S.slide.projecting) E.spin = (E.spin + dt * set.spin * LL.SLIDE.spin * Math.PI / 30) % (2 * Math.PI);
    S.time += dt; const s = S.slide, sealed = s.stage !== 'open';
    for (const d of E.all) { d.presses = []; d.pours = []; d.stirs = []; }
    S.music.listen(dt); speaker(dt);
    S.touches = [];
    const win = LL.SLIDE.mounts[set.mount] || LL.SLIDE.mounts['35 mm']; if (E.window[0] !== win[0] || E.window[1] !== win[1]) E.setWindow(win);
    // Each layer's glass settling: its gap closes toward where the weight on it leaves it, fast at first (evenly in the
    // gap's logarithm: the liquid spreads by the same share each moment), easing in.
    let settling = false;
    for (const d of E.dishes) {
      const G = d.glass, h0 = G.h, k = Math.exp(-dt / G.tau);
      // Full: the liquid has met the edges and the glass rests on it. (The measure is a few frames old; what spreads
      // past it in the meantime is pushed out at the edge, as on a real slide.)
      if (G.fill && d.coverage >= LL.SLIDE.full && G.h > G.target) G.target = G.h;
      G.h = Math.abs(G.h - G.target) < .003 ? G.target : G.target * Math.pow(G.h / G.target, k); G.dh = (G.h - h0) / dt;
      if (G.h !== G.target) settling = true;
      if (!G.open) G.wet = Math.max(G.wet, d.coverage || 0);
      // Its volume, once the glass has settled on it (the measure is a few frames old, so after a moment): from then
      // on its liquid can only be lost to steam, or pushed apart, never made.
      G.still = G.h === G.target && !G.open ? (G.still || 0) + dt : 0; if (!G.still) G.vol = G.ref = 0; else if (G.still > .6 && !G.vol) G.vol = G.ref = d.coverage;
      // And what it has held lately (over LL.SLIDE.lately s): steam that vents takes a little liquid with it for good, and
      // the boiling is held against this, not against what the layer started with.
      if (G.ref) G.ref += (d.coverage - G.ref) * (1 - Math.exp(-dt / LL.SLIDE.lately));
      // A sheet of cellophane under this layer: once hot its ridges creep. (The heat also cooks it where it is hot,
      // deepening and bending its ridges for good: cook.wgsl.)
      const w = d.sheet?.w;
      if (w) { const hot = Math.max(0, Math.min(1, (E.heat.max - .35) / .75)); w.dph = LL.SLIDE.ridges.creep * hot; w.ph += w.dph * dt; }
    }
    if (s.stage === 'covering' && !settling) { s.stage = 'sealed'; if (top().sheet) trap(top()); }   // (the glass coming down would squeeze it small)

    // Your hands.
    for (const [id, u] of S.user) {
      if (u.gone) S.user.delete(id);
      const p = E.toDish(null, u.sx, u.sy, set.zoom), from = u.last || p; u.last = p; u.age = (u.age || 0) + dt;
      const moved = Math.hypot(p[0] - from[0], p[1] - from[1]);
      if (u.tool === 'press') {
        if (!sealed) continue;
        if (!u.dent) { u.dent = { x: p[0], y: p[1], r: .03 + .05 * set.size, depth: 0, target: 1, k: 6, force: LL.SLIDE.hand.press }; S.dents.push(u.dent); }
        u.dent.x = p[0]; u.dent.y = p[1]; u.dent.target = 1;
      } else if (u.tool === 'heat' || u.tool === 'cool') S.touches.push({ x: p[0], y: p[1], r: .02 + .04 * set.size, rate: u.tool === 'heat' ? LL.SLIDE.hand.heat : -LL.SLIDE.hand.cool });
      else {   // a dropper: a drop as you press, another every half second you hold, and one every so often as you drag
        // Held still, each drop lands in the last and the puddle grows; dragged, each is a fresh one.
        if (moved > .003) u.held = 0;
        u.drip = (u.drip ?? 0) - dt - moved * 9;
        if (u.drip <= 0) { u.drip = .45; u.held = (u.held ?? -1) + 1; S.hand(sealed ? E.dishes[Math.min(u.layer ?? 99, E.dishes.length - 1)] : top(), p[0], p[1], u.tool, u.ink, set.size * 1.2, u.held); }
      }
    }
    if (set.auto) perform(dt);
    S.dim = Math.max(0, S.dim - dt / .7);

    // A fingertip on the glass bends it in, pushing liquid out from under it; let go, the glass springs back and draws
    // it in again, and where gas is nearest, gas comes first, in fingers. Every layer feels it.
    S.dents = S.dents.filter((n) => {
      if (n.hold !== undefined) { n.hold -= dt; if (n.hold <= 0) n.target = 0; }
      const d0 = n.depth; n.depth += (n.target - n.depth) * (1 - Math.exp(-dt * (n.target > n.depth ? n.k : n.k * .6)));
      const rate = (n.force ?? .6) * (n.depth - d0) / dt;
      if (Math.abs(rate) > 1e-3) for (const d of E.dishes) if (!d.glass.open) d.presses.push({ x: n.x, y: n.y, r: n.r, rate });
      return n.target > 0 || n.depth > .01;
    });
    S.pushes = S.pushes.filter((n) => { n.life -= dt; n.d.presses.push({ x: n.x, y: n.y, r: n.r, rate: n.rate }); return n.life > 0; });
    S.heats = S.heats.filter((n) => { n.life -= dt; S.touches.push({ x: n.x, y: n.y, r: n.r, rate: n.rate }); return n.life > 0; });
    for (const [d, p] of S.queued.splice(0)) if (d.pours.length < 16) d.pours.push(p); else S.queued.push([d, p]);   // the rest wait a frame
  };
  // A tap shorter than a frame still counts: a hand let go before the show has seen it stays for one update.
  S.letGo = (id) => { const u = S.user.get(id); if (u?.dent) u.dent.target = 0; if (u && u.age === undefined) u.gone = true; else S.user.delete(id); };

  /* ----- the physics, the heat and the light ----- */
  // A direction in the gate, as it lies on the turned slide.
  S.gateToSlide = ([x, y]) => { const c = Math.cos(E.spin), s = Math.sin(E.spin); return [c * x + s * y, c * y - s * x]; };
  S.physics = (d) => {
    // Explicit tension is stable only up to a limit (past it, still edges grow a comb): .0004, the same as the liquid light
    // show's, is the most the slider gives. Liquid against gas pulls hardest; oil against water about two thirds as hard.
    const s = S.slide, upright = s.projecting && s.stage !== 'open', sig = .00012 + .00028 * set.tension;
    // A sealed layer never gains liquid: what the grid's edges would make of it from nothing is turned back to gas at
    // its edges, a little each moment (fix). Never the other way: liquid made back would take the colour of wherever
    // it was made, and liquid lost at the slide's edge would come back as the dye in the middle.
    const G = d?.glass, v = G?.vol, err = v ? Math.max(0, (d?.coverage ?? 0) - v) : 0;
    // Boiling against condensing, moment to moment: a layer's bubbles condense, all told, as fast as they boil (the sums
    // of how hard they could, from the engine). Steam is born on the hottest glass and dies on the cooler, and the layer
    // as a whole neither swells nor shrinks (steam that only swelled would push the liquid out at the slide's edge, which
    // a real slide's meniscus holds). Until it has given LL.SLIDE.steam of the slide to its bubbles (against what it has
    // held lately) it may boil a little more, so the steam builds to that first. Where there is too little cooler steam
    // to condense it all (a slide hot all over), the steam it can't lose raises the pressure in the sealed gap, and with
    // it the boiling point: it boils less instead.
    const r = G?.ref, calm = d && (d.sheet || E.dishes[E.dishes.indexOf(d) + 1]?.sheet) ? LL.SLIDE.ridges.calm : 1;
    const st = d?.steam, room = r ? Math.max(0, Math.min(1, 1 - Math.max(0, r - (d?.coverage ?? 0)) / r / LL.SLIDE.steam)) : 0;
    const B = st?.boil || 0, C = st?.condense || 0, M = LL.SLIDE.condense;
    // Off the boil (out of the gate, or the lamp turned down), steam just condenses, at its own rate.
    let boil = LL.SLIDE.boil, condense = Math.max(boil * (C > 1e-5 ? Math.min(M, B / C) : 1), .8 * (1 - Math.min(1, E.heat.boil * 2)));
    if (B > 1e-5) boil = Math.min(boil, condense * C / B * (1 + room));
    return {
      // Gravity at its real strength for the gap: a bubble rises about a seventh of the slide a second (rho*g*h^2/12mu).
      // Drag is high: the gap is a twentieth of a millimetre. Cold liquid is far stiffer still (cold); heat thins water,
      // and oil much more (thinWater, thinOil, per unit of temperature).
      drag: 320, visc: .00002, sigmaOil: sig * .65, sigmaGas: sig, gravity: upright ? 6 : 0, marangoni: .15, boil, condense, fix: LL.SLIDE.fix * err / Math.max(v || 1, .02),
      // meniscus: how hard the curve of each edge across the gap pulls bubbles and oil toward the heat (see forces.wgsl).
      meniscus: 2000, arms: LL.SLIDE.arms, convect: LL.SLIDE.convect, channel: .02, fierce: LL.SLIDE.fierce * calm, sparks: LL.SLIDE.sparks * calm, steer: LL.SLIDE.ridges.steer, finger: set.finger, cook: LL.SLIDE.ridges.cook, bend: LL.SLIDE.ridges.bend, sealed: G && !G.open && G.still > .6 ? 1 : 0, up: S.gateToSlide(LL.SLIDE.up), oilVisc: 1.5 + 8 * set.oilThick, thinWater: 1.2, thinOil: 2.3, cold: 20, expand: .3, nucleate: .008,
      dye: set.dye, gap: .6 + .9 * set.gap,
      // Alcohol in the water: it pulls a third as hard as water does (alcSoft: how much tension it takes away, all
      // alcohol), so where it meets water the edge is dragged toward the water (alcMarangoni); it boils at 78 °C
      // (alcBoil, as a temperature) and boils away (alcGone, per second, boiling hard).
      alcSoft: .65, alcMarangoni: 1.2, alcBoil: .725, alcGone: .25,
    };
  };
  // The lamp heats only a slide in the gate; the fan cools it either way, and it cools by itself on the bench.
  // The glass has some mass: it warms over half a minute or so to boiling, and then on, slower, for a minute more, the
  // water on it boiling harder all the while (span: how far past boiling the glass runs at a full boil).
  // The lamp's hot spot: off the middle of the gate, and so, on the turning slide, going round it.
  const lampAt = () => [set.lampOff * LL.SLIDE.lampOff, 0];
  S.heat = () => ({ lampOff: S.gateToSlide(lampAt()), power: S.slide.projecting ? .008 + .032 * set.heat : 0, cooling: .004 + .015 * set.fan, conduction: .0003, glass: .4, latent: .06, span: .3, alcBoil: .725, hot: .5, touches: S.touches });
  S.optics = () => ({
    zoom: set.zoom, pan: [0, 0], lampOff: lampAt(), lens: set.lens, density: 1, focus: set.focus, gain: 1, shimmer: 1, hot: .3,
    brightness: set.brightness * (1 - S.dim), lamp: kit().lamp, grain: set.grain * .06, bloom: .2, celloBend: 1, dye: 1, refract: .00025, gather: .0085,
  });
  // For the tray: degrees, from the glass's temperature (0 the room, 1 boiling water).
  S.degrees = (t) => Math.round(20 + 80 * t);
  return S;
};
