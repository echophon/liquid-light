// WebGPU engine for the slide projector: up to three layers of liquid between two flat glasses, each layer on a sheet of
// cellophane over the one below, and the glass's temperature under them all. Pressure is a variable-coefficient
// multigrid solve; coverage, brightness and heat are summed on the GPU. Kernels live in ./wgsl and share common.wgsl.
const KERNELS = ['coarse', 'forces', 'rhs', 'mg_smooth', 'mg_restrict', 'mg_prolong', 'mg_bottom', 'project', 'transport', 'sharpen',
  'blur', 'lens', 'absorb', 'heat', 'cello', 'cook', 'composite', 'bright', 'finish', 'reduce', 'resample', 'clear', 'fill'];
const FMT = 'rgba16float';
const HN = 128;              // the heat grid: the glass spreads heat far wider than this resolves
const UNI = 372;             // floats in one layer's uniforms (the Dish struct in common.wgsl)
const AIR = [0, 1, 1, 0];    // an empty slide: no oil, all gas, all of it air

export async function createGPUEngine(canvas) {
  if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU adapter.');
  if (adapter.info?.isFallbackAdapter || adapter.isFallbackAdapter || /swiftshader/i.test(adapter.info?.architecture || '')) throw new Error('Only a software WebGPU adapter.');
  // The phases need 32-bit floats: a half float rounds the sharpener's tiny moves away near 1 but keeps them near 0,
  // and that one-sided rounding steadily dissolves small drops. The heat needs them too: a frame's warming is smaller
  // than a half float can add.
  const f32 = adapter.features.has('float32-filterable');
  const device = await adapter.requestDevice({ requiredFeatures: f32 ? ['float32-filterable'] : [] });
  const PH = f32 ? 'rgba32float' : FMT, HT = f32 ? 'rgba32float' : FMT;
  const ctx = canvas.getContext('webgpu');
  const format = navigator.gpu.getPreferredCanvasFormat();
  const configure = () => { try { ctx.configure({ device, format, alphaMode: 'opaque', colorSpace: 'display-p3' }); } catch { ctx.configure({ device, format, alphaMode: 'opaque' }); } };
  configure();

  /* ---------- shaders ---------- */
  const base = new URL('./wgsl/', import.meta.url);
  const src = Object.fromEntries(await Promise.all(['common', ...KERNELS].map(async (k) => {
    const r = await fetch(new URL(k + '.wgsl', base)); if (!r.ok) throw new Error(`Missing shader ${k}.wgsl`); return [k, await r.text()];
  })));
  const module = async (name, phase) => {
    let code = src[name];
    if (phase) code = code.replace(/(sOut|dst): texture_storage_2d<rgba16float/, (_, v) => `${v}: texture_storage_2d<${PH}`);
    if (name === 'heat') code = code.replace('hOut: texture_storage_2d<rgba32float', `hOut: texture_storage_2d<${HT}`);
    const m = device.createShaderModule({ label: name, code: src.common + '\n' + code });
    const info = await m.getCompilationInfo(); const errs = info.messages.filter((x) => x.type === 'error');
    if (errs.length) { const off = src.common.split('\n').length; throw new Error(`Shader ${name}.wgsl: ` + errs.map((e) => `line ${e.lineNum - off}: ${e.message}`).join('; ')); }
    return m;
  };
  const P = {};
  const compute = async (key, name, entryPoint = 'main', constants, phase) => {
    P[key] = { key, pipe: await device.createComputePipelineAsync({ label: key, layout: 'auto', compute: { module: await module(name, phase), entryPoint, constants } }) };
  };
  const WRITES_PHASE = ['transport', 'sharpen', 'fill'], HALF = f32 ? undefined : { PH16: 1 };
  device.pushErrorScope('validation');
  await Promise.all([
    ...['coarse', 'forces', 'rhs', 'mg_restrict', 'mg_prolong', 'mg_bottom', 'project', 'transport', 'sharpen', 'blur', 'lens', 'absorb', 'heat', 'cello', 'cook', 'composite', 'bright', 'reduce', 'resample', 'clear', 'fill']
      .map((k) => compute(k, k, 'main', k === 'transport' ? HALF : undefined, WRITES_PHASE.includes(k))),
    compute('resamplePhase', 'resample', 'main', undefined, true),
    compute('red', 'mg_smooth', 'main', { COLOR: 0 }), compute('black', 'mg_smooth', 'main', { COLOR: 1 }),
    (async () => { const m = await module('finish'); P.finish = { key: 'finish', pipe: await device.createRenderPipelineAsync({ label: 'finish', layout: 'auto', vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint: 'fs', targets: [{ format }] } }) }; })(),
  ]);
  const err = await device.popErrorScope(); if (err) throw new Error('WebGPU pipeline: ' + err.message);

  /* ---------- resources ---------- */
  let nextId = 1;
  const TEX = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST;
  const tex = (w, h, extra = 0, format = FMT) => { const t = device.createTexture({ size: [w, h], format, usage: TEX | extra }); return { t, view: t.createView(), w, h, format, id: nextId++ }; };
  const buf = (size, usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC) => ({ b: device.createBuffer({ size: Math.max(16, size), usage }), size, id: nextId++ });
  const ubuf = (floats) => buf(floats * 4, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  const samp = { s: device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }), id: nextId++ };
  const consts = new Map();   // small fixed uniforms, such as a blur direction
  const vec4 = (a) => { const k = a.join(','); let u = consts.get(k); if (!u) { u = ubuf(4); device.queue.writeBuffer(u.b, 0, new Float32Array([...a, 0, 0, 0, 0].slice(0, 4))); consts.set(k, u); } return u; };
  const destroy = (...o) => o.forEach((x) => x && (x.t || x.b).destroy());

  const groups = new Map();
  const bind = (p, list) => {
    const key = p.key + ':' + list.map((r) => r ? r.id : '_').join(',');
    let g = groups.get(key);
    if (!g) {
      const entries = []; list.forEach((r, binding) => { if (r) entries.push({ binding, resource: r.view || (r.s ? r.s : { buffer: r.b }) }); });
      g = device.createBindGroup({ layout: p.pipe.getBindGroupLayout(0), entries }); groups.set(key, g);
    }
    return g;
  };
  const run = (pass, name, list, x, y = 1) => { const p = P[name]; pass.setPipeline(p.pipe); pass.setBindGroup(0, bind(p, list)); pass.dispatchWorkgroups(Math.ceil(x), Math.ceil(y)); };
  const wg = (n) => Math.ceil(n / 8);
  const once = (fn) => { const e = device.createCommandEncoder(), pass = e.beginComputePass(); fn(pass, e); pass.end(); device.queue.submit([e.finish()]); };

  /* ---------- the glass's temperature, shared by every layer ---------- */
  // T: the state, ping-ponged; V: a copy every other kernel samples. Each layer says how much light it soaks up (absorb).
  const H = { T: [tex(HN, HN, 0, HT), tex(HN, HN, 0, HT)], V: tex(HN, HN), zero: tex(HN, HN), cur: 0, U: ubuf(48), u: new Float32Array(48), SUB: f32 ? 2 : 1 };

  /* ---------- one layer of liquid ---------- */
  class Layer {
    constructor(nv, nd) {
      this.glass = { h: 1, dh: 0 }; this.thick = 1; this.presses = []; this.pours = []; this.stirs = []; this.coverage = 0;
      this.uni = new Float32Array(UNI); this.U = ubuf(UNI); this.cur = 0; this.sheet = null;
      this.absorbT = tex(HN, HN); this.celloT = tex(512, 512); this.cello2 = tex(512, 512);
      this.alloc(nv, nd);
    }
    alloc(nv, nd) {
      const old = this.S ? { S: this.S, W: this.W[this.cur], O: this.O[this.cur], V: this.vel } : null;
      const prev = [this.S, this.S2, ...(this.W || []), ...(this.O || []), this.vel, this.ustar, this.C, this.steamT, this.b1, this.b1w, this.b2, this.b2w, this.lens];
      this.nv = nv; this.nd = nd;
      this.S = tex(nd, nd, 0, PH); this.S2 = tex(nd, nd, 0, PH); this.W = [tex(nd, nd), tex(nd, nd)]; this.O = [tex(nd, nd), tex(nd, nd)]; this.cur = 0;
      this.vel = tex(nv, nv); this.ustar = tex(nv, nv); this.C = tex(nv, nv); this.steamT = tex(nv, nv);
      this.b1 = tex(nd >> 1, nd >> 1); this.b1w = tex(nd >> 1, nd >> 1); this.b2 = tex(nd >> 2, nd >> 2); this.b2w = tex(nd >> 2, nd >> 2); this.lens = tex(nd, nd);
      (this.levels || []).forEach((l) => destroy(l.p, l.b, l.c));
      this.levels = [];
      for (let n = nv; ; n >>= 1) { this.levels.push({ n, p: buf(n * n * 4), b: buf(n * n * 4), c: buf(n * n * 4) }); if (n <= 16 || n % 2) break; }
      once((pass) => {
        if (old) {   // quality change: carry the slide over
          run(pass, 'resamplePhase', [old.S, samp, this.S], wg(nd), wg(nd)); run(pass, 'resample', [old.W, samp, this.W[0]], wg(nd), wg(nd));
          run(pass, 'resample', [old.O, samp, this.O[0]], wg(nd), wg(nd)); run(pass, 'resample', [old.V, samp, this.vel], wg(nv), wg(nv));
        } else { run(pass, 'fill', [vec4(AIR), this.S], wg(nd), wg(nd)); run(pass, 'clear', [this.vel], wg(nv), wg(nv)); }
      });
      if (old) device.queue.onSubmittedWorkDone().then(() => destroy(...prev));
      groups.clear();
    }
    // An empty slide (all air), or the same with its liquid wiped.
    seed() {
      const { nd } = this;
      const e = device.createCommandEncoder(), pass = e.beginComputePass();
      run(pass, 'fill', [vec4(AIR), this.S], wg(nd), wg(nd));
      for (const t of [this.W[this.cur], this.O[this.cur], this.vel]) run(pass, 'clear', [t], wg(t.w), wg(t.h));
      pass.end(); e.clearBuffer(this.levels[0].p.b); device.queue.submit([e.finish()]);
    }
    // The cellophane this layer lies on: { seed, facets, ridges, angle, tint, w: its ridges now }, or null for the glass itself.
    lay(sheet) { this.sheet = sheet; if (sheet) once((pass) => run(pass, 'cello', [vec4([sheet.seed, sheet.facets, sheet.ridges, sheet.angle]), this.celloT], 64, 64)); }
    pack(dt, time, k) {
      const f = this.uni, G = this.glass;
      const pours = this.pours.slice(0, 16), stirs = this.stirs.slice(0, 8), presses = this.presses.slice(0, 16);
      // How dark a layer's dye looks: a bead is darker than the film it spreads to, but as the square root of how much
      // taller (a bead sixteen times the gap shows four times the dye): its dome sheds light to the side, and it reads.
      this.thick = Math.sqrt(G.h) * k.gap;
      f.fill(0);
      f.set([this.nv, this.nd, dt, time + (this.phase || 0)], 0); f.set([k.drag, k.visc, k.sigmaOil, k.sigmaGas], 4);
      f.set([k.gravity, k.marangoni, k.boil, k.condense], 8); f.set([k.up[0], k.up[1], G.h * k.gap, G.dh * k.gap], 12);
      f.set([k.meniscus, k.oilVisc, k.thinWater, k.thinOil], 16); f.set([k.cold, k.alcMarangoni, k.expand, k.nucleate], 20);
      f.set([k.dye, k.alcSoft, k.alcBoil, k.alcGone], 24); f.set([k.fine ? 1 : 0, pours.length, stirs.length, presses.length], 28);
      // The cellophane under this layer and over it (see ridge in common.wgsl), and the volume correction.
      const W = (s) => s?.w ? [s.w.amp, s.w.ph, s.w.damp, s.w.dph] : [0, 0, 0, 0], up = E.dishes[E.dishes.indexOf(this) + 1];
      f.set(W(this.sheet), 32); f.set(W(up?.sheet), 36); f.set([k.fix || 0, k.channel || 0, k.cook || 0, k.arms || 0], 40); this.cooking = [dt * (k.cook || 0), k.bend || 0, this.sheet?.seed || 0, 0]; f.set([k.convect ?? .06, k.fierce ?? 0, k.sparks ?? 0, k.sealed ?? 0], 44); f.set([k.steer || 0, k.finger ?? .5, 0, 0], 48);
      pours.forEach((p, i) => f.set([p.x0, p.y0, p.x, p.y, p.r, p.type, p.amount, p.seed, p.color[0], p.color[1], p.color[2], p.color[3] || 0], 52 + i * 12));
      stirs.forEach((s, i) => f.set([s.x, s.y, s.vx, s.vy, s.r, s.k, 0, 0], 244 + i * 8));
      presses.forEach((p, i) => f.set([p.x, p.y, p.r, p.rate], 308 + i * 4));
      device.queue.writeBuffer(this.U.b, 0, f);
    }
    step(pass) {
      const { nv, nd, levels: L } = this, l0 = L[0], c = this.cur;
      // Cellophane under this layer cooks in the heat (cook.wgsl): from one sheet texture into the other, then they swap.
      if (this.sheet && this.cooking?.[0] > 0) { run(pass, 'cook', [vec4(this.cooking), this.celloT, samp, H.V, this.cello2], 64, 64); [this.celloT, this.cello2] = [this.cello2, this.celloT]; }
      run(pass, 'coarse', [this.U, this.S, samp, this.C], wg(nv), wg(nv));
      const up = E.dishes[E.dishes.indexOf(this) + 1];
      run(pass, 'forces', [this.U, this.vel, this.C, samp, this.ustar, l0.c, H.V, this.celloT, up?.celloT || H.zero, this.steamT], wg(nv), wg(nv));
      run(pass, 'rhs', [this.U, this.ustar, l0.b], wg(nv), wg(nv));
      // Multigrid V-cycles, warm-started from the last step's pressure.
      const smooth = (l, n) => { for (let i = 0; i < n; i++) { run(pass, 'red', [l.p, l.b, l.c], wg(l.n), wg(l.n)); run(pass, 'black', [l.p, l.b, l.c], wg(l.n), wg(l.n)); } };
      for (let v = 0; v < (TIERS[E.tier].light ? 1 : 2); v++) {
        for (let i = 0; i < L.length - 1; i++) { smooth(L[i], 2); run(pass, 'mg_restrict', [L[i].p, L[i].b, L[i].c, L[i + 1].p, L[i + 1].b, L[i + 1].c], wg(L[i + 1].n), wg(L[i + 1].n)); }
        const z = L[L.length - 1]; run(pass, 'mg_bottom', [z.p, z.b, z.c], 1);
        for (let i = L.length - 2; i >= 0; i--) { run(pass, 'mg_prolong', [L[i].p, L[i].c, L[i + 1].p], wg(L[i].n), wg(L[i].n)); smooth(L[i], 2); }
      }
      run(pass, 'project', [this.U, this.ustar, l0.p, l0.c, this.vel], wg(nv), wg(nv));
      run(pass, 'transport', [this.U, this.vel, samp, this.S, this.W[c], this.O[c], H.V, this.S2, this.W[1 - c], this.O[1 - c], this.celloT, up?.celloT || H.zero], wg(nd), wg(nd));
      this.cur = 1 - c;
      run(pass, 'sharpen', [this.U, this.S2, null, null, this.S], nd / 16, nd / 16);
    }
    absorb(pass) { run(pass, 'absorb', [this.U, this.S, this.W[this.cur], this.O[this.cur], samp, this.absorbT], wg(HN), wg(HN)); }
    optics(pass) {
      const { nd } = this, blur = (from, to, d) => run(pass, 'blur', [vec4(d), from, samp, to], wg(to.w), wg(to.h));
      blur(this.S, this.b1w, [1.6 / nd, 0]); blur(this.b1w, this.b1, [0, 1.6 / nd]);
      blur(this.b1, this.b2w, [4.2 / nd, 0]); blur(this.b2w, this.b2, [0, 4.2 / nd]);
      run(pass, 'lens', [this.U, this.S, this.b1, this.b2, samp, this.lens], wg(nd), wg(nd));
    }
  }

  /* ---------- GPU sums, read back a few frames late ---------- */
  // Slots: liquid in each layer's window (0-2), picture brightness (3), heat summed, hottest, hardest boil (4-6), and how
  // hard each layer could boil and condense (8-13).
  const sums = buf(64), reads = [buf(64, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST), buf(64, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST)];
  let readBusy = [false, false], readTurn = 0;
  const RS = { layer: 256, luma: 32, heat: 256, steam: 256 };

  /* ---------- engine ---------- */
  const TIERS = [
    { name: 'Ultra', nv: 512, nd: 1536, px: 1600, fine: true }, { name: 'High', nv: 384, nd: 1280, px: 1300, fine: true },
    { name: 'Medium', nv: 256, nd: 1024, px: 1000, fine: true }, { name: 'Low', nv: 192, nd: 768, px: 760, fine: false, light: true }, { name: 'Very low', nv: 128, nd: 512, px: 560, fine: false, light: true },
    { name: 'Lowest', nv: 96, nd: 384, px: 400, fine: false, light: true }];   // light: fewer passes for the pressure
  const info = adapter.info || {};
  const E = { device, TIERS, tier: 1, exposure: 1, kind: 'webgpu', gpu: 'WebGPU · ' + ([info.vendor, info.architecture].filter(Boolean).join(' ') || 'GPU') + (f32 ? '' : ' · 16-bit'), window: [.36, .24], heat: { mean: 0, max: 0, boil: 0 } };
  const G = ubuf(76), gu = new Float32Array(76);
  let now, layerT = [], glowA, glowAw, glowB, glowBw, frame = 0, lost = false;
  device.lost.then((i) => { lost = true; console.warn('WebGPU device lost:', i?.reason, i?.message); E.onLost?.(i); });
  device.addEventListener?.('uncapturederror', (ev) => { E.errors = (E.errors || 0) + 1; if (E.errors < 4) console.warn('WebGPU:', ev.error?.message); });

  const size = () => {
    const t = TIERS[E.tier], r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const s = Math.min(dpr, t.px / Math.max(1, Math.min(r.width, r.height)));
    const w = Math.max(2, Math.round(r.width * s)), h = Math.max(2, Math.round(r.height * s));
    if (now && canvas.width === w && canvas.height === h) return;
    canvas.width = w; canvas.height = h; configure();
    const prev = [now, ...layerT, glowA, glowAw, glowB, glowBw];
    now = tex(w, h); layerT = [tex(w, h), tex(w, h)];
    const aw = Math.max(2, (w / 4) | 0), ah = Math.max(2, (h / 4) | 0), bw = Math.max(2, (w / 12) | 0), bh = Math.max(2, (h / 12) | 0);
    glowA = tex(aw, ah); glowAw = tex(aw, ah); glowB = tex(bw, bh); glowBw = tex(bw, bh);
    device.queue.onSubmittedWorkDone().then(() => destroy(...prev)); groups.clear();
  };
  const grid = (i) => [TIERS[i].nv, TIERS[i].nd];
  E.setTier = (i) => { i = Math.max(0, Math.min(TIERS.length - 1, i)); if (i === E.tier && E.all) return; E.tier = i; if (E.all) E.all.forEach((d) => { if (d.awake) d.alloc(...grid(i)); }); size(); };
  // A layer that has never been used keeps tiny textures; it gets its real size the first time it is called for.
  const IDLE = [32, 64];
  const wake = (d) => { if (d.awake) return; d.awake = true; d.alloc(...grid(E.tier)); };
  E.start = (tier) => { E.tier = tier; E.all = [0, 1, 2].map(() => new Layer(...IDLE)); E.all.forEach((d, k) => { d.phase = k * 20; }); E.setLayers(1); size(); };
  // How many layers of liquid the slide holds: the first on the glass, each one after on a sheet of cellophane.
  E.setLayers = (n) => { E.layers = n = Math.max(1, Math.min(3, Math.round(n) || 1)); if (!E.all) return; E.dishes = E.all.slice(0, n); E.dishes.forEach(wake); };
  E.resize = size;
  // The mount's window, as half its width and height on the 50 mm glass.
  E.setWindow = (w) => { E.window = [...w]; };
  // What the screen shows: the window, as large as fits with a little dark around it.
  E.view = (zoom) => {
    const a = canvas.width / canvas.height, W = E.window[0] * 2.12, Hh = E.window[1] * 2.12;
    return (a >= W / Hh ? [Hh * a, Hh] : [W, W / a]).map((v) => v / zoom);
  };
  // The slide turns in the gate by E.spin (radians): a point on the screen is on the slide where that turn has taken it.
  E.spin = 0;
  E.toDish = (d, sx, sy, zoom, pan = [0, 0]) => { const v = E.view(zoom), x = (sx - .5) * v[0] + pan[0], y = (.5 - sy) * v[1] + pan[1], c = Math.cos(E.spin), s = Math.sin(E.spin); return [c * x + s * y + .5, c * y - s * x + .5]; };
  // A slide fresh from the bench is at room temperature.
  E.cool = () => { const old = [...H.T, H.V]; H.T = [tex(HN, HN, 0, HT), tex(HN, HN, 0, HT)]; H.V = tex(HN, HN); groups.clear(); device.queue.onSubmittedWorkDone().then(() => destroy(...old)); };

  E.step = (dt, time, k, h) => {
    if (lost) return;
    // k: the physics, or a function giving each layer its own. h: the lamp, the fan and any hands warming or cooling it.
    const c = (d) => ({ ...(typeof k === 'function' ? k(d) : k), fine: TIERS[E.tier].fine });
    E.dishes.forEach((d) => d.pack(dt, time, c(d)));
    const u = H.u, touches = (h.touches || []).slice(0, 8); u.fill(0);
    u.set([dt / H.SUB, h.power, h.cooling, h.conduction], 0); u.set([E.dishes.length, h.glass, E.window[0], E.window[1]], 4);
    u.set([h.latent, touches.length, h.hot, h.alcBoil], 8); u.set([E.window[2] || 0, h.span ?? .06, ...(h.lampOff || [0, 0])], 12); touches.forEach((t, i) => u.set([t.x, t.y, t.r, t.rate], 16 + i * 4));
    device.queue.writeBuffer(H.U.b, 0, u);
    const e = device.createCommandEncoder(), pass = e.beginComputePass();
    E.dishes.forEach((d) => d.step(pass));
    E.dishes.forEach((d) => d.absorb(pass));
    const A = [0, 1, 2].map((i) => E.dishes[i]?.absorbT || H.zero);
    for (let s = 0; s < H.SUB; s++) { run(pass, 'heat', [H.U, H.T[H.cur], ...A, H.T[1 - H.cur], H.V], wg(HN), wg(HN)); H.cur = 1 - H.cur; }
    pass.end(); device.queue.submit([e.finish()]);
  };

  E.render = (time, v) => {
    if (lost) return;
    frame++; const w = canvas.width, h = canvas.height, view = E.view(v.zoom), n = E.dishes.length;
    gu.fill(0);
    gu.set([view[0], view[1], v.pan[0], v.pan[1], v.lens, v.density, time, v.focus], 0);
    gu.set([v.gain, v.shimmer, 0, E.exposure * v.brightness], 8);
    gu.set([...v.lamp, v.hot], 12); gu.set([E.window[0], E.window[1], E.window[2] ? .045 : .0035, E.window[2] || 0], 16); gu.set([v.grain, v.bloom, w, h], 20); gu.set([Math.cos(E.spin), Math.sin(E.spin), ...(v.lampOff || [0, 0])], 24);
    E.dishes.forEach((d, i) => {
      const s = d.sheet;
      const a = E.dishes[i + 1]?.sheet?.w;
      gu.set([d.thick, s ? 1 : 0, v.celloBend, v.dye, v.refract, v.gather, 0, i === 0 ? 1 : 0, ...(s?.tint || [1, 1, 1]), i === n - 1 ? 1 : 0, s?.w?.amp || 0, s?.w?.ph || 0, a?.amp || 0, a?.ph || 0], 28 + i * 16);
    });
    device.queue.writeBuffer(G.b, 0, gu);

    const e = device.createCommandEncoder(), pass = e.beginComputePass();
    for (const d of E.dishes) d.optics(pass);
    // The first layer lit by the lamp, each after it over the picture of the one beneath, the last framed by the gate.
    E.dishes.forEach((d, i) => run(pass, 'composite', [G, vec4([i]), samp, d.S, d.W[d.cur], d.O[d.cur], d.lens, d.celloT, i ? layerT[(i - 1) % 2] : glowB, i === n - 1 ? now : layerT[i % 2], H.V, E.dishes[i + 1]?.celloT || H.zero], wg(w), wg(h)));
    run(pass, 'bright', [now, samp, glowA], wg(glowA.w), wg(glowA.h));
    const blur = (from, to, d) => run(pass, 'blur', [vec4(d), from, samp, to], wg(to.w), wg(to.h));
    blur(glowA, glowAw, [1.3 / glowA.w, 0]); blur(glowAw, glowA, [0, 1.3 / glowA.h]);
    run(pass, 'resample', [glowA, samp, glowB], wg(glowB.w), wg(glowB.h));
    for (let i = 1; i < 3; i++) { blur(glowB, glowBw, [1.6 * i / glowB.w, 0]); blur(glowBw, glowB, [0, 1.6 * i / glowB.h]); }
    const slot = readTurn, meter = frame % 6 === 0 && !readBusy[slot], W = E.window;
    pass.end();
    if (meter) {
      e.clearBuffer(sums.b);
      const p2 = e.beginComputePass();
      // How full each layer is, over the whole slide: the glass stops sinking when its liquid reaches the edges.
      E.dishes.forEach((d, i) => run(p2, 'reduce', [vec4([i, RS.layer, .5, .5]), d.S, sums], d.nd / 16, d.nd / 16));
      E.dishes.forEach((d, i) => { for (const m of [3, 4]) run(p2, 'reduce', [vec4([m * 16 + 8 + 2 * i + m - 3, RS.steam, .5, .5]), d.steamT, sums], Math.ceil(d.nv / 16), Math.ceil(d.nv / 16)); });
      run(p2, 'reduce', [vec4([16 + 3, RS.luma, 1, 1]), now, sums], w / 16, h / 16);
      run(p2, 'reduce', [vec4([32 + 4, RS.heat, W[0], W[1]]), H.T[H.cur], sums], HN / 16, HN / 16);
      p2.end(); e.copyBufferToBuffer(sums.b, 0, reads[slot].b, 0, 64);
    }
    const fp = e.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    fp.setPipeline(P.finish.pipe); fp.setBindGroup(0, bind(P.finish, [G, samp, now, glowA, glowB])); fp.draw(3); fp.end();
    device.queue.submit([e.finish()]);

    if (meter) {
      readBusy[slot] = true; readTurn = 1 - readTurn; const rb = reads[slot].b, nds = E.dishes.map((d) => d.nd), nvs = E.dishes.map((d) => d.nv), ds = [...E.dishes];
      const lit = Math.min(1, 2 * W[0] / view[0]) * Math.min(1, 2 * W[1] / view[1]), cells = 4 * W[0] * W[1];
      rb.mapAsync(GPUMapMode.READ).then(() => {
        const a = new Uint32Array(rb.getMappedRange().slice(0)); rb.unmap(); readBusy[slot] = false;
        ds.forEach((d, i) => { if (d.nd === nds[i]) d.coverage = a[i] / RS.layer / (nds[i] * nds[i]); if (d.nv === nvs[i]) d.steam = { boil: a[8 + 2 * i] / RS.steam / (nvs[i] * nvs[i]), condense: a[9 + 2 * i] / RS.steam / (nvs[i] * nvs[i]) }; });
        E.luma = a[3] / RS.luma / (w * h * lit);   // judged on the window, not on the dark around it
        E.heat = { mean: a[4] / RS.heat / (HN * HN * cells), max: a[5] / 1000, boil: a[6] / 1000 };
      }).catch(() => { readBusy[slot] = false; });
    }
    // A camera on the screen, gently: a dark slide stays darker than a pale one.
    if (E.luma) { const want = Math.max(.75, Math.min(1.6, .55 / E.luma)); E.exposure += (want - E.exposure) * (E.metered ? .02 : 1); E.metered = true; }
  };

  /* ---------- for tests ---------- */
  E.readTexture = async (t) => {
    const px = t.format === 'rgba32float' ? 16 : 8, bpr = Math.ceil(t.w * px / 256) * 256, b = device.createBuffer({ size: bpr * t.h, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const e = device.createCommandEncoder(); e.copyTextureToBuffer({ texture: t.t }, { buffer: b, bytesPerRow: bpr }, [t.w, t.h]); device.queue.submit([e.finish()]);
    await b.mapAsync(GPUMapMode.READ);
    if (px === 16) { const raw = new Float32Array(b.getMappedRange().slice(0)); b.destroy(); const out = new Float32Array(t.w * t.h * 4); for (let y = 0; y < t.h; y++) out.set(raw.subarray(y * bpr / 4, y * bpr / 4 + t.w * 4), y * t.w * 4); return out; }
    const raw = new Uint16Array(b.getMappedRange().slice(0)); b.destroy();
    const out = new Float32Array(t.w * t.h * 4), half = (x) => { const s = x & 0x8000 ? -1 : 1, ex = (x >> 10) & 31, m = x & 1023; return ex === 0 ? s * m * 2 ** -24 : ex === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (ex - 15); };
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w * 4; x++) out[y * t.w * 4 + x] = half(raw[y * bpr / 2 + x]);
    return out;
  };
  E.heatTex = () => H.T[H.cur];
  E.finishWork = () => device.queue.onSubmittedWorkDone();
  return E;
}
