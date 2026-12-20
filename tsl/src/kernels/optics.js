// The light path: the TSL port of compose, blur, lens, composite, bright, reduce, drops and finish (.wgsl).
import {
  Fn, float, int, uint, vec2, vec3, vec4, ivec2, dot, mix, smoothstep, exp, pow, length, normalize, sqrt, max, min, clamp,
  cos, sin, fract, select, If, Return, textureStore, globalId, invocationLocalIndex, workgroupArray, workgroupBarrier,
  atomicAdd, instanceIndex, positionGeometry, varying, screenCoordinate,
} from 'three/tsl';
import { R, tex, isSolid, bspline, hash1 } from './common.js';

const wg = (n) => Math.ceil(n / 8);
const grid = (fn, w, h = w) => Fn(fn)().compute([wg(w), wg(h), 1], [8, 8, 1]);
const cell2 = (w, h) => { const id = globalId.xy; If(id.x.greaterThanEqual(w).or(id.y.greaterThanEqual(h)), () => { Return(); }); return id; };
// rot(a) * v, as WGSL's mat2x2f(c, s, -s, c) * v
const rot = (a, v) => { const c = cos(a).toConst(), s = sin(a).toConst(); return vec2(c.mul(v.x).sub(s.mul(v.y)), s.mul(v.x).add(c.mul(v.y))); };

/* ---------- what the camera sees as oil: the grid plus droplet particles ---------- */
// r: visible oil, g: grid oil, b: film thickness
export const compose = (d) => grid(() => {
  const n = d.nd, id = cell2(n, n), S = tex(d.S), Dc = tex(d.dc.texture);
  const s = S.load(id).toConst(), dd = Dc.load(id).toConst();
  textureStore(d.pv, id, vec4(min(max(s.r, dd.r), dd.g.oneMinus()), s.r, s.b, 0.0));
}, d.nd);

/* ---------- separable seven-tap Gaussian (bilinear taps); also downsamples when the target is smaller ---------- */
// dir: the step in source uv, baked in.
export const blur = (src, dst, w, h, dir) => {
  const node = grid(() => {
    const id = cell2(w, h), S = tex(src); const uv = vec2(id).add(0.5).div(vec2(w, h)).toConst(); const dd = vec2(dir[0], dir[1]);
    let s = S(uv).mul(0.1964);
    s = s.add(S(uv.add(dd.mul(1.411))).add(S(uv.sub(dd.mul(1.411)))).mul(0.2969));
    s = s.add(S(uv.add(dd.mul(3.294))).add(S(uv.sub(dd.mul(3.294)))).mul(0.0945));
    s = s.add(S(uv.add(dd.mul(5.176))).add(S(uv.sub(dd.mul(5.176)))).mul(0.0104));
    textureStore(dst, id, s);
  }, w, h);
  return node;
};

/* ---------- the oil as a lens ---------- */
// slope (xy, stored /100), curvature (z, stored /10000, so half floats never overflow), dome height (w)
export const lens = (d) => grid(() => {
  const N = d.nd, id = cell2(N, N), pv = tex(d.pv), b1 = tex(d.b1), b2 = tex(d.b2), b3 = tex(d.b3);
  const H = (p) => {
    const s = pv(p).toConst(), a = bspline(b1, p, N >> 1).toConst(), b = bspline(b2, p, N >> 2).toConst();
    return smoothstep(0.15, 0.85, s.r).mul(0.16).add(a.r.mul(0.42)).add(b.r.mul(0.42)).add(a.b.sub(1.0).mul(0.28)).toConst();
  };
  const uv = vec2(id).add(0.5).div(N).toConst(), e = 1.5 / N;
  const c = H(uv), l = H(uv.sub(vec2(e, 0))), r = H(uv.add(vec2(e, 0))), dn = H(uv.sub(vec2(0, e))), u = H(uv.add(vec2(0, e)));
  textureStore(d.lens, id, vec4(vec2(r.sub(l), u.sub(dn)).mul(0.01 / (2 * e)), l.add(r).add(dn).add(u).sub(c.mul(4.0)).mul(0.0001 / (e * e)),
    bspline(b3, uv, N >> 4).r.mul(0.75).add(c.mul(0.25))));
}, d.nd);

