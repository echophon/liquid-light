// One red-black Gauss-Seidel sweep of  sum_faces c_f (p_nb - p) N^2 = b  on one multigrid level.
// Every cell takes part: beyond the rim is a reservoir of easily moved liquid (the rest of the dish), so the rim is open
// and the domain is the same square on every level, which is what keeps the levels consistent.
override COLOR: u32 = 0u;
@group(0) @binding(0) var<storage, read_write> p: array<f32>;
@group(0) @binding(1) var<storage, read> b: array<f32>;
@group(0) @binding(2) var<storage, read> c: array<f32>;
fn nb(x: i32, y: i32, n: i32, c0: f32) -> vec2f {
  if (x < 0 || y < 0 || x >= n || y >= n) { return vec2f(2.0 * c0, 0.0); }   // p = 0 on the box face itself, on every level
  let j = u32(y * n + x); let cn = c[j];
  if (cn <= 0.0) { return vec2f(c0, 0.0); }
  return vec2f(2.0 * c0 * cn / (c0 + cn), p[j]);       // harmonic mean: right for a jump in mobility
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = i32(round(sqrt(f32(arrayLength(&p))))); let x = i32(id.x); let y = i32(id.y);
  if (x >= n || y >= n || ((id.x + id.y) & 1u) != COLOR) { return; }
  let i = u32(y * n + x); let c0 = c[i];
  if (c0 <= 0.0) { p[i] = 0.0; return; }
  let a = nb(x + 1, y, n, c0); let w = nb(x - 1, y, n, c0); let u = nb(x, y + 1, n, c0); let d = nb(x, y - 1, n, c0);
  p[i] = (a.x * a.y + w.x * w.y + u.x * u.y + d.x * d.y - b[i] / f32(n * n)) / (a.x + w.x + u.x + d.x);
}
