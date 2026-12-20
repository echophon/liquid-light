// Shared by every kernel: the port of common.wgsl to three.js TSL. A dish is the unit square in uv; its glass wall is a
// circle of radius R.
//
// Two kinds of helper live here. Pure maths (noise, hashes, Bessel, droplets) are Fn()s with a layout, so TSL emits each
// once as a real WGSL function. Helpers that sample a texture or read the dish's parameters are plain JS functions that
// return nodes: TSL inlines them where they are called, and a texture can't be passed to a layout Fn.
import {
  Fn, float, int, vec2, vec3, vec4, floor, fract, dot, mix, smoothstep, exp, length, cos, atan, select, If, texture,
} from 'three/tsl';

export const R = 0.485;
export const PI = 3.14159265;

/* ---------- the dish's parameters (one storage buffer of vec4s; see Dish.pack in engine.js) ---------- */
// g[0] nv, nd, dt, time        g[1] drag, viscosity, surface tension, heat
// g[2] spin, spin accel, swirl, Marangoni      g[3] gravity tilt xy, glass gap, gap rate
// g[4] glass slope xy, slope rate xy           g[5] glass curvature, oil viscosity, evaporation, fade
// g[6] base dye rgb, oil-level bias            g[7] fine, pours, stirs, presses
// pours at 8 (3 vec4 each), stirs at 56 (2 each), presses at 72, speaker at 88..90, bn at 91, blooms at 92 (4 each)
export const DISH_VEC4 = 188;
export const dishParams = (P) => ({
  g: (i) => P.element(i),
  pour: (k) => { const o = int(8).add(k.mul(3)); return { a: P.element(o), b: P.element(o.add(1)), c: P.element(o.add(2)) }; },
  stir: (k) => { const o = int(56).add(k.mul(2)); return { a: P.element(o), b: P.element(o.add(1)) }; },
  press: (k) => P.element(int(72).add(k)),
  spk: (i) => P.element(88 + i),
  bn: () => P.element(91),
  bloom: (k) => { const o = int(92).add(k.mul(4)); return { a: P.element(o), b: P.element(o.add(1)), c: P.element(o.add(2)), d: P.element(o.add(3)) }; },
});

/* ---------- textures ---------- */
// One base node per texture, so every lookup shares its binding (a fresh texture() per lookup would each take a slot).
export const tex = (t) => {
  const base = texture(t);
  const s = (uv) => base.sample(uv).level(0);
  s.load = (i) => base.load(i);
  s.base = base;
  return s;
};

export const isSolid = (uv) => { const d = uv.sub(0.5); return dot(d, d).greaterThan(R * R); };

/* ---------- noise ---------- */
export const hash1 = Fn(([p]) => {
  const q = fract(vec3(p.xyx).mul(0.1031)).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
}, { p: 'vec2', return: 'float' });

