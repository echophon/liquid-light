// WebGL2 plumbing, the per-dish fluid solver, and the optical renderer.
window.LL = window.LL || {};
LL.createEngine = (canvas) => {
  const ZERO12 = new Array(12).fill(0);
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) throw new Error('WebGL 2 is not available in this browser.');
  const full = gl.getExtension('EXT_color_buffer_float');
  if (!full && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This GPU cannot render to floating-point textures.');
  try { gl.drawingBufferColorSpace = 'display-p3'; } catch {}   // wider dyes on screens that can show them

  const HALF = [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT];
  const PRES = full ? [gl.R32F, gl.RED, gl.FLOAT] : [gl.R16F, gl.RED, gl.HALF_FLOAT];
  gl.bindVertexArray(gl.createVertexArray());

  /* ---------- programs ---------- */
  const compile = (type, src, name) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Shader "${name}": ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const vert = compile(gl.VERTEX_SHADER, LL.shaders.vert, 'vert');
  const P = {};
  for (const name of Object.keys(LL.shaders)) {
    if (name === 'vert') continue;
    const id = gl.createProgram();
    gl.attachShader(id, vert); gl.attachShader(id, compile(gl.FRAGMENT_SHADER, LL.shaders[name], name)); gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Link "${name}": ${gl.getProgramInfoLog(id)}`);
    const u = {}, n = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) || 0; let unit = 0;
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(id, i), key = a.name.replace('[0]', '');
      u[key] = { loc: gl.getUniformLocation(id, a.name), type: a.type, array: a.size > 1, unit: a.type === gl.SAMPLER_2D ? unit++ : -1 };
    }
    P[name] = { id, u };
  }

  /* ---------- textures ---------- */
  // fmt: one format for every layer, or a list with one for each.
  const target = (w, h, fmt = HALF, count = 1, filter = gl.LINEAR) => {
    const tex = [], fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    for (let i = 0; i < count; i++) {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, (Array.isArray(fmt[0]) ? fmt[i] : fmt)[0], w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); tex.push(t);
    }
    gl.drawBuffers(tex.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { w, h, tex, fb, t: tex[0] };
  };
  const free = (o) => { if (!o) return; o.tex.forEach((t) => gl.deleteTexture(t)); gl.deleteFramebuffer(o.fb); };
  const pair = (...a) => ({ r: target(...a), w: target(...a), swap() { const t = this.r; this.r = this.w; this.w = t; } });

  // The oil fraction wants 32-bit floats. A half float is finer near 0 (water) than near 1 (oil), so the sharpener's tiny
  // moves were rounded away on the oil's side alone, and still oil slowly shrank. Where a 32-bit layer can't be filtered or
  // drawn to (many phones), it stays a half float and the shaders round it at random instead, so the errors cancel.
  const WIDE = [gl.RGBA32F, gl.RGBA, gl.FLOAT]; let PHASE = HALF;
  if (full && gl.getExtension('OES_texture_float_linear')) {
    const t = target(16, 16, [WIDE, HALF, HALF], 3); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) PHASE = WIDE; free(t);
  }
  const LIQUID = [PHASE, HALF, HALF], dice = () => PHASE === HALF ? Math.random() + .001 : 0;

  // Step sizes for n Jacobi passes that together best remove every error between lo and hi (in units of the diagonal).
  // Large and small steps alternate, so rounding never grows. A smoother only needs the half the coarser grid can't see.
  const chebyshev = (n, lo, hi) => {
    const a = Array.from({ length: n }, (_, k) => 1 / ((hi + lo) / 2 + (hi - lo) / 2 * Math.cos(Math.PI * (k + .5) / n))), out = [];
    while (a.length) { out.push(a.shift()); if (a.length) out.push(a.pop()); } return out;
  };
  const SMOOTH2 = chebyshev(2, .5, 2), SMOOTH3 = chebyshev(3, .5, 2);

  /* ---------- draw ---------- */
  const draw = (name, out, uniforms) => {
    const { id, u } = P[name]; gl.useProgram(id);
    for (const k in uniforms) {
      const d = u[k]; if (!d) continue; const v = uniforms[k];
      if (d.unit >= 0) { gl.activeTexture(gl.TEXTURE0 + d.unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(d.loc, d.unit); continue; }
      switch (d.type) {
        case gl.FLOAT: gl.uniform1f(d.loc, v); break;
        case gl.INT: case gl.BOOL: gl.uniform1i(d.loc, v); break;
        case gl.FLOAT_VEC2: if (v.length) gl.uniform2fv(d.loc, v); break;
        case gl.FLOAT_VEC3: if (v.length) gl.uniform3fv(d.loc, v); break;
        case gl.FLOAT_VEC4: if (v.length) gl.uniform4fv(d.loc, v); break;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fb : null);
    gl.viewport(0, 0, out ? out.w : canvas.width, out ? out.h : canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  /* ---------- one glass dish ---------- */
  class Dish {
    constructor(nv, nd) {
      this.angle = 0; this.omega = 0; this.lastOmega = 0; this.tilt = [0, 0]; this.lastTilt = [0, 0]; this.scale = 1; this.curve = undefined;
      this.presses = []; this.pours = []; this.stirs = []; this.sprays = []; this.coverage = .4; this.base = [.1, .1, .1];
      this.glass = { h: 1, dh: 0, a: [0, 0], da: [0, 0] };
      this.alloc(nv, nd);
    }
    alloc(nv, nd) {
      const old = this.liquid; const oldV = this.vel;
      this.nv = nv; this.nd = nd;
      this.liquid = pair(nd, nd, LIQUID, 3); this.vel = pair(nv, nv);
      if (old) {   // quality change: carry the picture over
        for (let i = 0; i < 3; i++) {
          const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.liquid.r.tex[i], 0);
          draw('copy', { fb, w: nd, h: nd }, { uT: old.r.tex[i] }); gl.deleteFramebuffer(fb);
        }
        draw('copy', this.vel.r, { uT: oldV.r.t });
        [old.r, old.w, oldV.r, oldV.w, this.sharp, this.C, this.D, this.b1.r, this.b1.w, this.b2.r, this.b2.w, this.b3.r, this.b3.w, this.lens].forEach(free);
        this.levels.forEach((l) => { free(l.p.r); free(l.p.w); if (l.own) free(l.d); });
      }
      this.sharp = target(nd, nd, PHASE); this.C = target(nv, nv); this.D = target(nv, nv); this.cone = this.cone || target(128, 128);
      this.b1 = pair(nd >> 1, nd >> 1); this.b2 = pair(nd >> 2, nd >> 2); this.b3 = pair(nd >> 4, nd >> 4); this.lens = target(nd, nd);
      this.levels = [];
      for (let n = nv; n >= 12; n >>= 1) {
        this.levels.push({ n, p: pair(n, n, PRES, 1, gl.NEAREST), d: n === nv ? this.D : target(n, n, PRES, 1, gl.NEAREST), own: n !== nv });
        if (n % 2) break;
      }
    }
    seed(o) {
      this.plate = o;
      draw('seed', this.liquid.r, { uSeed: o.seed, uScale: o.scale, uOil: o.oil, uW: o.water.flat(), uO: o.oils.flat() });
      for (const t of [this.vel.r, this.levels[0].p.r]) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.clear(gl.COLOR_BUFFER_BIT); }
    }
    step(dt, time, k) {
      const { nv, nd, liquid, vel } = this;
      // platter
      const acc = Math.max(-14, Math.min(14, (this.omega - this.lastOmega) / dt)); this.lastOmega = this.omega;
      const G = this.glass, glass = [G.h, G.dh, this.curve ?? k.curve, 0], glassA = [G.a[0], G.a[1], G.da[0], G.da[1]];
      draw('cone', this.cone, { uSpk: this.speaker || ZERO12 });
      // No particles here: the fine spatter mist lands on the grid as small drops instead.
      for (const s of this.sprays) if (s.kind === 0 && !s.fromOil) this.pours.push({ x0: s.x, y0: s.y, x: s.x, y: s.y, r: s.r * .5, type: 4, amount: 1, seed: Math.random() * 99, color: s.color || [0, 0, 0] });
      const presses = this.presses.slice(0, 12), pours = this.pours.slice(-12), stirs = this.stirs.slice(0, 8), blooms = (this.blooms || []).slice(0, 24);

      draw('coarse', this.C, { uS: liquid.r.tex[0], uN: nv });
      draw('velocity', vel.w, {
        uVel: vel.r.t, uC: this.C.t, uN: nv, uDt: dt, uTime: time + (this.phase || 0), uDrag: k.drag, uVisc: k.visc, uSigma: k.sigma, uHeat: k.heat,
        uSpin: this.omega, uSpinAcc: acc, uSwirl: k.swirl, uOilVisc: k.oilVisc, uGlass: glass, uGlassA: glassA, uSpk: this.speaker || ZERO12, uCone: this.cone.t, uTilt: [this.tilt[0] * k.gravity, this.tilt[1] * k.gravity], uRun: this.run || [0, 0], uW: liquid.r.tex[1],
        uStirs: stirs.length, uStir: stirs.flatMap((s) => [s.x, s.y, s.vx, s.vy]), uStirR: stirs.flatMap((s) => [s.r, s.k]),
      }); vel.swap();
      draw('divergence', this.D, { uVel: vel.r.t, uC: this.C.t, uN: nv, uMarangoni: k.marangoni, uGlass: glass, uGlassA: glassA, uSpk: this.speaker || ZERO12, uCone: this.cone.t, uPresses: presses.length, uPress: presses.flatMap((p) => [p.x, p.y, p.r, p.rate]) });

      // Pressure: a multigrid V-cycle, starting from the last step's answer. Each level smooths, hands what is still wrong
      // to the next coarser one, and adds the correction that comes back. What is left unsolved makes still blobs shrink.
      const L = this.levels, light = TIERS[E.tier].light;
      const smooth = (l, steps) => { for (const om of steps) { draw('jacobi', l.p.w, { uP: l.p.r.t, uD: l.d.t, uN: l.n, uOm: om }); l.p.swap(); } };
      const some = light ? SMOOTH2 : SMOOTH3, z = L[L.length - 1];
      for (let i = 0; i < L.length - 1; i++) {
        smooth(L[i], some); draw('residual', L[i + 1].d, { uP: L[i].p.r.t, uD: L[i].d.t, uN: L[i].n });
        gl.bindFramebuffer(gl.FRAMEBUFFER, L[i + 1].p.r.fb); gl.clear(gl.COLOR_BUFFER_BIT);
      }
      smooth(z, z.steps ||= chebyshev(16, 4.6 / (z.n * z.n), 2));
      for (let i = L.length - 2; i >= 0; i--) { draw('prolong', L[i].p.w, { uP: L[i].p.r.t, uE: L[i + 1].p.r.t }); L[i].p.swap(); smooth(L[i], some); }
      draw('project', vel.w, { uP: L[0].p.r.t, uVel: vel.r.t, uN: nv }); vel.swap();

      draw('transport', liquid.w, { uDice: dice(),
        uS: liquid.r.tex[0], uW: liquid.r.tex[1], uO: liquid.r.tex[2], uVel: vel.r.t, uDiv: this.D.t, uDt: dt, uEvap: k.evap, uLinger: k.linger, uFade: this.fade || k.fade,
        uFine: k.fine ? 1 : 0, uBase: this.base, uPours: pours.length,
        uPourP: pours.flatMap((p) => [p.x0, p.y0, p.x, p.y]), uPourQ: pours.flatMap((p) => [p.r, p.type, p.amount, p.seed]), uPourC: pours.flatMap((p) => [p.color[0], p.color[1], p.color[2], p.color[3] || 0]),
        uBlooms: blooms.length, uBA: blooms.flatMap((b) => [b.x, b.y, b.R0, b.R1]), uBB: blooms.flatMap((b) => [b.Rm, b.core, b.ring, b.seed]),
        uBC: blooms.flatMap((b) => [b.ink[0], b.ink[1], b.ink[2], b.amp]), uBD: blooms.flatMap((b) => [b.bead, b.ink[3] || 0, 0, 0]),
      }); liquid.swap();
      // Sharpen writes to a spare texture, which then trades places with the phase attachment.
      for (let i = 0; i < 2; i++) {
        draw('sharpen', this.sharp, { uDice: dice(), uS: liquid.r.tex[0], uC: this.C.t, uBias: this.bias || 0 });
        const t = liquid.r.tex[0]; liquid.r.tex[0] = this.sharp.t; this.sharp.t = this.sharp.tex[0] = t;
        gl.bindFramebuffer(gl.FRAMEBUFFER, liquid.r.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, liquid.r.tex[0], 0); liquid.r.t = liquid.r.tex[0];
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.sharp.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      }
    }
    optics() {
      const { nd, b1, b2, b3 } = this, S = this.liquid.r.tex[0];
      draw('blur', b1.w, { uT: S, uDir: [1.6 / nd, 0] }); b1.swap(); draw('blur', b1.w, { uT: b1.r.t, uDir: [0, 1.6 / nd] }); b1.swap();
      draw('blur', b2.w, { uT: b1.r.t, uDir: [4.2 / nd, 0] }); b2.swap(); draw('blur', b2.w, { uT: b2.r.t, uDir: [0, 4.2 / nd] }); b2.swap();
      for (let i = 0; i < 2; i++) { draw('blur', b3.w, { uT: i ? b3.r.t : b2.r.t, uDir: [.0065, 0] }); b3.swap(); draw('blur', b3.w, { uT: b3.r.t, uDir: [0, .0065] }); b3.swap(); }
      draw('optics', this.lens, { uB3: b3.r.t, uS: S, uB1: b1.r.t, uB2: b2.r.t, uN: nd });
    }
  }

  /* ---------- small async readbacks (oil coverage, picture brightness) ---------- */
  const probe = target(8, 8); const meters = [];
  const meter = (tex, done) => {
    if (meters.length > 5) return;
    draw('copy', probe, { uT: tex });
    const buf = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf); gl.bufferData(gl.PIXEL_PACK_BUFFER, 1024, gl.STREAM_READ);
    gl.readPixels(0, 0, 8, 8, gl.RGBA, gl.FLOAT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    meters.push({ buf, done, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) }); gl.flush();
  };
  const pollMeters = () => {
    while (meters.length) {
      const m = meters[0], s = gl.clientWaitSync(m.sync, 0, 0);
      if (s !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED) return;
      const a = new Float32Array(256); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, m.buf); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, a); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteBuffer(m.buf); gl.deleteSync(m.sync); meters.shift(); m.done(a);
    }
  };

  /* ---------- engine ---------- */
  const TIERS = [
    { name: 'Ultra', nv: 384, nd: 1536, px: 1600, fine: true }, { name: 'High', nv: 320, nd: 1280, px: 1300, fine: true },
    { name: 'Medium', nv: 256, nd: 1024, px: 1000, fine: true }, { name: 'Low', nv: 192, nd: 768, px: 760, fine: false, light: true }, { name: 'Very low', nv: 128, nd: 512, px: 560, fine: false, light: true },
    { name: 'Lowest', nv: 96, nd: 384, px: 400, fine: false, light: true }];   // light: fewer passes for the pressure
  let label = 'WebGL 2'; { const x = gl.getExtension('WEBGL_debug_renderer_info'); if (x) label += ' · ' + (gl.getParameter(x.UNMASKED_RENDERER_WEBGL) || ''); }
  const E = { gl, TIERS, tier: 1, exposure: .5, full, kind: 'webgl', gpu: label + (PHASE === HALF ? ' · 16-bit oil' : '') };
  let scene, layerB, layerM, glow = [], frame = 0;

  const size = () => {
    const t = TIERS[E.tier], r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const s = Math.min(dpr, t.px / Math.max(1, Math.min(r.width, r.height)));
    const w = Math.max(2, Math.round(r.width * s)), h = Math.max(2, Math.round(r.height * s));
    if (scene && canvas.width === w && canvas.height === h) return;
    canvas.width = w; canvas.height = h;
    if (scene) { [scene.r, scene.w, layerB, layerM].forEach(free); glow.flatMap((g) => [g.r, g.w]).forEach(free); }
    scene = pair(w, h); layerB = target(w, h); layerM = target(w, h); glow = [4, 12].map((d) => pair(Math.max(2, (w / d) | 0), Math.max(2, (h / d) | 0)));
  };
  // Three nested clock glasses, smallest on top. The middle one is partly out of focus, so it runs a step coarser.
  const grids = (i) => { const t = TIERS[i], m = TIERS[Math.min(TIERS.length - 1, i + 1)]; return [[t.nv, t.nd], [m.nv, m.nd], [t.nv, t.nd]]; };
  // A picture on the lamp: a canvas from LL.paper, or null to take it away.
  const picTex = (src) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return { t, w: src.width, h: src.height }; };
  const noPic = picTex(Object.assign(document.createElement('canvas'), { width: 1, height: 1 })); let pic = null;
  E.setPicture = (cv) => { if (pic) gl.deleteTexture(pic.t); pic = cv ? picTex(cv) : null; };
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

  /** Visible size of the picture, in bottom-dish widths. */
  E.view = (zoom) => { const a = canvas.width / canvas.height; return a >= 1 ? [1 / zoom, 1 / zoom / a] : [a / zoom, 1 / zoom]; };
  /** Screen fraction (0..1, y down) to uv inside a dish. */
  E.toDish = (dish, sx, sy, zoom, pan) => {
    const o = dish.look || [0, 0], v = E.view(zoom), x = (sx - .5) * v[0] + pan[0] - o[0], y = (.5 - sy) * v[1] + pan[1] - o[1], c = Math.cos(-dish.angle), s = Math.sin(-dish.angle), k = dish.scale;
    return [(x * c - y * s) / k + .5, (x * s + y * c) / k + .5];
  };
  // k: the physics, or a function giving each dish its own
  E.step = (dt, time, k) => { for (const d of E.dishes) d.step(dt, time, { ...(typeof k === 'function' ? k(d) : k), fine: TIERS[E.tier].fine }); };

  E.render = (time, v) => {
    frame++; for (const d of E.dishes) d.optics();
    const T = E.top, M = E.middle, B = E.bottom, view = E.view(v.zoom);
    const edge = Math.max(.04, Math.min(.5, .17 * T.nd * view[0] / T.scale / canvas.width));
    const common = { uView: view, uPan: v.pan, uLens: v.lens, uDensity: v.density, uTime: time, uFeed: v.feedback, uGain: v.gain, uBlack: v.blacklight || 0, uLamp: v.lamp.flat(), uTablet: v.tablet, uRip: v.ripple || [0, 0, 0, 0], uPrev: scene.r.t,
      // The sheet: its longer side is picSize across, in units of the upper dish (the lamp lies still under all three).
      uPic: (pic || noPic).t, uPicS: pic ? ((a, s) => [a >= 1 ? s : s * a, a >= 1 ? s / a : s, 1, 0])(pic.w / pic.h, .5 * (v.picSize ?? 1)) : [1, 1, 0, 0] };
    // Lower dish lit by the lamp, the middle one over that picture, the upper one over that, seen by the camera.
    const paint = (d, out, under, a, k, m) => draw('composite', out, { ...common, uS: d.liquid.r.tex[0], uW: d.liquid.r.tex[1], uO: d.liquid.r.tex[2], uL: d.lens.t, uB1: d.b1.r.t, uCone: d.cone.t, uBelow: under,
      uA: [d.angle, d.scale, ...a], uGap: [d.glass.h, d.curve ?? v.curve, ...d.glass.a], uK: [(d.speaker || ZERO12)[0], ...k], uM: m, uLook: d.look || [0, 0, 0, 0] });
    const n = E.dishes.length;   // alone, the upper dish is lit by the lamp itself
    // Each dish's own dye strength and oil refraction scale its dye, gather, refraction and highlight.
    const own = (d) => (v.dishes || [])[E.all.indexOf(d)] || { lens: 1, dye: 1 };
    const K = (d, dye, g, r) => { const o = own(d); return [dye * o.dye, g * o.lens, r * o.lens]; };
    if (n > 1) paint(B, layerB, glow[1].r.t, [.55, .2], K(B, .62, .0062, .0012), [0, 1, 0, 1]);
    if (n > 2) paint(M, layerM, layerB.t, [.25, .1], K(M, .75, .0072, .0011), [.025 * own(M).lens, 0, 0, 0]);
    paint(T, scene.w, n === 3 ? layerM.t : n === 2 ? layerB.t : glow[1].r.t, [0, edge], K(T, 1, .0085, .0011), [.05 * own(T).lens, n === 1 ? 1 : 0, 1, 0]); scene.swap();
    const [a, b] = glow;
    draw('bright', a.w, { uT: scene.r.t, uPx: [1 / scene.r.w, 1 / scene.r.h] }); a.swap();
    draw('blur', a.w, { uT: a.r.t, uDir: [1.3 / a.r.w, 0] }); a.swap(); draw('blur', a.w, { uT: a.r.t, uDir: [0, 1.3 / a.r.h] }); a.swap();
    draw('copy', b.w, { uT: a.r.t }); b.swap();
    for (let i = 1; i < 3; i++) { draw('blur', b.w, { uT: b.r.t, uDir: [1.6 * i / b.r.w, 0] }); b.swap(); draw('blur', b.w, { uT: b.r.t, uDir: [0, 1.6 * i / b.r.h] }); b.swap(); }
    draw('finish', null, { uT: scene.r.t, uG1: a.r.t, uG2: b.r.t, uExp: E.exposure * v.brightness, uTime: time, uGrain: v.grain, uBloom: v.bloom, uRes: [canvas.width, canvas.height] });

    if (frame % 12 === 0) {   // camera auto-exposure and liquid level
      const d = frame % 48; const dish = [T, M, B][d / 12] ?? T;
      if (d === 36) meter(scene.r.t, (a) => { let s = 0; for (let i = 0; i < 64; i++) s += Math.max(a[i * 4], a[i * 4 + 1], a[i * 4 + 2]); E.luma = s / 64; });
      else if (E.dishes.includes(dish)) meter(dish.b3.r.t, (a) => { let s = 0; for (let i = 0; i < 64; i++) s += a[i * 4]; dish.coverage = s / 64 / .739; });
    }
    if (E.luma) { let want = Math.max(.4, Math.min(3, .76 / E.luma)); want += (.5 - want) * (v.blacklight || 0);   // under the blacklight the dark stays dark
      E.exposure += (want - E.exposure) * (E.metered ? .02 : 1); E.metered = true; }   // the first reading counts in full, so the show doesn't open on a flash
    pollMeters();
  };
  return E;
};
