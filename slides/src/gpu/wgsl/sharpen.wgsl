// Conservative Allen-Cahn on both edges, oil and gas, two iterations fused in one dispatch: a 20x20 tile with a
// 2-texel halo sits in shared memory, the first pass fills 18x18, the second writes the 16x16 middle.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var sIn: texture_2d<f32>;
@group(0) @binding(4) var sOut: texture_storage_2d<rgba16float, write>;
var<workgroup> t0: array<vec4f, 400>;
var<workgroup> t1: array<vec4f, 400>;

// s: the same difference one row either side, so the edge direction has no grid bias and small drops stay round
fn flux(a: f32, b: f32, t: f32, s: f32) -> f32 {
  let d = b - a; let g = vec2f(0.5 * d + 0.25 * s, t * 0.25); let m = 0.5 * (a + b);
  return 1.05 * d - m * (1.0 - m) * g.x / (length(g) + 0.008);
}
// One phase. The flux alone conserves it exactly, and is symmetric under phase -> 1 - phase, so where oil meets gas
// directly the two fields sharpen as one edge. .14 and .09 are a pair: on a one-texel checkerboard they must remove
// less than 100% together, or it flips forever.
// keep: how much curvature flow this phase gets (all of oil and air; none of steam, which comes and goes only by boiling
// and condensing, through the flow). Either way round: melted, steam would turn to liquid where it stood while its
// growing had pushed the liquid there out toward the slide's edge (a pump that swaps the colour at the edge for the
// colour where it boils); and allowed only to grow, every edge of steam would slowly eat the liquid around it.
fn sharp(c: f32, L: f32, Rr: f32, D: f32, Up: f32, ld: f32, rd: f32, lu: f32, ru: f32, keep: f32) -> f32 {
  let sum = flux(c, Rr, Up + ru - D - rd, ru - Up + rd - D) + flux(c, L, Up + lu - D - ld, lu - Up + ld - D)
          + flux(c, Up, Rr + ru - L - lu, ru - Rr + lu - L) + flux(c, D, Rr + rd - L - ld, rd - Rr + ld - L);
  var ph = c + 0.14 * sum;
  // Curvature flow melts what a pinched film leaves behind, and the teeth that grow along a sheared edge: anything curved
  // tighter than about five texels. Measured on the edge band only: inside a drop every level set is a tiny circle.
  let g = vec2f(2.0 * (Rr - L) + rd + ru - ld - lu, 2.0 * (Up - D) + lu + ru - ld - rd) * 0.125; let g2 = dot(g, g) + 2e-4;
  let xx = Rr + L - 2.0 * c; let yy = Up + D - 2.0 * c; let xy = (ru + ld - lu - rd) * 0.25;
  let tang = xx + yy - (g.x * g.x * xx + 2.0 * g.x * g.y * xy + g.y * g.y * yy) / g2;
  let melt = 0.09 * tang * smoothstep(0.18, 0.34, abs(tang) / sqrt(g2)) * smoothstep(0.12, 0.2, c * (1.0 - c));
  ph += melt * keep;
  return clamp(ph, 0.0, 1.0);
}
fn cell(c: vec4f, L: vec4f, Rr: vec4f, D: vec4f, Up: vec4f, ld: vec4f, rd: vec4f, lu: vec4f, ru: vec4f) -> vec4f {
  var o = sharp(c.r, L.r, Rr.r, D.r, Up.r, ld.r, rd.r, lu.r, ru.r, 1.0);
  var g = sharp(c.g, L.g, Rr.g, D.g, Up.g, ld.g, rd.g, lu.g, ru.g, clamp(c.b, 0.0, 1.0));
  let t = o + g; if (t > 1.0) { o /= t; g /= t; }   // oil and gas never more than fill the gap
  let lap = L + Rr + D + Up - 4.0 * c;
  return vec4f(o, g, clamp(c.b + 0.12 * lap.b, 0.0, 1.0), c.a);   // b: the air in the gas, mixing with the steam; a: alcohol, kept
}
fn fetch(p: vec2i, n: i32) -> vec4f { return textureLoad(sIn, clamp(p, vec2i(0), vec2i(n - 1)), 0); }

@compute @workgroup_size(16, 16)
fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u, @builtin(local_invocation_index) li: u32) {
  let n = i32(U.g[0].y); let o = vec2i(w.xy) * 16 - 2;
  for (var k = i32(li); k < 400; k += 256) { t0[k] = fetch(o + vec2i(k % 20, k / 20), n); }
  workgroupBarrier();
  for (var k = i32(li); k < 324; k += 256) {
    let x = 1 + k % 18; let y = 1 + k / 18; let j = y * 20 + x;
    t1[j] = cell(t0[j], t0[j - 1], t0[j + 1], t0[j - 20], t0[j + 20], t0[j - 21], t0[j - 19], t0[j + 19], t0[j + 21]);
  }
  workgroupBarrier();
  let x = i32(l.x) + 2; let y = i32(l.y) + 2; let j = y * 20 + x; let p = o + vec2i(x, y);
  if (p.x >= n || p.y >= n) { return; }
  textureStore(sOut, p, cell(t1[j], t1[j - 1], t1[j + 1], t1[j - 20], t1[j + 20], t1[j - 21], t1[j - 19], t1[j + 19], t1[j + 21]));
}
