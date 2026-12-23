// WebGPU engine: the same two dishes and light path as the WebGL engine, as compute shaders.
// Pressure is a variable-coefficient multigrid solve; small droplets are GPU particles; oil level and
// brightness are summed on the GPU. Kernels live in ./wgsl and share common.wgsl.
const KERNELS = ['seed', 'coarse', 'forces', 'rhs', 'mg_smooth', 'mg_restrict', 'mg_prolong', 'mg_bottom', 'project', 'transport', 'sharpen',
  'particles', 'drops', 'compose', 'blur', 'lens', 'composite', 'bright', 'finish', 'reduce', 'resample', 'clear', 'cone'];
const MAXP = 16384;          // droplet particles per dish
const FMT = 'rgba16float';

export async function createGPUEngine(canvas) {
  if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU adapter.');
  // A software adapter runs these kernels at a fifth of the speed of the WebGL engine drawn the same way.
  if (adapter.info?.isFallbackAdapter || adapter.isFallbackAdapter || /swiftshader/i.test(adapter.info?.architecture || '')) throw new Error('Only a software WebGPU adapter.');
  // The oil fraction needs 32-bit floats: a half float rounds the sharpener's tiny moves away near pure oil but keeps them
  // near pure water, and that one-sided rounding steadily dissolves small drops.
  const f32 = adapter.features.has('float32-filterable');
  const device = await adapter.requestDevice({ requiredFeatures: f32 ? ['float32-filterable'] : [] });
  const PH = f32 ? 'rgba32float' : FMT;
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
    const m = device.createShaderModule({ label: name, code: src.common + '\n' + code });
    const info = await m.getCompilationInfo(); const errs = info.messages.filter((x) => x.type === 'error');
    if (errs.length) { const off = src.common.split('\n').length; throw new Error(`Shader ${name}.wgsl: ` + errs.map((e) => `line ${e.lineNum - off}: ${e.message}`).join('; ')); }
    return m;
  };
  const P = {};
  const compute = async (key, name, entryPoint = 'main', constants, phase) => {
    P[key] = { key, pipe: await device.createComputePipelineAsync({ label: key, layout: 'auto', compute: { module: await module(name, phase), entryPoint, constants } }) };
  };
  const WRITES_PHASE = ['seed', 'transport', 'sharpen'];
  device.pushErrorScope('validation');
  await Promise.all([
    ...['seed', 'coarse', 'forces', 'rhs', 'mg_restrict', 'mg_prolong', 'mg_bottom', 'project', 'transport', 'sharpen', 'compose', 'blur', 'lens', 'composite', 'bright', 'reduce', 'resample', 'clear', 'cone'].map((k) => compute(k, k, 'main', undefined, WRITES_PHASE.includes(k))),
    compute('resamplePhase', 'resample', 'main', undefined, true),
    compute('red', 'mg_smooth', 'main', { COLOR: 0 }), compute('black', 'mg_smooth', 'main', { COLOR: 1 }),
    compute('spawn', 'particles', 'spawn'), compute('advance', 'particles', 'advance'),
    (async () => {
      const m = await module('drops'); const add = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } };
      const max = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'max' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'max' } };
      P.drops = { key: 'drops', pipe: await device.createRenderPipelineAsync({ label: 'drops', layout: 'auto', vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint: 'fs', targets: [{ format: FMT, blend: max }, { format: FMT, blend: add }] }, primitive: { topology: 'triangle-list' } }) };
    })(),
    ...[['finish', format], ['finishSolo', FMT]].map(async ([key, format]) => { const m = await module('finish'); P[key] = { key, pipe: await device.createRenderPipelineAsync({ label: key, layout: 'auto', vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint: 'fs', targets: [{ format }] } }) }; })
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

  /* ---------- one glass dish ---------- */
  class Dish {
    constructor(nv, nd) {
      this.angle = 0; this.omega = 0; this.lastOmega = 0; this.tilt = [0, 0]; this.scale = 1; this.curve = undefined;
      this.presses = []; this.pours = []; this.stirs = []; this.sprays = []; this.coverage = .4; this.base = [.1, .1, .1];
      this.glass = { h: 1, dh: 0, a: [0, 0], da: [0, 0] };
      this.uni = new Float32Array(752); this.U = ubuf(752); this.speaker = new Array(12).fill(0);
      this.puni = new Float32Array(4 + 8 * 16); this.PU = ubuf(this.puni.length);
      this.parts = buf(MAXP * 32); this.counter = buf(16);
      const init = new Float32Array(MAXP * 8); for (let i = 0; i < MAXP; i++) init[i * 8 + 3] = -1;
      device.queue.writeBuffer(this.parts.b, 0, init);
      this.cur = 0; this.alloc(nv, nd);
    }
    alloc(nv, nd) {
      const old = this.S ? { S: this.S, W: this.W[this.cur], O: this.O[this.cur], V: this.vel } : null;
      const prev = [this.S, this.S2, ...(this.W || []), ...(this.O || []), this.vel, this.ustar, this.C, this.pv, this.b1, this.b1w, this.b2, this.b2w, this.b3, this.b3w, this.lens, this.dc, this.dd];
      this.nv = nv; this.nd = nd;
      this.S = tex(nd, nd, 0, PH); this.S2 = tex(nd, nd, 0, PH); this.W = [tex(nd, nd), tex(nd, nd)]; this.O = [tex(nd, nd), tex(nd, nd)]; this.cur = 0;
      this.vel = tex(nv, nv); this.ustar = tex(nv, nv); this.C = tex(nv, nv); this.cone = this.cone || tex(128, 128);
      this.pv = tex(nd, nd); this.b1 = tex(nd >> 1, nd >> 1); this.b1w = tex(nd >> 1, nd >> 1); this.b2 = tex(nd >> 2, nd >> 2); this.b2w = tex(nd >> 2, nd >> 2);
      this.b3 = tex(nd >> 4, nd >> 4); this.b3w = tex(nd >> 4, nd >> 4); this.lens = tex(nd, nd);
      this.dc = tex(nd, nd, GPUTextureUsage.RENDER_ATTACHMENT); this.dd = tex(nd, nd, GPUTextureUsage.RENDER_ATTACHMENT);
      (this.levels || []).forEach((l) => destroy(l.p, l.b, l.c));
      this.levels = [];
      for (let n = nv; ; n >>= 1) { this.levels.push({ n, p: buf(n * n * 4), b: buf(n * n * 4), c: buf(n * n * 4) }); if (n <= 16 || n % 2) break; }
      const e = device.createCommandEncoder(), pass = e.beginComputePass();
      if (old) {   // quality change: carry the picture over
        run(pass, 'resamplePhase', [old.S, samp, this.S], wg(nd), wg(nd)); run(pass, 'resample', [old.W, samp, this.W[0]], wg(nd), wg(nd));
        run(pass, 'resample', [old.O, samp, this.O[0]], wg(nd), wg(nd)); run(pass, 'resample', [old.V, samp, this.vel], wg(nv), wg(nv));
      } else run(pass, 'clear', [this.vel], wg(nv), wg(nv));
      pass.end(); device.queue.submit([e.finish()]);
      if (old) device.queue.onSubmittedWorkDone().then(() => destroy(...prev));
      groups.clear();
    }
    seed(o) {
      this.plate = o;
      const u = ubuf(28), a = new Float32Array(28); a.set([o.seed, o.scale, o.oil, 0], 0); o.water.forEach((c, i) => a.set(c, 4 + i * 4)); o.oils.forEach((c, i) => a.set(c, 16 + i * 4));
      device.queue.writeBuffer(u.b, 0, a);
      const e = device.createCommandEncoder(), pass = e.beginComputePass();
      run(pass, 'seed', [u, this.S, this.W[this.cur], this.O[this.cur]], wg(this.nd), wg(this.nd)); run(pass, 'clear', [this.vel], wg(this.nv), wg(this.nv));
      pass.end(); e.clearBuffer(this.levels[0].p.b);
      const init = new Float32Array(MAXP * 8); for (let i = 0; i < MAXP; i++) init[i * 8 + 3] = -1; device.queue.writeBuffer(this.parts.b, 0, init);
      device.queue.submit([e.finish()]); device.queue.onSubmittedWorkDone().then(() => u.b.destroy());
    }
    pack(dt, time, k) {
      const f = this.uni, G = this.glass, acc = Math.max(-14, Math.min(14, (this.omega - this.lastOmega) / dt)); this.lastOmega = this.omega;
      const pours = this.pours.slice(0, 16), stirs = this.stirs.slice(0, 8), presses = this.presses.slice(0, 16);
      f.fill(0);
      f.set([this.nv, this.nd, dt, time + (this.phase || 0)], 0); f.set([k.drag, k.visc, k.sigma, k.heat], 4); f.set([this.omega, acc, k.swirl, k.marangoni], 8);
      f.set([this.tilt[0] * k.gravity, this.tilt[1] * k.gravity, G.h, G.dh], 12); f.set([G.a[0], G.a[1], G.da[0], G.da[1]], 16);
      f.set([this.curve ?? k.curve, k.oilVisc, k.evap, this.fade || k.fade], 20); f.set([...this.base, this.bias || 0], 24); f.set([k.fine ? 1 : 0, pours.length, stirs.length, presses.length], 28);
      pours.forEach((p, i) => f.set([p.x0, p.y0, p.x, p.y, p.r, p.type, p.amount, p.seed, p.color[0], p.color[1], p.color[2], p.color[3] || 0], 32 + i * 12));
      stirs.forEach((s, i) => f.set([s.x, s.y, s.vx, s.vy, s.r, s.k, 0, 0], 224 + i * 8));
      presses.forEach((p, i) => f.set([p.x, p.y, p.r, p.rate], 288 + i * 4));
      f.set(this.speaker, 352);
      const bl = (this.blooms || []).slice(0, 24); f[364] = bl.length; f[365] = k.linger; f.set(this.run || [0, 0], 366);
      bl.forEach((b, i) => f.set([b.x, b.y, b.R0, b.R1, b.Rm, b.core, b.ring, b.seed, b.ink[0], b.ink[1], b.ink[2], b.amp, b.bead, b.ink[3] || 0, 0, 0], 368 + i * 16));
      device.queue.writeBuffer(this.U.b, 0, f);
      const q = this.puni, sp = this.sprays.slice(0, 8); q.fill(0); q.set([dt, MAXP, sp.length, time], 0);
      sp.forEach((s, i) => q.set([s.x, s.y, s.r, Math.min(256, s.n), ...(s.color || [0, 0, 0]), s.kind, s.seed ?? Math.random() * 99, s.rmin, s.rmax, s.fromOil ? 1 : 0, s.rate || 0, 0, 0, 0], 4 + i * 16));
      device.queue.writeBuffer(this.PU.b, 0, q);
      return sp.length;
    }
    step(pass, sprays) {
      const { nv, nd, levels: L } = this, l0 = L[0], c = this.cur;
      run(pass, 'cone', [this.U, this.cone], 16, 16);
      run(pass, 'coarse', [this.U, this.S, samp, this.C], wg(nv), wg(nv));
      run(pass, 'forces', [this.U, this.vel, this.C, samp, this.ustar, l0.c, this.cone, this.W[c]], wg(nv), wg(nv));
      run(pass, 'rhs', [this.U, this.ustar, l0.b], wg(nv), wg(nv));
      // Multigrid V-cycles, warm-started from the last step's pressure.
      const smooth = (l, n) => { for (let i = 0; i < n; i++) { run(pass, 'red', [l.p, l.b, l.c], wg(l.n), wg(l.n)); run(pass, 'black', [l.p, l.b, l.c], wg(l.n), wg(l.n)); } };
      for (let v = 0; v < (TIERS[E.tier].light ? 1 : 2); v++) {
        for (let i = 0; i < L.length - 1; i++) { smooth(L[i], 2); run(pass, 'mg_restrict', [L[i].p, L[i].b, L[i].c, L[i + 1].p, L[i + 1].b, L[i + 1].c], wg(L[i + 1].n), wg(L[i + 1].n)); }
        const z = L[L.length - 1]; run(pass, 'mg_bottom', [z.p, z.b, z.c], 1);
        for (let i = L.length - 2; i >= 0; i--) { run(pass, 'mg_prolong', [L[i].p, L[i].c, L[i + 1].p], wg(L[i].n), wg(L[i].n)); smooth(L[i], 2); }
      }
      run(pass, 'project', [this.U, this.ustar, l0.p, l0.c, this.vel], wg(nv), wg(nv));
      run(pass, 'transport', [this.U, this.vel, samp, this.S, this.W[c], this.O[c], this.ustar, this.S2, this.W[1 - c], this.O[1 - c], this.cone], wg(nd), wg(nd));
      this.cur = 1 - c;
      run(pass, 'sharpen', [this.U, this.S2, this.C, samp, this.S], nd / 16, nd / 16);
      run(pass, 'advance', [this.PU, this.parts, null, this.vel, this.S, null, samp], MAXP / 256);
      if (sprays) run(pass, 'spawn', [this.PU, this.parts, this.counter, null, this.S, this.O[this.cur], samp], sprays);
    }
    drops(e) {
      const p = e.beginRenderPass({ colorAttachments: [this.dc, this.dd].map((t) => ({ view: t.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] })) });
      p.setPipeline(P.drops.pipe); p.setBindGroup(0, bind(P.drops, [this.parts, this.U])); p.draw(6, MAXP); p.end();
    }
    optics(pass) {
      const { nd } = this;
      run(pass, 'compose', [this.S, this.dc, this.pv], wg(nd), wg(nd));
      const blur = (from, to, d) => run(pass, 'blur', [vec4(d), from, samp, to], wg(to.w), wg(to.h));
      blur(this.pv, this.b1w, [1.6 / nd, 0]); blur(this.b1w, this.b1, [0, 1.6 / nd]);
      blur(this.b1, this.b2w, [4.2 / nd, 0]); blur(this.b2w, this.b2, [0, 4.2 / nd]);
      for (let i = 0; i < 2; i++) { blur(i ? this.b3 : this.b2, this.b3w, [.0065, 0]); blur(this.b3w, this.b3, [0, .0065]); }
      run(pass, 'lens', [this.U, this.pv, this.b1, this.b2, this.b3, samp, this.lens], wg(nd), wg(nd));
    }
  }

  /* ---------- GPU sums, read back a few frames late ---------- */
  const sums = buf(16), reads = [buf(16, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST), buf(16, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST)];
  let readBusy = [false, false], readTurn = 0;
  const RSCALE = [256, 256, 32, 256];   // upper dish, lower dish, picture, middle dish

  /* ---------- engine ---------- */
  const TIERS = [
    { name: 'Ultra', nv: 512, nd: 1536, px: 1600, fine: true }, { name: 'High', nv: 384, nd: 1280, px: 1300, fine: true },
    { name: 'Medium', nv: 256, nd: 1024, px: 1000, fine: true }, { name: 'Low', nv: 192, nd: 768, px: 760, fine: false, light: true }, { name: 'Very low', nv: 128, nd: 512, px: 560, fine: false, light: true },
    { name: 'Lowest', nv: 96, nd: 384, px: 400, fine: false, light: true }];   // light: fewer passes for the pressure
  const info = adapter.info || {};
  const E = { device, TIERS, tier: 1, exposure: .5, kind: 'webgpu', gpu: 'WebGPU · ' + ([info.vendor, info.architecture].filter(Boolean).join(' ') || 'GPU') + (f32 ? '' : ' · 16-bit oil') };
  const G = ubuf(96), gu = new Float32Array(96);
  let scene = [], layerB, layerM, glowA, glowAw, glowB, glowBw, frame = 0, lost = false;
  device.lost.then((i) => { lost = true; console.warn('WebGPU device lost:', i?.reason, i?.message); E.onLost?.(i); });
  device.addEventListener?.('uncapturederror', (ev) => { E.errors = (E.errors || 0) + 1; if (E.errors < 4) console.warn('WebGPU:', ev.error?.message); });

  const size = () => {
    const t = TIERS[E.tier], r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const s = Math.min(dpr, t.px / Math.max(1, Math.min(r.width, r.height)));
    const w = Math.max(2, Math.round(r.width * s)), h = Math.max(2, Math.round(r.height * s));
    if (scene.length && canvas.width === w && canvas.height === h) return;
    canvas.width = w; canvas.height = h; configure();
    const prev = [...scene, layerB, layerM, glowA, glowAw, glowB, glowBw];
    scene = [tex(w, h), tex(w, h)]; layerB = tex(w, h); layerM = tex(w, h);
    const aw = Math.max(2, (w / 4) | 0), ah = Math.max(2, (h / 4) | 0), bw = Math.max(2, (w / 12) | 0), bh = Math.max(2, (h / 12) | 0);
    glowA = tex(aw, ah); glowAw = tex(aw, ah); glowB = tex(bw, bh); glowBw = tex(bw, bh);
    device.queue.onSubmittedWorkDone().then(() => destroy(...prev)); groups.clear();
  };
  // Three nested clock glasses, smallest on top. The middle one is partly out of focus, so it runs a step coarser.
  const grids = (i) => { const t = TIERS[i], m = TIERS[Math.min(TIERS.length - 1, i + 1)]; return [[t.nv, t.nd], [m.nv, m.nd], [t.nv, t.nd]]; };
  // A picture on the lamp: a canvas from LL.paper, or null to take it away.
  const picTex = (w, h) => { const t = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT }); return { t, view: t.createView(), w, h, id: nextId++ }; };
  const noPic = picTex(1, 1); let pic = null;
  E.setPicture = (cv) => {
    if (pic) pic.t.destroy(); pic = null; if (!cv) return;
    pic = picTex(cv.width, cv.height); device.queue.copyExternalImageToTexture({ source: cv }, { texture: pic.t }, [cv.width, cv.height]);
  };
  E.setTier = (i) => { i = Math.max(0, Math.min(TIERS.length - 1, i)); if (i === E.tier && E.top) return; E.tier = i; if (E.top) grids(i).forEach((g, k) => { if (E.all[k].awake) E.all[k].alloc(...g); }); size(); };
  // A dish that has never been on the lamp keeps tiny textures (the full set is most of the memory). It gets its real
  // size, and the plate it was last given, the first time it is called for.
  const IDLE = [32, 64];
  const wake = (d) => { if (d.awake) return; d.awake = true; d.alloc(...grids(E.tier)[E.all.indexOf(d)]); if (d.plate) d.seed(d.plate); };
  E.start = (tier) => {
    E.tier = tier; E.all = grids(tier).map(() => new Dish(...IDLE)); [E.top, E.middle, E.bottom] = E.all;
    E.all.forEach((d, k) => { d.phase = k * 20; }); E.setLayers(E.layers || 1); size();
  };
  // How many dishes are on the lamp: the upper one alone, the upper on the lower, or all three. The ones set aside
  // keep their liquid, untouched, for when they come back. Alone, a dish fills the view.
  E.setLayers = (n) => {
    E.layers = n = Math.max(1, Math.min(3, Math.round(n) || 1)); if (!E.all) return;
    E.dishes = [[E.top], [E.top, E.bottom], E.all][n - 1];
    E.dishes.forEach((d, k) => { wake(d); d.scale = [[1], [.9, 1], [.87, .935, 1]][n - 1][k]; });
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
    const e = device.createCommandEncoder(), pass = e.beginComputePass();
    E.dishes.forEach((d, i) => d.step(pass, sp[i])); pass.end(); device.queue.submit([e.finish()]);
  };

  // How much of the view the lit dish fills: 1 until the camera is far enough back to see past the glass.
  const filled = ([a, b]) => { let s = 0; for (let i = 0; i < 64; i++) { const x = (i + .5) / 128 * a; s += Math.min(b / 2, x < .485 ? Math.sqrt(.485 * .485 - x * x) : 0); } return s / 32 / b; };
  E.render = (time, v) => {
    if (lost) return;
    frame++; const T = E.top, M = E.middle, B = E.bottom, w = canvas.width, h = canvas.height, view = E.view(v.zoom);
    const edgeAt = (d, vw, scale = 1) => Math.max(.04, Math.min(.5, .17 * d.nd * vw[0] / scale / w)), edge = edgeAt(T, view, T.scale);
    gu.fill(0);
    gu.set([view[0], view[1], v.pan[0], v.pan[1], v.lens, v.density, time, v.feedback, v.gain, v.blacklight || 0, v.tablet, E.exposure * v.brightness], 0);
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
    const K = (d, dye, g, r) => { const o = own(d); return [dye * o.dye, g * o.lens, r * o.lens]; };
    gu.set(layer(T, [0, edge], K(T, 1, .0085, .0011), [.05 * own(T).lens, n === 1 ? 1 : 0, 1, 0]), 32);   // 20 floats a layer
    gu.set(layer(M, [.25, .1], K(M, .75, .0072, .0011), [.025 * own(M).lens, 0, 0, 0]), 52);
    gu.set(layer(B, [.55, .2], K(B, .62, .0062, .0012), [0, 1, 0, 1]), 72);
    device.queue.writeBuffer(G.b, 0, gu);

    const e = device.createCommandEncoder();
    for (const d of E.dishes) d.drops(e);
    const pass = e.beginComputePass();
    for (const d of E.dishes) d.optics(pass);
    const [now, prev] = frame % 2 ? scene : [scene[1], scene[0]];
    // Lower dish lit by the lamp, the middle one over that picture, the upper one over that, seen by the camera.
    const paint = (d, i, under, out) => run(pass, 'composite', [G, vec4([i]), samp, d.pv, d.W[d.cur], d.O[d.cur], d.lens, d.b1, d.dd, d.cone, under, prev, out, pic || noPic], wg(w), wg(h));
    if (n === 3) { paint(B, 2, glowB, layerB); paint(M, 1, layerB, layerM); paint(T, 0, layerM, now); }
    else if (n === 2) { paint(B, 2, glowB, layerB); paint(T, 0, layerB, now); }
    else paint(T, 0, glowB, now);
    run(pass, 'bright', [now, samp, glowA], wg(glowA.w), wg(glowA.h));
    const blur = (from, to, d) => run(pass, 'blur', [vec4(d), from, samp, to], wg(to.w), wg(to.h));
    blur(glowA, glowAw, [1.3 / glowA.w, 0]); blur(glowAw, glowA, [0, 1.3 / glowA.h]);
    run(pass, 'resample', [glowA, samp, glowB], wg(glowB.w), wg(glowB.h));
    for (let i = 1; i < 3; i++) { blur(glowB, glowBw, [1.6 * i / glowB.w, 0]); blur(glowBw, glowB, [0, 1.6 * i / glowB.h]); }
    // Camera auto-exposure and liquid level: summed here, read back when the GPU is done.
    const slot = readTurn;
    const meter = frame % 6 === 0 && !readBusy[slot];
    if (meter) {
      pass.end();
      e.clearBuffer(sums.b);
      const p2 = e.beginComputePass();
      run(p2, 'reduce', [vec4([0, 0, RSCALE[0]]), T.S, sums], T.nd / 16, T.nd / 16);
      if (n > 1) run(p2, 'reduce', [vec4([0, 1, RSCALE[1]]), B.S, sums], B.nd / 16, B.nd / 16);
      if (n > 2) run(p2, 'reduce', [vec4([0, 3, RSCALE[3]]), M.S, sums], M.nd / 16, M.nd / 16);
      run(p2, 'reduce', [vec4([1, 2, RSCALE[2]]), now, sums], w / 16, h / 16);
      p2.end(); e.copyBufferToBuffer(sums.b, 0, reads[slot].b, 0, 16);
    } else pass.end();
    const fp = e.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
    fp.setPipeline(P.finish.pipe); fp.setBindGroup(0, bind(P.finish, [G, samp, now, glowA, glowB])); fp.draw(3); fp.end();
    if (E.solo) solo(e, time, v, layer, K, own, edgeAt);
    device.queue.submit([e.finish()]);

    if (meter) {
      readBusy[slot] = true; readTurn = 1 - readTurn; const rb = reads[slot].b, nT = T.nd, nB = B.nd, nM = M.nd, lit = filled(view);
      rb.mapAsync(GPUMapMode.READ).then(() => {
        const a = new Uint32Array(rb.getMappedRange().slice(0)); rb.unmap(); readBusy[slot] = false;
        const disc = Math.PI * .485 * .485;
        if (T.nd === nT) T.coverage = a[0] / RSCALE[0] / (nT * nT * disc);
        if (B.nd === nB) B.coverage = a[1] / RSCALE[1] / (nB * nB * disc);
        if (M.nd === nM) M.coverage = a[3] / RSCALE[3] / (nM * nM * disc);
        E.luma = a[2] / RSCALE[2] / (w * h * lit);   // judged on the dish, not on the dark around it
      }).catch(() => { readBusy[slot] = false; });
    }
    if (E.luma) { let want = Math.max(.4, Math.min(3, .76 / E.luma)); want += (.5 - want) * (v.blacklight || 0);   // under the blacklight the dark stays dark
      E.exposure += (want - E.exposure) * (E.metered ? .02 : 1); E.metered = true; }   // the first reading counts in full, so the show doesn't open on a flash
  };

  /* ---------- each dish on a projector of its own ---------- */
  // For mixing in other software. Stacked dishes filter one lamp's light, but separate projectors add up on the screen,
  // so a dish on its own is not a cut-out of the picture above: it is drawn again, lit by its own lamp.
  // E.solo: null, or { zoom, gels: [upper, middle, lower] }, each gel the rgb a coloured film lets through.
  // The pictures come out in E.soloTex, in the order of E.all; a dish that is not on the lamp has none.
  const soloU = [0, 1, 2].map(() => ubuf(96)); let soloScene = null, dark = null; E.solo = null; E.soloTex = [null, null, null];
  E.soloView = () => E.view(E.solo?.zoom || 1);
  const solo = (e, time, v, layer, K, own, edgeAt) => {
    const w = canvas.width, h = canvas.height, view = E.soloView();
    if (!soloScene || soloScene.w !== w || soloScene.h !== h) { destroy(soloScene, ...E.soloTex); soloScene = tex(w, h); dark = dark || tex(1, 1); E.soloTex = [null, null, null]; groups.clear(); }
    E.all.forEach((d, i) => {
      if (!E.dishes.includes(d)) { if (E.soloTex[i]) { destroy(E.soloTex[i]); E.soloTex[i] = null; groups.clear(); } return; }
      const out = E.soloTex[i] = E.soloTex[i] || tex(w, h, GPUTextureUsage.RENDER_ATTACHMENT), u = gu.slice(), gel = E.solo.gels?.[i] || [1, 1, 1];
      u.set([view[0], view[1], 0, 0], 0); u[7] = 0; u[11] = .5 * v.brightness;   // no trails, and a lamp that stays put: only a camera adjusts itself
      v.lamp.forEach((c, k) => u.set(c.map((x, j) => x * gel[j]), 12 + k * 4));
      u.set(layer(d, [0, edgeAt(d, view)], K(d, 1, .0085, .0011), [.05 * own(d).lens, 1, 1, 0]), 32 + i * 20); u[32 + i * 20 + 1] = 1;   // full size: nothing is stacked on it
      device.queue.writeBuffer(soloU[i].b, 0, u);
      const pass = e.beginComputePass();
      run(pass, 'composite', [soloU[i], vec4([i]), samp, d.pv, d.W[d.cur], d.O[d.cur], d.lens, d.b1, d.dd, d.cone, dark, dark, soloScene, pic || noPic], wg(w), wg(h)); pass.end();
      const fp = e.beginRenderPass({ colorAttachments: [{ view: out.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
      fp.setPipeline(P.finishSolo.pipe); fp.setBindGroup(0, bind(P.finishSolo, [soloU[i], samp, soloScene, dark, dark])); fp.draw(3); fp.end();
    });
  };

  /* ---------- for tests and the stats overlay ---------- */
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
  E.readParticles = async (dish) => {
    const b = device.createBuffer({ size: MAXP * 32, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const e = device.createCommandEncoder(); e.copyBufferToBuffer(dish.parts.b, 0, b, 0, MAXP * 32); device.queue.submit([e.finish()]);
    await b.mapAsync(GPUMapMode.READ); const a = new Float32Array(b.getMappedRange().slice(0)); b.destroy(); return a;
  };
  E.finishWork = () => device.queue.onSubmittedWorkDone();
  return E;
}
