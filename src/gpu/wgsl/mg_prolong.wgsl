// Coarse correction, interpolated bilinearly back onto the fine level.
@group(0) @binding(0) var<storage, read_write> pf: array<f32>;
@group(0) @binding(1) var<storage, read> cf: array<f32>;
@group(0) @binding(2) var<storage, read> pc: array<f32>;
fn P(x: i32, y: i32, n: i32) -> f32 { return pc[u32(clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1))]; }
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let nf = i32(round(sqrt(f32(arrayLength(&pf))))); let nc = nf / 2; let x = i32(id.x); let y = i32(id.y);
  if (x >= nf || y >= nf) { return; }
  let i = u32(y * nf + x); if (cf[i] <= 0.0) { return; }
  let xc = (f32(x) + 0.5) * 0.5 - 0.5; let yc = (f32(y) + 0.5) * 0.5 - 0.5;
  let x0 = i32(floor(xc)); let y0 = i32(floor(yc)); let fx = xc - f32(x0); let fy = yc - f32(y0);
  pf[i] += mix(mix(P(x0, y0, nc), P(x0 + 1, y0, nc), fx), mix(P(x0, y0 + 1, nc), P(x0 + 1, y0 + 1, nc), fx), fy);
}
