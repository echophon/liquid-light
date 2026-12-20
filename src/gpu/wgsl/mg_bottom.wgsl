// Coarsest level (at most 16 x 16) solved inside one workgroup: the whole grid lives in shared memory.
// Each update overshoots (successive over-relaxation, near the best factor for 16 cells), which settles in a quarter of
// the passes plain red-black needs. Every pass is two barriers, dear on small GPUs.
@group(0) @binding(0) var<storage, read_write> p: array<f32>;
@group(0) @binding(1) var<storage, read> b: array<f32>;
@group(0) @binding(2) var<storage, read> c: array<f32>;
var<workgroup> P: array<f32, 256>;
var<workgroup> Cw: array<f32, 256>;
fn nb(x: i32, y: i32, n: i32, c0: f32) -> vec2f {
  if (x < 0 || y < 0 || x >= n || y >= n) { return vec2f(2.0 * c0, 0.0); }   // p = 0 on the box face itself, on every level
  let j = u32(y * 16 + x); let cn = Cw[j];
  if (cn <= 0.0) { return vec2f(c0, 0.0); }
  return vec2f(2.0 * c0 * cn / (c0 + cn), P[j]);
}
@compute @workgroup_size(16, 16)
fn main(@builtin(local_invocation_id) l: vec3u) {
  let n = i32(round(sqrt(f32(arrayLength(&p))))); let x = i32(l.x); let y = i32(l.y);
  let inside = x < n && y < n; let li = l.y * 16u + l.x; var bi = 0.0;
  if (inside) { let i = u32(y * n + x); P[li] = p[i]; Cw[li] = c[i]; bi = b[i]; } else { P[li] = 0.0; Cw[li] = 0.0; }
  workgroupBarrier();
  for (var it = 0; it < 24; it++) {
    for (var col = 0; col < 2; col++) {
      if (inside && ((x + y) & 1) == col) {
        let c0 = Cw[li];
        if (c0 > 0.0) {
          let a = nb(x + 1, y, n, c0); let w = nb(x - 1, y, n, c0); let u = nb(x, y + 1, n, c0); let d = nb(x, y - 1, n, c0);
          P[li] += 1.65 * ((a.x * a.y + w.x * w.y + u.x * u.y + d.x * d.y - bi / f32(n * n)) / (a.x + w.x + u.x + d.x) - P[li]);
        } else { P[li] = 0.0; }
      }
      workgroupBarrier();
    }
  }
  if (inside) { p[u32(y * n + x)] = P[li]; }
}