/* ---------- the light path, walked back from the lens one dish at a time ---------- */
// The lower dish lit by the lamp, then the middle dish over that picture, then the upper dish over that. Each pass bends
// its lookup into the picture of the layer below, so the three dishes refract one another. One thread per screen pixel.
// G (vec4s): view, opt, opt2, lamp0..2, fin, rip, then 5 per layer (a, gap, k, m, o) from 8, then pic at 23.
//   view: visible size xy, pan xy   opt: lens, dye, time, feedback   opt2: gain, 0, LED tablet, exposure
//   fin: grain, bloom, width, height   rip: Faraday ripple strength, wavenumber, phase   pic: picture half size xy, on
//   a: angle, scale, out-of-focus mix, edge width   gap: glass gap, curvature, slope xy
//   k: cone amplitude, dye scale, light gather, refraction   m: highlight, lit by the lamp, camera pass, wall style
//   o: where the moving glass has carried the dish's picture (xy), and the prism of its tipped liquid (zw)
export const composite = ({ G, d, cur, layer, below, prev, out, pic, w, h }) => grid(() => {
  const id = cell2(w, h);
  const g = (i) => G.element(i).toConst();
  const view = g(0), opt = g(1), opt2 = g(2), lamp0 = g(3), lamp1 = g(4), lamp2 = g(5), rip = g(7), picG = g(23);
  const L0 = 8 + layer * 5; const Y = { a: g(L0), gap: g(L0 + 1), k: g(L0 + 2), m: g(L0 + 3), o: g(L0 + 4) };
  const tPV = tex(d.pv), tW = tex(d.W[cur]), tO = tex(d.O[cur]), tL = tex(d.lens), tB1 = tex(d.b1), tD = tex(d.dd.texture), tC = tex(d.cone);
  const tBelow = tex(below), tPrev = tex(prev), tPic = tex(pic);

  const gapRatio = (gl, q, cn) => pow(max(0.08, gl.x.add(gl.y.mul(dot(q, q))).add(dot(gl.zw, q)).add(cn)).div(gl.y.mul(0.12).add(1.0)), 0.7);
  const density = (pv, W, O0, H, e, D, gs) => {
    const ph = smoothstep(e.negate().add(0.5), e.add(0.5), pv.r); const dc = clamp(D.a, 0.0, 1.0).toConst();
    const O = mix(O0, D.rgb.div(max(D.a, 1e-4)), dc.mul(smoothstep(0.4, 0.6, pv.g).oneMinus()));
    const deep = H.mul(H);   // pools are deepest in the middle, for oil and water alike
    return gs.mul(mix(W.mul(pv.b).mul(H.oneMinus().mul(H.oneMinus()).mul(1.25).add(0.45)), O.mul(max(deep, dc.mul(0.35)).mul(1.2).add(0.36)).mul(mix(1.0, pv.b, 0.6)), ph));
  };
  // Light still reaching the lens after a surface of slope L.xy bends it, and where curvature focuses it.
  const gather = (L, k) => { const s = dot(L.xy, L.xy).mul(k).mul(k); return float(1.0).div(s.mul(2.2).add(1.0)).mul(clamp(L.z.mul(k).mul(0.0042).oneMinus(), 0.35, 2.6)); };
  // A picture on the lamp, under the dishes: what its paper and ink let through (baked in paper.js). It lies still on
  // the lamp while the dishes turn above it, and the liquid bends the view of it like everything else beneath.
  const sheet = (q) => {
    const u = vec2(q.x.div(picG.x.mul(2.0)).add(0.5), q.y.div(picG.y.mul(2.0)).negate().add(0.5)).toConst();   // the image's top row at the top
    const e = min(min(u.x, u.x.oneMinus()).mul(picG.x), min(u.y, u.y.oneMinus()).mul(picG.y));                 // how far inside the sheet's edge
    const t = tPic(clamp(u, vec2(0.0), vec2(1.0))).rgb;
    return select(picG.z.lessThan(0.5), vec3(1.0), mix(vec3(1.0), pow(t, vec3(2.2)), smoothstep(0.0, 0.0018, e)));
  };
  const lamp = (q) => {
    const t = opt.z, r = dot(q, q); const bulb = lamp0.rgb.mul(r.mul(-0.9).add(1.12));
    const a = t.mul(0.07); const dd = vec2(cos(a), sin(a)).toConst();
    const tt = sin(dot(q, dd).mul(4.0).add(t.mul(0.13))).mul(0.5).add(0.5); const ss = sin(dot(q, dd.yx.mul(vec2(1.0, -1.0))).mul(3.3).sub(t.mul(0.09))).mul(0.5).add(0.5);
    return mix(bulb, mix(mix(lamp0.rgb, lamp1.rgb, tt), lamp2.rgb, ss.mul(0.6)).mul(1.1), opt2.z).mul(sheet(q));
  };
  // Faraday ripples on the liquid while the bass is loud: three standing waves at 60 degrees, a shimmering lattice.
  // The surface slope (xy) and its height (z), for bending and focusing the light.
  const ripple = (q) => {
    let s = vec3(0.0);
    for (let i = 0; i < 3; i++) { const a = i * 2.0944 + 0.3; const dd = vec2(Math.cos(a), Math.sin(a)); const p = rip.y.mul(dot(dd, q)).toConst(); s = s.add(vec3(dd.mul(sin(p)).negate(), cos(p))); }
    return select(rip.x.lessThan(0.001), vec3(0.0), s.mul(cos(rip.z)).mul(rip.x).div(3.0));
  };
  // The picture of the layer below, at the place q on the projection.
  const under = (q) => { const v = q.sub(view.zw).div(view.xy).add(0.5).toConst(); return tBelow(vec2(v.x, v.y.oneMinus())).rgb; };

  const vUv = vec2(float(id.x).add(0.5).div(w), float(id.y).add(0.5).div(h).oneMinus()).toConst();
  const q = vUv.sub(0.5).mul(view.xy).add(view.zw).toConst();
  const uv = rot(Y.a.x.negate(), q.sub(Y.o.xy)).div(Y.a.y).add(0.5).toConst(); const r = length(uv.sub(0.5)).toConst();
  const lit = Y.m.y.greaterThan(0.5).toConst();
  const in1 = smoothstep(R - 0.0015, R + 0.0015, r).oneMinus().toConst();
  const L = vec4(0.0).toVar(), rp = vec3(0.0).toVar();
  If(in1.greaterThan(0.0), () => {
    const v = tL(uv).toConst(); L.assign(vec4(v.xy.mul(100.0), v.z.mul(10000.0), v.w).mul(in1)); rp.assign(ripple(uv.sub(0.5)).mul(in1));
  });
  const bend = rot(Y.a.x, L.xy.mul(opt.x).mul(Y.k.w).add(rp.xy.mul(select(lit, 0.004, 0.003)))).toVar();
  // A dish's wall is a thin lens of its own.
  const wr = r.sub(R).div(0.011).toConst(); const ring = exp(wr.mul(wr).negate()).toConst();
  const rn = q.sub(Y.o.xy).div(max(length(q.sub(Y.o.xy)), 1e-4)).toConst();
  If(Y.m.w.lessThan(0.5), () => { bend.addAssign(rn.mul(ring).mul(wr).mul(0.05)); });
  // Liquid between curved glasses thickens toward the rim: a weak diverging lens, so a deeper glass shows the dishes
  // beneath it smaller and bent.
  bend.addAssign(rot(Y.a.x, uv.sub(0.5)).mul(Y.gap.y).mul(in1.mul(0.0055)));
  // Tipped, the glass makes the liquid under it a wedge: a prism that shifts the view of everything beneath.
  bend.addAssign(Y.o.zw.mul(in1));

  const c = vec3(0.0).toVar();
  If(lit, () => { c.assign(select(r.lessThanEqual(R), lamp(q.add(bend)), vec3(0.0))); })
    .Else(() => { c.assign(vec3(under(q.add(bend.mul(0.93))).r, under(q.add(bend)).g, under(q.add(bend.mul(1.09))).b)); });
  If(in1.greaterThan(0.0), () => {
    const S = mix(bspline(tPV, uv, d.nd), tB1(uv), Y.a.z).toConst();   // out of focus below the camera's dish
    const uv2 = uv.add(L.xy.mul(opt.x).mul(Y.k.w).mul(Y.a.z.oneMinus().mul(0.2))).toConst();   // .2 x the refraction factor
    const cn = Y.k.x.mul(tC(uv).r);
    const D = density(S, tW(uv2).rgb, tO(uv2).rgb, L.w, Y.a.w, tD(uv2).toConst(), gapRatio(Y.gap, uv.sub(0.5), cn)).toConst();
    const ga = gather(L, opt.x.mul(Y.k.z)).toConst(); const gg = select(lit, mix(1.0, ga, 0.8), ga);
    const t = exp(D.mul(opt.y).mul(Y.k.y).negate()).mul(gg).mul(rp.z.mul(select(lit, 0.3, 0.25)).add(1.0)).toConst();
    const n = normalize(vec3(rot(Y.a.x, L.xy).mul(-0.05), 1.0)); const sp = pow(max(dot(n, normalize(vec3(0.32, 0.5, 1.0))), 0.0), 90.0);
    c.assign(mix(c, c.mul(t).add(sp.mul(Y.m.x).mul(opt.x)), in1));
  });
  If(Y.m.w.lessThan(0.5), () => {
    c.mulAssign(ring.mul(sin(wr.mul(5.0)).mul(0.5).add(0.5)).mul(-0.55).add(1.0)); c.addAssign(ring.mul(0.035).mul(max(0.0, dot(rn, vec2(0.5, 0.8)))));
  }).Else(() => {
    const wb = length(q).div(Y.a.y).sub(R).div(0.009).toConst(); const wb2 = wb.add(0.8);
    c.mulAssign(exp(wb.mul(wb).negate()).mul(-0.6).add(1.0)); c.addAssign(exp(wb2.mul(wb2).mul(-3.0)).mul(0.03));
  });
  If(Y.m.z.greaterThan(0.5), () => {   // the camera: gain, and a camera pointed back at its own projection
    c.mulAssign(opt2.x);
    If(opt.w.greaterThan(0.001), () => {
      const f = rot(0.012, vUv.sub(0.5).mul(view.xy)).div(view.xy).mul(0.985).add(0.5).toConst();
      c.assign(mix(c, max(c, tPrev(vec2(f.x, f.y.oneMinus())).rgb.mul(0.985)), opt.w));
    });
  });
  textureStore(out, id, vec4(min(c, vec3(8.0)), 1.0));
}, w, h);

