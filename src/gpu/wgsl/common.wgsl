// Shared by every kernel. A dish is the unit square in uv; its glass wall is a circle of radius R.
const R: f32 = 0.485;
const PI: f32 = 3.14159265;

struct Pour { a: vec4f, b: vec4f, c: vec4f }   // a: from xy, to xy   b: radius, type, amount, seed   c: dye (w: glow)
struct Stir { a: vec4f, b: vec4f }             // a: xy, velocity xy  b: radius, strength
// g[0] nv, nd, dt, time        g[1] drag, viscosity, surface tension, heat
// g[2] spin, spin accel, swirl, Marangoni      g[3] gravity tilt xy, glass gap, gap rate
// g[4] glass slope xy, slope rate xy           g[5] glass curvature, oil viscosity, evaporation, fade
// g[6] base dye rgb, oil-level bias            g[7] fine, pours, stirs, presses
// spk[0] cone amplitude, its rate, the shape's angle on this dish   spk[1], spk[2] the two drum shapes: m, zero of J_m, weight
// A drop of dye spreading. a: centre xy, last front, this front   b: final radius, core and ring dye, seed
// c: ink (absorbance of one unit), lobes   d: bead radius on its first frame (else 0), glow
// bn: how many blooms, how fast alcohol fades, and which way dye runs on a tipped dish (zw)
struct Bloom { a: vec4f, b: vec4f, c: vec4f, d: vec4f }
struct Dish { g: array<vec4f, 8>, pours: array<Pour, 16>, stirs: array<Stir, 8>, press: array<vec4f, 16>, spk: array<vec4f, 3>, bn: vec4f, blooms: array<Bloom, 24> }
// How much dye a bloom leaves at rho (its final radius = 1): a dark core, a saturated ring, a denser front.
fn bloomDye(B: Bloom, rho: f32, uv: vec2f) -> f32 {
  let C = B.b.y * (1.0 - smoothstep(0.3, 0.5, rho)) + B.b.z * (1.0 + 0.8 * exp(-pow((rho - 0.93) / 0.06, 2.0)));
  return C * (1.0 - smoothstep(0.97, 1.03, rho)) * (0.85 + 0.3 * noise3(vec3f(uv / B.b.x * 5.0, B.b.w + 7.0)));
}
// The front's radius scale toward direction dir: lobed, more so as the drop spreads.
fn lobes(B: Bloom, dir: vec2f, rho: f32) -> f32 {
  return 1.0 + B.c.w * (noise3(vec3f(dir * 2.5, B.b.w)) + 0.5 * noise3(vec3f(dir * 6.0, B.b.w + 3.0))) * 1.4 * smoothstep(0.0, 0.35, rho);
}

fn isSolid(uv: vec2f) -> bool { let d = uv - 0.5; return dot(d, d) > R * R; }

// The gap between the glasses at q (dish centre at 0): curved glass, pressed down and tipped.
fn gapAt(q: vec2f, g3: vec4f, g4: vec4f, k: f32) -> f32 { return max(0.08, g3.z + k * dot(q, q) + dot(g4.xy, q)); }
fn gapRef(k: f32) -> f32 { return 1.0 + k * 0.12; }
// Bessel J_m(x) from its series; enough terms for x < 8.
fn besselJ(m: f32, x: f32) -> f32 {
  let h = 0.5 * x; var term = 1.0; for (var j = 1.0; j <= m; j += 1.0) { term *= h / j; }
  var s = term; let h2 = h * h;
  for (var k = 1.0; k < 18.0; k += 1.0) { term *= -h2 / (k * (k + m)); s += term; }
  return s;
}
// One of a drum's standing waves: still at the rim, peak 1. d: m, zero of J_m, weight.
fn drumMode(q: vec2f, d: vec4f, psi: f32) -> f32 {
  let rho = length(q) / R; if (rho >= 1.0 || d.z < 0.001) { return 0.0; }
  let peak = select(select(select(0.4344, 0.4865, d.x < 2.5), 0.5819, d.x < 1.5), 1.0, d.x < 0.5);
  return d.z * besselJ(d.x, d.y * rho) * cos(d.x * (atan2(q.y, q.x) - psi)) / peak;
}
// The shape the speaker shakes the glass into right now.
fn cone(q: vec2f, s: array<vec4f, 3>) -> f32 { return drumMode(q, s[1], s[0].z) + drumMode(q, s[2], s[0].z); }
// Hele-Shaw: a closing gap pushes liquid out, fastest where the glasses are closest. c: the cone's shape here.
fn gapWith(q: vec2f, g3: vec4f, g4: vec4f, k: f32, s: vec4f, c: f32) -> f32 { return max(0.08, g3.z + k * dot(q, q) + dot(g4.xy, q) + s.x * c); }
fn squeeze(q: vec2f, g3: vec4f, g4: vec4f, k: f32, s: vec4f, c: f32) -> f32 { return -(g3.w + dot(g4.zw, q) + s.y * c) / gapWith(q, g3, g4, k, s, c); }

