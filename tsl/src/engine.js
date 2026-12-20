// three.js TSL engine: the same dishes, solver and light path as src/gpu/engine.js, written as TSL compute nodes and run by
// three's WebGPURenderer. It keeps the engine interface show.js and ui.js use (E.start, E.step, E.render, E.toDish …), so
// they are unchanged copies. Kernels live in ./kernels; each is a builder that bakes a dish's sizes into a compute node.
import * as THREE from 'three/webgpu';
import { storage, instancedArray, Fn, globalId, atomicStore, uint } from 'three/tsl';
import * as K from './kernels/sim.js';
import * as O from './kernels/optics.js';
import { dishParams, DISH_VEC4 } from './kernels/common.js';

const { MAXP } = K;

export async function createTSLEngine(canvas) {
  if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  await renderer.init();
  // The sim needs storage textures, workgroup memory and atomics, which three's WebGL 2 backend can't offer.
  if (!renderer.backend.isWebGPUBackend) throw new Error('three.js fell back to WebGL 2, which has no compute shaders.');
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // finish does its own gamma: pass its values straight through
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setPixelRatio(1); renderer.setClearColor(0x000000, 0);
  // The oil fraction needs 32-bit floats: a half float rounds the sharpener's tiny moves away near pure oil but keeps them
  // near pure water, and that one-sided rounding steadily dissolves small drops. three requests every feature on offer.
  const f32 = renderer.hasFeature('float32-filterable');
  const device = renderer.backend.device;

  /* ---------- resources ---------- */
  const tex = (w, h, phase = false) => {
    const t = new THREE.StorageTexture(w, h);
    t.type = phase && f32 ? THREE.FloatType : THREE.HalfFloatType; t.format = THREE.RGBAFormat; t.generateMipmaps = false;
    t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.w = w; t.h = h;
    return t;
  };
  const target = (n) => { const r = new THREE.RenderTarget(n, n, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); return r; };
  const vec4s = (count) => new THREE.StorageBufferAttribute(new Float32Array(count * 4), 4);
  const dispose = (...o) => o.forEach((x) => x?.dispose?.());
  const cam = new THREE.OrthographicCamera();   // the drop quads place themselves in clip space; this only satisfies render()
  const quad = new THREE.PlaneGeometry(2, 2);

  /* ---------- one glass dish ---------- */
  class Dish {
    constructor(nv, nd) {
      this.angle = 0; this.omega = 0; this.lastOmega = 0; this.tilt = [0, 0]; this.scale = 1; this.curve = undefined;
      this.presses = []; this.pours = []; this.stirs = []; this.sprays = []; this.coverage = .4; this.base = [.1, .1, .1];
      this.glass = { h: 1, dh: 0, a: [0, 0], da: [0, 0] }; this.speaker = new Array(12).fill(0);
      this.Pattr = vec4s(DISH_VEC4); this.uni = this.Pattr.array; this.U = dishParams(storage(this.Pattr, 'vec4', DISH_VEC4).toReadOnly());
      this.Qattr = vec4s(33); this.puni = this.Qattr.array; this.Q = storage(this.Qattr, 'vec4', 33).toReadOnly();
      this.Aattr = vec4s(MAXP); this.Battr = vec4s(MAXP); this.freeParticles();
      this.partA = storage(this.Aattr, 'vec4', MAXP); this.partB = storage(this.Battr, 'vec4', MAXP);
      this.counter = instancedArray(1, 'uint').toAtomic();
      this.seedAttr = vec4s(7); this.seedP = storage(this.seedAttr, 'vec4', 7).toReadOnly();
      this.cone = tex(128, 128); this.cur = 0;
      this.dropGeo = new THREE.InstancedBufferGeometry(); this.dropGeo.index = quad.index; this.dropGeo.setAttribute('position', quad.attributes.position); this.dropGeo.instanceCount = MAXP;
      this.alloc(nv, nd);
    }
    freeParticles() {
      const a = this.Aattr.array; a.fill(0); for (let i = 0; i < MAXP; i++) a[i * 4 + 3] = -1; this.Aattr.needsUpdate = true;
    }
    alloc(nv, nd) {
      const old = this.S ? { S: this.S, W: this.W[this.cur], O: this.O[this.cur], V: this.vel } : null;
      const prev = [this.S, this.S2, ...(this.W || []), ...(this.O || []), this.vel, this.ustar, this.C, this.pv, this.b1, this.b1w, this.b2, this.b2w, this.b3, this.b3w, this.lens, this.dc, this.dd];
      const prevNodes = this.K ? [...Object.values(this.K).flat(2), this.reduceNode] : [];
      this.nv = nv; this.nd = nd;
      this.S = tex(nd, nd, true); this.S2 = tex(nd, nd, true); this.W = [tex(nd, nd), tex(nd, nd)]; this.O = [tex(nd, nd), tex(nd, nd)]; this.cur = 0;
      this.vel = tex(nv, nv); this.ustar = tex(nv, nv); this.C = tex(nv, nv);
      this.pv = tex(nd, nd); this.b1 = tex(nd >> 1, nd >> 1); this.b1w = tex(nd >> 1, nd >> 1); this.b2 = tex(nd >> 2, nd >> 2); this.b2w = tex(nd >> 2, nd >> 2);
      this.b3 = tex(nd >> 4, nd >> 4); this.b3w = tex(nd >> 4, nd >> 4); this.lens = tex(nd, nd);
      this.dc = target(nd); this.dd = target(nd);
      const oldLevels = this.levels || [];
      this.levels = [];
      for (let n = nv; ; n >>= 1) { this.levels.push({ n, p: instancedArray(n * n, 'float'), b: instancedArray(n * n, 'float'), c: instancedArray(n * n, 'float') }); if (n <= 16 || n % 2) break; }
      this.build();
      if (old) {   // quality change: carry the picture over
        const once = [K.resample(old.S, this.S, nd), K.resample(old.W, this.W[0], nd), K.resample(old.O, this.O[0], nd), K.resample(old.V, this.vel, nv)];
        renderer.compute(once); once.forEach((n) => n.dispose());
        device.queue.onSubmittedWorkDone().then(() => { dispose(...prev, ...prevNodes); oldLevels.forEach((l) => [l.p, l.b, l.c].forEach((b) => b.value.dispose?.())); });
      } else { const c = K.clearTex(this.vel, nv); renderer.compute(c); c.dispose(); }
      for (const n of E.composites.values()) n.dispose(); E.composites.clear();
    }
    // Every kernel this dish runs, built once per size. Ping-ponged textures get one node per direction.
    build() {
      const L = this.levels, nd = this.nd;
      const blur = (from, to, d) => O.blur(from, to, to.w, to.h, d);
      this.K = {
        cone: K.coneK(this), coarse: K.coarse(this), forces: K.forces(this), rhs: K.rhs(this), project: K.project(this),
        red: L.map((l) => K.smooth(l, 0)), black: L.map((l) => K.smooth(l, 1)),
        restrict: L.slice(0, -1).map((l, i) => K.restrict(l, L[i + 1])), prolong: L.slice(0, -1).map((l, i) => K.prolong(l, L[i + 1])),
        bottom: K.bottom(L[L.length - 1]), clearP: K.clearBuf(L[0].p, L[0].n * L[0].n),
        transport: [K.transport(this, 0), K.transport(this, 1)], sharpen: K.sharpen(this),
        advance: K.advance(this), spawn: [K.spawn(this, 0), K.spawn(this, 1)], seed: [K.seed(this, this.seedP, 0), K.seed(this, this.seedP, 1)],
        compose: O.compose(this), lens: O.lens(this),
        blurs: [blur(this.pv, this.b1w, [1.6 / nd, 0]), blur(this.b1w, this.b1, [0, 1.6 / nd]), blur(this.b1, this.b2w, [4.2 / nd, 0]), blur(this.b2w, this.b2, [0, 4.2 / nd]),
          blur(this.b2, this.b3w, [.0065, 0]), blur(this.b3w, this.b3, [0, .0065]), blur(this.b3, this.b3w, [.0065, 0]), blur(this.b3w, this.b3, [0, .0065])],
        clearVel: K.clearTex(this.vel, this.nv),
      };
      this.reduceNode = null;
      // The particles drawn at grid resolution: coverage takes the max, dye adds up.
      (this.dropScenes || []).forEach((sc) => sc.material.dispose());
      const A = storage(this.Aattr, 'vec4', MAXP).toReadOnly(), B = storage(this.Battr, 'vec4', MAXP).toReadOnly();
      this.dropScenes = ['cover', 'dye'].map((which) => {
        const m = O.dropsMaterial(THREE.MeshBasicNodeMaterial, A, B, nd, which);
        m.blending = THREE.CustomBlending; m.blendSrc = m.blendDst = THREE.OneFactor; m.blendEquation = which === 'cover' ? THREE.MaxEquation : THREE.AddEquation;
        const mesh = new THREE.Mesh(this.dropGeo, m); mesh.frustumCulled = false; const sc = new THREE.Scene(); sc.add(mesh); sc.material = m; return sc;
      });
    }
    seed(o) {
      const a = this.seedAttr.array; a.fill(0); a.set([o.seed, o.scale, o.oil, 0], 0); o.water.forEach((c, i) => a.set(c, 4 + i * 4)); o.oils.forEach((c, i) => a.set(c, 16 + i * 4));
      this.seedAttr.needsUpdate = true;
      renderer.compute([this.K.seed[this.cur], this.K.clearVel, this.K.clearP]);
      this.freeParticles();
    }
    pack(dt, time, k) {
      const f = this.uni, G = this.glass, acc = Math.max(-14, Math.min(14, (this.omega - this.lastOmega) / dt)); this.lastOmega = this.omega;
      const pours = this.pours.slice(0, 16), stirs = this.stirs.slice(0, 8), presses = this.presses.slice(0, 16);
      f.fill(0);
      f.set([this.nv, this.nd, dt, time + (this.phase || 0)], 0); f.set([k.drag, k.visc, k.sigma, k.heat], 4); f.set([this.omega, acc, k.swirl, k.marangoni], 8);
      f.set([this.tilt[0] * k.gravity, this.tilt[1] * k.gravity, G.h, G.dh], 12); f.set([G.a[0], G.a[1], G.da[0], G.da[1]], 16);
      f.set([this.curve ?? k.curve, k.oilVisc, k.evap, this.fade || k.fade], 20); f.set([...this.base, this.bias || 0], 24); f.set([k.fine ? 1 : 0, pours.length, stirs.length, presses.length], 28);
      pours.forEach((p, i) => f.set([p.x0, p.y0, p.x, p.y, p.r, p.type, p.amount, p.seed, ...p.color, 0], 32 + i * 12));
      stirs.forEach((s, i) => f.set([s.x, s.y, s.vx, s.vy, s.r, s.k, 0, 0], 224 + i * 8));
      presses.forEach((p, i) => f.set([p.x, p.y, p.r, p.rate], 288 + i * 4));
      f.set(this.speaker, 352);
      const bl = (this.blooms || []).slice(0, 24); f[364] = bl.length; f[365] = k.linger;
      bl.forEach((b, i) => f.set([b.x, b.y, b.R0, b.R1, b.Rm, b.core, b.ring, b.seed, ...b.ink, b.amp, b.bead, 0, 0, 0], 368 + i * 16));
      this.Pattr.needsUpdate = true;
      const q = this.puni, sp = this.sprays.slice(0, 8); q.fill(0); q.set([dt, MAXP, sp.length, time], 0);
      sp.forEach((s, i) => q.set([s.x, s.y, s.r, Math.min(256, s.n), ...(s.color || [0, 0, 0]), s.kind, s.seed ?? Math.random() * 99, s.rmin, s.rmax, s.fromOil ? 1 : 0, s.rate || 0, 0, 0, 0], 4 + i * 16));
      this.Qattr.needsUpdate = true;
      return sp.length;
    }
    // The frame's solver work, appended to one list: three runs the whole list in a single compute pass.
    step(list, sprays) {
      const k = this.K, L = this.levels, c = this.cur;
      list.push(k.cone, k.coarse, k.forces, k.rhs);
      // Multigrid V-cycles, warm-started from the last step's pressure.
      const smooth = (i, n) => { for (let j = 0; j < n; j++) list.push(k.red[i], k.black[i]); };
      for (let v = 0; v < E.vcycles; v++) {
        for (let i = 0; i < L.length - 1; i++) { smooth(i, 2); list.push(k.restrict[i]); }
        list.push(k.bottom);
        for (let i = L.length - 2; i >= 0; i--) { list.push(k.prolong[i]); smooth(i, 2); }
      }
      list.push(k.project, k.transport[c]);
      this.cur = 1 - c;
      list.push(k.sharpen, k.advance);
      if (sprays) list.push(k.spawn[this.cur]);
    }
    drops() {
      renderer.setRenderTarget(this.dc); renderer.render(this.dropScenes[0], cam);
      renderer.setRenderTarget(this.dd); renderer.render(this.dropScenes[1], cam);
    }
    optics(list) { list.push(this.K.compose, ...this.K.blurs, this.K.lens); }
  }

  /* ---------- GPU sums, read back a few frames late ---------- */
  const sums = instancedArray(4, 'uint').toAtomic();
  const clearSums = Fn(() => { atomicStore(sums.element(globalId.x), uint(0)); })().compute([1, 1, 1], [4, 1, 1]);
  let readBusy = false;
  const RSCALE = [256, 256, 32, 256];   // upper dish, lower dish, picture, middle dish

  /* ---------- engine ---------- */
  const TIERS = [
    { name: 'Ultra', nv: 512, nd: 1536, px: 1600, fine: true }, { name: 'High', nv: 384, nd: 1280, px: 1300, fine: true },
    { name: 'Medium', nv: 256, nd: 1024, px: 1000, fine: true }, { name: 'Low', nv: 192, nd: 768, px: 760, fine: false }, { name: 'Lowest', nv: 128, nd: 512, px: 560, fine: false }];
  const info = device.adapterInfo || {};
  const E = {
    renderer, device, TIERS, tier: 1, exposure: 1.2, vcycles: 2, kind: 'webgpu', composites: new Map(),
    gpu: 'three.js TSL · ' + ([info.vendor, info.architecture].filter(Boolean).join(' ') || 'GPU') + (f32 ? '' : ' · 16-bit oil'),
  };
  const Gattr = vec4s(24), gu = Gattr.array, G = storage(Gattr, 'vec4', 24).toReadOnly();
  let p3 = false, scene = [], layerB, layerM, glowA, glowAw, glowB, glowBw, screenNodes = null, frame = 0, lost = false;
  renderer.onDeviceLost = (i) => { lost = true; console.warn('WebGPU device lost:', i?.api?.reason, i?.message); E.onLost?.({ reason: i?.api?.reason, message: i?.message }); };

  const size = () => {
    const t = TIERS[E.tier], r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const s = Math.min(dpr, t.px / Math.max(1, Math.min(r.width, r.height)));
    const w = Math.max(2, Math.round(r.width * s)), h = Math.max(2, Math.round(r.height * s));
    if (scene.length && canvas.width === w && canvas.height === h) return;
    renderer.setSize(w, h, false);
    const prev = [...scene, layerB, layerM, glowA, glowAw, glowB, glowBw], prevNodes = screenNodes ? [...screenNodes.all] : [];
    scene = [tex(w, h), tex(w, h)]; layerB = tex(w, h); layerM = tex(w, h);
    const aw = Math.max(2, (w / 4) | 0), ah = Math.max(2, (h / 4) | 0), bw = Math.max(2, (w / 12) | 0), bh = Math.max(2, (h / 12) | 0);
    glowA = tex(aw, ah); glowAw = tex(aw, ah); glowB = tex(bw, bh); glowBw = tex(bw, bh);
    // The glow: a bright-pass, blurred at a quarter and a twelfth of the picture. One set of nodes per scene buffer.
    const blur = (from, to, d) => O.blur(from, to, to.w, to.h, d);
    screenNodes = { all: [] };
    screenNodes.glow = scene.map((now) => [O.bright(now, w, h, glowA, aw, ah), blur(glowA, glowAw, [1.3 / aw, 0]), blur(glowAw, glowA, [0, 1.3 / ah]), K.resample(glowA, glowB, bw, bh),
      ...[1, 2].flatMap((i) => [blur(glowB, glowBw, [1.6 * i / bw, 0]), blur(glowBw, glowB, [0, 1.6 * i / bh])])]);
    screenNodes.luma = scene.map((now) => O.reduce(now, w, h, 1, 2, RSCALE[2], sums));
    screenNodes.finish = scene.map((now) => new THREE.QuadMesh(O.finishMaterial(THREE.MeshBasicNodeMaterial, G, now, glowA, glowB)));
    screenNodes.all.push(...screenNodes.glow.flat(), ...screenNodes.luma);
    screenNodes.mats = screenNodes.finish.map((q) => q.material);
    for (const n of E.composites.values()) n.dispose(); E.composites.clear();
    device.queue.onSubmittedWorkDone().then(() => { dispose(...prev, ...prevNodes); });
  };
  // Three nested clock glasses, smallest on top. The middle one is partly out of focus, so it runs a step coarser.
  const grids = (i) => { const t = TIERS[i], m = TIERS[Math.min(TIERS.length - 1, i + 1)]; return [[t.nv, t.nd], [m.nv, m.nd], [t.nv, t.nd]]; };
  // A picture on the lamp: a canvas from LL.paper, or null to take it away.
  const noPic = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); noPic.needsUpdate = true;
  let pic = null;
  E.setPicture = (cv) => {
    if (pic) pic.dispose(); pic = null;
    if (cv) {
      pic = new THREE.CanvasTexture(cv); pic.flipY = false; pic.colorSpace = THREE.NoColorSpace; pic.generateMipmaps = false;
      pic.minFilter = pic.magFilter = THREE.LinearFilter; pic.w = cv.width; pic.h = cv.height; pic.needsUpdate = true;
    }
    for (const n of E.composites.values()) n.dispose(); E.composites.clear();
  };
  E.setTier = (i) => { i = Math.max(0, Math.min(TIERS.length - 1, i)); if (i === E.tier && E.top) return; E.tier = i; if (E.top) grids(i).forEach((g, k) => E.all[k].alloc(...g)); size(); };
  E.start = (tier) => {
    E.tier = tier; E.all = grids(tier).map((g) => new Dish(...g)); [E.top, E.middle, E.bottom] = E.all;
    E.all.forEach((d, k) => { d.phase = k * 20; }); E.setLayers(E.layers || 1); size();
  };
  // How many dishes are on the lamp: the upper one alone, the upper on the lower, or all three. The ones set aside
  // keep their liquid, untouched, for when they come back. Alone, a dish fills the view.
  E.setLayers = (n) => {
    E.layers = n = Math.max(1, Math.min(3, Math.round(n) || 1)); if (!E.all) return;
    E.dishes = [[E.top], [E.top, E.bottom], E.all][n - 1];
    E.dishes.forEach((d, k) => { d.scale = [[1], [.9, 1], [.87, .935, 1]][n - 1][k]; });
  };
  E.resize = size;
  E.view = (zoom) => { const a = canvas.width / canvas.height; return a >= 1 ? [1 / zoom, 1 / zoom / a] : [a / zoom, 1 / zoom]; };
  E.toDish = (dish, sx, sy, zoom, pan) => {
    const o = dish.look || [0, 0], v = E.view(zoom), x = (sx - .5) * v[0] + pan[0] - o[0], y = (.5 - sy) * v[1] + pan[1] - o[1], c = Math.cos(-dish.angle), s = Math.sin(-dish.angle), k = dish.scale;
    return [(x * c - y * s) / k + .5, (x * s + y * c) / k + .5];
  };
  E.step = (dt, time, k) => {
    if (lost) return;
    // k: the physics, or a function giving each dish its own
    const c = (d) => ({ ...(typeof k === 'function' ? k(d) : k), fine: TIERS[E.tier].fine }), sp = E.dishes.map((d) => d.pack(dt, time, c(d)));
    const list = []; E.dishes.forEach((d, i) => d.step(list, sp[i])); renderer.compute(list);
  };

  // One composite pass: which dish, as which layer, over which picture, into which texture. Built once per combination.
  const composite = (d, layer, below, prev, out) => {
    const key = [E.all.indexOf(d), d.cur, layer, below.id, prev.id, out.id, (pic || noPic).id].join(':');
    let n = E.composites.get(key);
    if (!n) { n = O.composite({ G, d, cur: d.cur, layer, below, prev, out, pic: pic || noPic, w: out.w, h: out.h }); E.composites.set(key, n); }
    return n;
  };

  E.render = (time, v) => {
    if (lost) return;
    frame++; const T = E.top, M = E.middle, B = E.bottom, w = canvas.width, h = canvas.height, view = E.view(v.zoom);
    const edge = Math.max(.04, Math.min(.5, .17 * T.nd * view[0] / T.scale / w));
    gu.fill(0);
    gu.set([view[0], view[1], v.pan[0], v.pan[1], v.lens, v.density, time, v.feedback, v.gain, 0, v.tablet, E.exposure * v.brightness], 0);
    gu.set([...v.lamp[0], 0, ...v.lamp[1], 0, ...v.lamp[2], 0], 12);
    gu.set([v.grain, v.bloom, w, h, ...(v.ripple || [0, 0, 0, 0])], 24);
    // The sheet: its longer side is picSize across, in units of the upper dish (the lamp lies still under all three).
    if (pic) { const a = pic.w / pic.h, s = .5 * (v.picSize ?? 1); gu.set([a >= 1 ? s : s * a, a >= 1 ? s / a : s, 1, 0], 92); }
    // Per dish: angle, scale, out-of-focus mix, edge   gap   cone, dye, gather, refraction   highlight, lamp-lit, camera, wall
    //   offset xy, prism xy (d.look: where the moving glass carries the dish, and how its tipped liquid bends the view)
    const layer = (d, a, k, m) => [d.angle, d.scale, ...a, d.glass.h, d.curve ?? v.curve, d.glass.a[0], d.glass.a[1], d.speaker[0], ...k, ...m, ...(d.look || [0, 0, 0, 0])];
    const n = E.dishes.length;   // alone, the upper dish is lit by the lamp itself
    // Each dish's own dye strength and oil refraction scale its dye, gather, refraction and highlight.
    const own = (d) => (v.dishes || [])[E.all.indexOf(d)] || { lens: 1, dye: 1 };
    const Kd = (d, dye, g, r) => { const o = own(d); return [dye * o.dye, g * o.lens, r * o.lens]; };
    gu.set(layer(T, [0, edge], Kd(T, 1, .0085, .0011), [.05 * own(T).lens, n === 1 ? 1 : 0, 1, 0]), 32);   // 20 floats a layer
    gu.set(layer(M, [.25, .1], Kd(M, .75, .0072, .0011), [.025 * own(M).lens, 0, 0, 0]), 52);
    gu.set(layer(B, [.55, .2], Kd(B, .62, .0062, .0012), [0, 1, 0, 1]), 72);
    Gattr.needsUpdate = true;

    for (const d of E.dishes) d.drops();
    const list = [];
    for (const d of E.dishes) d.optics(list);
    const i = frame % 2, now = scene[i], prev = scene[1 - i];
    // Lower dish lit by the lamp, the middle one over that picture, the upper one over that, seen by the camera.
    if (n === 3) list.push(composite(B, 2, glowB, prev, layerB), composite(M, 1, layerB, prev, layerM), composite(T, 0, layerM, prev, now));
    else if (n === 2) list.push(composite(B, 2, glowB, prev, layerB), composite(T, 0, layerB, prev, now));
    else list.push(composite(T, 0, glowB, prev, now));
    list.push(...screenNodes.glow[i]);
    // Camera auto-exposure and liquid level: summed here, read back when the GPU is done.
    const meter = frame % 6 === 0 && !readBusy;
    const nT = T.nd, nB = B.nd, nM = M.nd;
    if (meter) {
      const red = (d, slot) => (d.reduceNode ||= O.reduce(d.S, d.nd, d.nd, 0, slot, RSCALE[slot], sums));
      list.push(clearSums, red(T, 0));
      if (n > 1) list.push(red(B, 1));
      if (n > 2) list.push(red(M, 3));
      list.push(screenNodes.luma[i]);
    }
    renderer.compute(list);
    renderer.setRenderTarget(null); screenNodes.finish[i].render(renderer);
    if (!p3) {   // three configures the canvas on its first draw and leaves it be: show it in display-p3, as the WGSL engine does
      p3 = true;
      try { canvas.getContext('webgpu').configure({ device, format: navigator.gpu.getPreferredCanvasFormat(), usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC, alphaMode: 'opaque', colorSpace: 'display-p3' }); } catch {}
    }

    if (meter) {
      readBusy = true;
      renderer.getArrayBufferAsync(sums.value).then((buf) => {
        const a = new Uint32Array(buf); readBusy = false;
        const disc = Math.PI * .485 * .485;
        if (T.nd === nT) T.coverage = a[0] / RSCALE[0] / (nT * nT * disc);
        if (B.nd === nB) B.coverage = a[1] / RSCALE[1] / (nB * nB * disc);
        if (M.nd === nM) M.coverage = a[3] / RSCALE[3] / (nM * nM * disc);
        E.luma = a[2] / RSCALE[2] / (w * h);
      }).catch(() => { readBusy = false; });
    }
    if (E.luma) { const want = Math.max(.4, Math.min(3, .76 / E.luma)); E.exposure += (want - E.exposure) * .02; }
  };

  /* ---------- for tests and the stats overlay ---------- */
  const half = (x) => { const s = x & 0x8000 ? -1 : 1, ex = (x >> 10) & 31, m = x & 1023; return ex === 0 ? s * m * 2 ** -24 : ex === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (ex - 15); };
  E.readTexture = async (t) => { const a = await renderer.backend.copyTextureToBuffer(t, 0, 0, t.w, t.h, 0); return a instanceof Uint16Array ? Float32Array.from(a, half) : new Float32Array(a); };
  E.readParticles = async (dish) => new Float32Array(await renderer.getArrayBufferAsync(dish.Aattr));
  E.finishWork = () => device.queue.onSubmittedWorkDone();
  return E;
}