/* ---------- the glow source: a quarter-size copy keeping only what is bright ---------- */
export const bright = (src, sw, sh, dst, w, h) => grid(() => {
  const id = cell2(w, h), S = tex(src); const uv = vec2(id).add(0.5).div(vec2(w, h)).toConst(); const px = vec2(1 / sw, 1 / sh);
  let s = vec3(0.0);
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) s = s.add(S(uv.add(vec2(x * 2 - 1, y * 2 - 1).mul(px))).rgb);
  const m = s.mul(0.25).toConst(); textureStore(dst, id, vec4(m.mul(m).div(m.add(0.6)), 1.0));
}, w, h);

/* ---------- sums on the GPU: oil inside a dish (mode 0) or picture brightness (mode 1), into fixed-point atomics ---------- */
export const reduce = (src, w, h, mode, slot, scale, sums) => Fn(() => {
  const acc = workgroupArray('float', 256), id = globalId.xy, li = invocationLocalIndex, S = tex(src);
  const v = float(0.0).toVar();
  If(id.x.lessThan(w).and(id.y.lessThan(h)), () => {
    const t = S.load(id).toConst();
    if (mode === 0) If(isSolid(vec2(id).add(0.5).div(vec2(w, h))).not(), () => { v.assign(clamp(t.r, 0.0, 1.0)); });
    else v.assign(max(t.r, max(t.g, t.b)));
  });
  acc.element(li).assign(v); workgroupBarrier();
  for (let s = 128; s > 0; s >>= 1) { If(li.lessThan(s), () => { acc.element(li).addAssign(acc.element(li.add(s))); }); workgroupBarrier(); }   // unrolled
  If(li.equal(0), () => { atomicAdd(sums.element(slot), uint(acc.element(uint(0)).mul(scale))); });
})().compute([Math.ceil(w / 16), Math.ceil(h / 16), 1], [16, 16, 1]);