export const hash2 = Fn(([p]) => {
  const q = fract(vec3(p.xyx).mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(q.xx.add(q.yz).mul(q.zy));
}, { p: 'vec2', return: 'vec2' });

const hash3 = Fn(([p0]) => {
  const p = fract(p0.mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
  p.addAssign(dot(p, p.yxz.add(33.33)));
  return fract(p.xxy.add(p.yxx).mul(p.zyx)).mul(2.0).sub(1.0);
}, { p0: 'vec3', return: 'vec3' });

export const noise3 = Fn(([p]) => {
  const i = floor(p).toConst(), f = p.sub(i).toConst();
  const u = f.mul(f).mul(f).mul(f.mul(f.mul(6.0).sub(15.0)).add(10.0)).toConst();
  const gr = (x, y, z) => { const o = vec3(x, y, z); return dot(hash3(i.add(o)), f.sub(o)); };
  return mix(
    mix(mix(gr(0, 0, 0), gr(1, 0, 0), u.x), mix(gr(0, 1, 0), gr(1, 1, 0), u.x), u.y),
    mix(mix(gr(0, 0, 1), gr(1, 0, 1), u.x), mix(gr(0, 1, 1), gr(1, 1, 1), u.x), u.y), u.z);
}, { p: 'vec3', return: 'float' });

export const fbm = Fn(([p0]) => {
  let p = p0, a = 0.5, s = float(0);
  for (let i = 0; i < 4; i++) { s = s.add(noise3(p).mul(a)); p = p.mul(2.03).add(7.1); a *= 0.5; }   // unrolled at build time
  return s;
}, { p0: 'vec3', return: 'float' });

/* ---------- droplets on a jittered lattice: xy centre, z radius, w coverage ---------- */
export const droplet = Fn(([p, seed, density]) => {
  const c = floor(p).toConst(); const best = vec4(0.0).toVar();
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
    const g = c.add(vec2(x, y)).toConst();
    const h = hash2(g.add(seed.mul(17.3))).toConst(); const k = hash1(g.mul(1.7).add(seed.mul(5.1))).toConst();
    If(k.lessThan(density), () => {
      const r = h.x.mul(h.x).mul(k.div(density)).mul(0.26).add(0.16).toConst(); const o = g.add(0.2).add(h.yx.mul(0.6)).toConst();
      const m = smoothstep(r.mul(0.85), r, length(p.sub(o))).oneMinus().toConst();
      If(m.greaterThan(best.w), () => { best.assign(vec4(o, r, m)); });
    });
  }
  return best;
}, { p: 'vec2', seed: 'float', density: 'float', return: 'vec4' });
export const droplets = (p, seed, density) => droplet(p, seed, density).w;

/* ---------- smooth B-spline lookup from four bilinear taps: hides the grid when magnified ---------- */
// t: a tex() helper, n: the texture's size in texels (square), baked in when the kernel is built.
export const bspline = (t, uv, n) => {
  const sz = float(n);
  const x0 = uv.mul(sz).sub(0.5).toConst(); const f = fract(x0).toConst(); const x = x0.sub(f).toConst();
  const f2 = f.mul(f).toConst(), f3 = f2.mul(f).toConst(), g = f.oneMinus();
  const w0 = g.mul(g).mul(g).div(6.0).toConst(); const w1 = f2.mul(-6.0).add(f3.mul(3.0)).add(4.0).div(6.0).toConst();
  const w3 = f3.div(6.0).toConst(); const w2 = w0.add(w1).add(w3).oneMinus();
  const s0 = w0.add(w1).toConst(), s1 = w2.add(w3).toConst();
  const a = x.sub(0.5).add(w1.div(s0)).div(sz).toConst(); const b = x.add(1.5).add(w3.div(s1)).div(sz).toConst();
  return t(a).mul(s0.x).add(t(vec2(b.x, a.y)).mul(s1.x)).mul(s0.y)
    .add(t(vec2(a.x, b.y)).mul(s0.x).add(t(b).mul(s1.x)).mul(s1.y));
};

/* ---------- the glass ---------- */
// The gap between the glasses at q (dish centre at 0): curved glass, pressed down and tipped.
export const gapRef = (k) => k.mul(0.12).add(1.0);
// Hele-Shaw: a closing gap pushes liquid out, fastest where the glasses are closest. c: the cone's shape here.
export const gapWith = (q, g3, g4, k, s, c) => g3.z.add(k.mul(dot(q, q))).add(dot(g4.xy, q)).add(s.x.mul(c)).max(0.08);
export const squeeze = (q, g3, g4, k, s, c) => g3.w.add(dot(g4.zw, q)).add(s.y.mul(c)).negate().div(gapWith(q, g3, g4, k, s, c));

/* ---------- the speaker ---------- */
// Bessel J_m(x) from its series; enough terms for x < 8. m is 0..3.
const besselJ = Fn(([m, x]) => {
  const h = x.mul(0.5).toConst(); const term = float(1.0).toVar();
  for (let j = 1; j <= 3; j++) If(m.greaterThanEqual(j), () => { term.mulAssign(h.div(j)); });
  const s = term.toVar(); const h2 = h.mul(h).toConst();
  for (let k = 1; k < 18; k++) { term.mulAssign(h2.negate().div(m.add(k).mul(k))); s.addAssign(term); }
  return s;
}, { m: 'float', x: 'float', return: 'float' });

// One of a drum's standing waves: still at the rim, peak 1. d: m, zero of J_m, weight.
const drumMode = Fn(([q, d, psi]) => {
  const out = float(0).toVar(); const rho = length(q).div(R).toConst();
  If(rho.lessThan(1.0).and(d.z.greaterThanEqual(0.001)), () => {
    const peak = select(d.x.lessThan(0.5), 1.0, select(d.x.lessThan(1.5), 0.5819, select(d.x.lessThan(2.5), 0.4865, 0.4344)));
    out.assign(d.z.mul(besselJ(d.x, d.y.mul(rho))).mul(cos(d.x.mul(atan(q.y, q.x).sub(psi)))).div(peak));
  });
  return out;
}, { q: 'vec2', d: 'vec4', psi: 'float', return: 'float' });

// The shape the speaker shakes the glass into right now. U: dishParams.
export const cone = (q, U) => { const s0 = U.spk(0); return drumMode(q, U.spk(1), s0.z).add(drumMode(q, U.spk(2), s0.z)); };

/* ---------- a drop of dye spreading ---------- */
// B: a bloom. a: centre xy, last front, this front   b: final radius, core and ring dye, seed
// c: ink (absorbance of one unit), lobes   d: bead radius on its first frame (else 0)
// How much dye a bloom leaves at rho (its final radius = 1): a dark core, a saturated ring, a denser front.
export const bloomDye = (B, rho, uv) => {
  const z = rho.sub(0.93).div(0.06);
  const C = B.b.y.mul(smoothstep(0.3, 0.5, rho).oneMinus()).add(B.b.z.mul(exp(z.mul(z).negate()).mul(0.8).add(1.0)));
  return C.mul(smoothstep(0.97, 1.03, rho).oneMinus()).mul(noise3(vec3(uv.div(B.b.x).mul(5.0), B.b.w.add(7.0))).mul(0.3).add(0.85));
};
// The front's radius scale toward direction dir: lobed, more so as the drop spreads.
export const lobes = (B, dir, rho) =>
  noise3(vec3(dir.mul(2.5), B.b.w)).add(noise3(vec3(dir.mul(6.0), B.b.w.add(3.0))).mul(0.5)).mul(B.c.w).mul(1.4).mul(smoothstep(0.0, 0.35, rho)).add(1.0);
