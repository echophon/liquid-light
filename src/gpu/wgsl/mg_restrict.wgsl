// Residual on the fine level, averaged onto the coarse one, with the coefficients averaged alongside.
@group(0) @binding(0) var<storage, read> pf: array<f32>;
@group(0) @binding(1) var<storage, read> bf: array<f32>;
@group(0) @binding(2) var<storage, read> cf: array<f32>;
@group(0) @binding(3) var<storage, read_write> pc: array<f32>;
@group(0) @binding(4) var<storage, read_write> bc: array<f32>;
@group(0) @binding(5) var<storage, read_write> cc: array<f32>;
fn nb(x: i32, y: i32, n: i32, c0: f32) -> vec2f {
  if (x < 0 || y < 0 || x >= n || y >= n) { return vec2f(2.0 * c0, 0.0); }   // p = 0 on the box face itself, on every level
  let j = u32(y * n + x); let cn = cf[j];
  if (cn <= 0.0) { return vec2f(c0, 0.0); }
  return vec2f(2.0 * c0 * cn / (c0 + cn), pf[j]);
}
fn resid(x: i32, y: i32, n: i32) -> f32 {
  let i = u32(y * n + x); let c0 = cf[i]; if (c0 <= 0.0) { return 0.0; }
  let p0 = pf[i]; let a = nb(x + 1, y, n, c0); let w = nb(x - 1, y, n, c0); let u = nb(x, y + 1, n, c0); let d = nb(x, y - 1, n, c0);
  return bf[i] - (a.x * (a.y - p0) + w.x * (w.y - p0) + u.x * (u.y - p0) + d.x * (d.y - p0)) * f32(n * n);
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let nf = i32(round(sqrt(f32(arrayLength(&pf))))); let nc = nf / 2;
  if (i32(id.x) >= nc || i32(id.y) >= nc) { return; }
  let x = 2 * i32(id.x); let y = 2 * i32(id.y); var r = 0.0; var c = 0.0;
  for (var dy = 0; dy < 2; dy++) { for (var dx = 0; dx < 2; dx++) { r += resid(x + dx, y + dy, nf); c += cf[u32((y + dy) * nf + x + dx)]; } }
  let k = id.y * u32(nc) + id.x; bc[k] = r * 0.25; cc[k] = c * 0.25; pc[k] = 0.0;
}