/* ---------- droplet particles, drawn at grid resolution ---------- */
// Two passes of one instanced quad: coverage (max blend) and dye (added, premultiplied). kind < 0 is a free slot.
export const dropsMaterial = (MaterialClass, partA, partB, nd, which) => {
  const m = new MaterialClass();
  const p = partA.element(instanceIndex); const ext = p.z.add(1.5 / nd); const local = positionGeometry.xy.mul(ext);
  const wpos = p.xy.add(local);
  m.vertexNode = select(p.w.lessThan(0.0), vec4(2.0, 2.0, 2.0, 1.0), vec4(wpos.x.mul(2.0).sub(1.0), wpos.y.mul(-2.0).add(1.0), 0.0, 1.0));
  const vLocal = varying(local), vR = varying(p.z), vKind = varying(p.w), vCol = varying(partB.element(instanceIndex).rgb);
  m.fragmentNode = Fn(() => {
    const c = clamp(vR.sub(length(vLocal)).mul(nd).add(0.5), 0.0, 1.0).mul(smoothstep(0.0006, 0.0014, vR)).toConst();   // fades as it dissolves
    const oil = vKind.lessThan(0.5);
    return which === 'cover' ? select(oil, vec4(c, 0.0, 0.0, 0.0), vec4(0.0, c, 0.0, 0.0)) : select(oil, vec4(vCol.mul(c), c), vec4(0.0));
  })();
  m.depthTest = false; m.depthWrite = false;
  return m;
};

