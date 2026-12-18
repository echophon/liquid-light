// Conservative Allen-Cahn, two iterations fused in one dispatch: a 20x20 tile with a 2-texel halo sits in
// shared memory, the first pass fills 18x18, the second writes the 16x16 middle.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var sIn: texture_2d<f32>;
@group(0) @binding(2) var cTex: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
@group(0) @binding(4) var sOut: texture_storage_2d<rgba16float, write>;
var<workgroup> t0: array<vec4f, 400>;
var<workgroup> t1: array<vec4f, 400>;

// s: the same difference one row either side, so the edge direction has no grid bias and small drops stay round
fn flux(a: f32, b: f32, t: f32, s: f32) -> f32 {
  let d = b - a; let g = vec2f(0.5 * d + 0.25 * s, t * 0.25); let m = 0.5 * (a + b);
  return 1.05 * d - m * (1.0 - m) * g.x / (length(g) + 0.008);
}
// .14 and .09 are a pair: on a one-texel checkerboard they must remove less than 100% together, or it flips forever.
fn cell(c: vec4f, L: vec4f, Rr: vec4f, D: vec4f, Up: vec4f, ld: f32, rd: f32, lu: f32, ru: f32, bias: f32) -> vec4f {
  let sum = flux(c.r, Rr.r, Up.r + ru - D.r - rd, ru - Up.r + rd - D.r) + flux(c.r, L.r, Up.r + lu - D.r - ld, lu - Up.r + ld - D.r)
          + flux(c.r, Up.r, Rr.r + ru - L.r - lu, ru - Rr.r + lu - L.r) + flux(c.r, D.r, Rr.r + rd - L.r - ld, rd - Rr.r + ld - L.r);
  var ph = c.r + 0.14 * sum;
  // No double-well here: added to this flux it becomes plain Allen-Cahn, which moves every edge by its curvature and
  // dissolves small drops in seconds. The flux alone conserves oil exactly. The oil-level bias acts on big pools only.
  ph += ph * (1.0 - ph) * bias;
  // Curvature flow melts what a pinched film leaves behind, and the teeth that grow along a sheared edge: anything
  // curved tighter than about five texels. Drops that small are particles; grid drops start at nine. Measured on the edge band only: inside a drop every level set is a tiny circle, whatever the drop's size.
  let g = vec2f(2.0 * (Rr.r - L.r) + rd + ru - ld - lu, 2.0 * (Up.r - D.r) + lu + ru - ld - rd) * 0.125; let g2 = dot(g, g) + 2e-4;
  let xx = Rr.r + L.r - 2.0 * c.r; let yy = Up.r + D.r - 2.0 * c.r; let xy = (ru + ld - lu - rd) * 0.25;
  let tang = xx + yy - (g.x * g.x * xx + 2.0 * g.x * g.y * xy + g.y * g.y * yy) / g2;
  ph += 0.09 * tang * smoothstep(0.18, 0.34, abs(tang) / sqrt(g2)) * smoothstep(0.12, 0.2, c.r * (1.0 - c.r));
  let lap = L + Rr + D + Up - 4.0 * c;
  return vec4f(clamp(ph, 0.0, 1.0), max(0.0, c.g + 0.2 * lap.g), c.b + 0.12 * lap.b, max(0.0, c.a + 0.05 * lap.a));   // a: dissolved alcohol, spreading slowly
}
fn uvOf(p: vec2i, n: i32) -> vec2f { return (vec2f(p) + 0.5) / f32(n); }
fn fetch(p: vec2i, n: i32) -> vec4f { return textureLoad(sIn, clamp(p, vec2i(0), vec2i(n - 1)), 0); }
// The oil-level correction moves big pools only: droplets would vanish under it. A drain (a strong negative bias) takes everything.
fn biasAt(p: vec2i, n: i32) -> f32 { let b = U.g[6].w; if (b < -0.1) { return b; } return b * smoothstep(0.3, 0.8, textureSampleLevel(cTex, samp, uvOf(p, n), 0.0).r); }

@compute @workgroup_size(16, 16)
fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u, @builtin(local_invocation_index) li: u32) {
  let n = i32(U.g[0].y); let o = vec2i(w.xy) * 16 - 2;
  for (var k = i32(li); k < 400; k += 256) { t0[k] = fetch(o + vec2i(k % 20, k / 20), n); }
  workgroupBarrier();
  for (var k = i32(li); k < 324; k += 256) {
    let x = 1 + k % 18; let y = 1 + k / 18; let j = y * 20 + x; let p = o + vec2i(x, y);
    t1[j] = cell(t0[j], t0[j - 1], t0[j + 1], t0[j - 20], t0[j + 20], t0[j - 21].r, t0[j - 19].r, t0[j + 19].r, t0[j + 21].r, biasAt(p, n));
  }
  workgroupBarrier();
  let x = i32(l.x) + 2; let y = i32(l.y) + 2; let j = y * 20 + x; let p = o + vec2i(x, y);
  if (p.x >= n || p.y >= n) { return; }
  let v = cell(t1[j], t1[j - 1], t1[j + 1], t1[j - 20], t1[j + 20], t1[j - 21].r, t1[j - 19].r, t1[j + 19].r, t1[j + 21].r, biasAt(p, n));
  textureStore(sOut, p, v);
}