fn hash1(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn hash2(p: vec2f) -> vec2f { var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
fn hash3(p0: vec3f) -> vec3f { var p = fract(p0 * vec3f(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0; }
fn gr3(i: vec3f, f: vec3f, o: vec3f) -> f32 { return dot(hash3(i + o), f - o); }
fn noise3(p: vec3f) -> f32 {
  let i = floor(p); let f = p - i; let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(mix(gr3(i, f, vec3f(0, 0, 0)), gr3(i, f, vec3f(1, 0, 0)), u.x), mix(gr3(i, f, vec3f(0, 1, 0)), gr3(i, f, vec3f(1, 1, 0)), u.x), u.y),
             mix(mix(gr3(i, f, vec3f(0, 0, 1)), gr3(i, f, vec3f(1, 0, 1)), u.x), mix(gr3(i, f, vec3f(0, 1, 1)), gr3(i, f, vec3f(1, 1, 1)), u.x), u.y), u.z);
}
fn fbm(p0: vec3f) -> f32 { var p = p0; var a = 0.5; var s = 0.0; for (var i = 0; i < 4; i++) { s += a * noise3(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }

// Droplets on a jittered lattice. Returns the droplet covering p: xy centre, z radius, w coverage.
fn droplet(p: vec2f, seed: f32, density: f32) -> vec4f {
  let c = floor(p); var best = vec4f(0.0);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let g = c + vec2f(f32(x), f32(y)); let h = hash2(g + seed * 17.3); let k = hash1(g * 1.7 + seed * 5.1);
    if (k < density) {
      let r = 0.16 + 0.26 * h.x * h.x * (k / density); let o = g + 0.2 + 0.6 * h.yx;
      let m = 1.0 - smoothstep(r * 0.85, r, length(p - o));
      if (m > best.w) { best = vec4f(o, r, m); }
    }
  } }
  return best;
}
fn droplets(p: vec2f, seed: f32, density: f32) -> f32 { return droplet(p, seed, density).w; }

// Smooth B-spline lookup from four bilinear taps: hides the grid when magnified.
fn bspline(t: texture_2d<f32>, s: sampler, uv: vec2f) -> vec4f {
  let sz = vec2f(textureDimensions(t)); var x = uv * sz - 0.5; let f = fract(x); x -= f;
  let f2 = f * f; let f3 = f2 * f;
  let w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0; let w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0; let w3 = f3 / 6.0; let w2 = 1.0 - w0 - w1 - w3;
  let s0 = w0 + w1; let s1 = w2 + w3;
  let a = (x - 0.5 + w1 / s0) / sz; let b = (x + 1.5 + w3 / s1) / sz;
  return (textureSampleLevel(t, s, a, 0.0) * s0.x + textureSampleLevel(t, s, vec2f(b.x, a.y), 0.0) * s1.x) * s0.y
       + (textureSampleLevel(t, s, vec2f(a.x, b.y), 0.0) * s0.x + textureSampleLevel(t, s, b, 0.0) * s1.x) * s1.y;
}