/* ---------- projector lens and film: lateral colour, glow, vignette, a shoulder that keeps dyes saturated, grain ---------- */
export const finishMaterial = (MaterialClass, G, scene, ga, gb) => {
  const m = new MaterialClass(); const S = tex(scene), A = tex(ga), B = tex(gb);
  m.fragmentNode = Fn(() => {
    const opt = G.element(1), opt2 = G.element(2), fin = G.element(6).toConst();
    const pos = screenCoordinate.xy.toConst(); const uv = pos.div(fin.zw).toConst(); const q = uv.sub(0.5).toConst(); const ab = q.mul(dot(q, q)).mul(0.0045).toConst();
    const c = vec3(S(uv.sub(ab)).r, S(uv).g, S(uv.add(ab)).b).toVar();
    c.addAssign(A(uv).rgb.mul(0.55).add(B(uv).rgb.mul(0.75)).mul(fin.y));
    c.mulAssign(opt2.w.mul(dot(q, q).mul(-0.55).add(1.0)));
    const a = max(c.sub(0.62), vec3(0.0)).toConst(); c.assign(min(c, vec3(0.62)).add(exp(a.div(0.38).mul(-0.8)).oneMinus().mul(0.38)));
    c.assign(pow(max(c, vec3(0.0)), vec3(1.0 / 2.2)));
    const n = hash1(pos.add(vec2(917.0, 613.0).mul(fract(opt.z)))).sub(0.5);
    c.addAssign(n.mul(fin.x).mul(c.oneMinus().mul(0.65).add(0.35)));
    return vec4(c, 1.0);
  })();
  m.depthTest = false; m.depthWrite = false;
  return m;
};
