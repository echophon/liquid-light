// Face fluxes A u* - c grad p are exactly what the pressure solve balanced; each cell's velocity is the
// average of its four faces. Projecting on faces cannot leave a pressure checkerboard behind.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var ustar: texture_2d<f32>;
@group(0) @binding(2) var<storage, read> p: array<f32>;
@group(0) @binding(3) var<storage, read> c: array<f32>;
@group(0) @binding(4) var vOut: texture_storage_2d<rgba16float, write>;
fn AU(i: vec2i, n: i32) -> vec2f { if (any(i < vec2i(0)) || any(i >= vec2i(n))) { return vec2f(0.0); } let v = textureLoad(ustar, i, 0); return v.xy * v.z; }
// c_f * (p_neighbour - p_here)
fn dp(j: vec2i, n: i32, c0: f32, p0: f32) -> f32 {
  if (any(j < vec2i(0)) || any(j >= vec2i(n))) { return -2.0 * c0 * p0; }
  let k = u32(j.y * n + j.x); let cn = c[k];
  if (cn <= 0.0) { return -c0 * p0; }
  return 2.0 * c0 * cn / (c0 + cn) * (p[k] - p0);
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = U.g[0].x; let n = i32(N); if (i32(id.x) >= n || i32(id.y) >= n) { return; }
  let i = vec2i(id.xy); let k = id.y * u32(n) + id.x; let c0 = c[k];
  // Beyond the rim too: the liquid squeezed out there has to be able to come back.
  let p0 = p[k]; let a = AU(i, n);
  let xr = 0.5 * (a.x + AU(i + vec2i(1, 0), n).x) - dp(i + vec2i(1, 0), n, c0, p0) * N;
  let xl = 0.5 * (a.x + AU(i - vec2i(1, 0), n).x) + dp(i - vec2i(1, 0), n, c0, p0) * N;
  let yu = 0.5 * (a.y + AU(i + vec2i(0, 1), n).y) - dp(i + vec2i(0, 1), n, c0, p0) * N;
  let yd = 0.5 * (a.y + AU(i - vec2i(0, 1), n).y) + dp(i - vec2i(0, 1), n, c0, p0) * N;
  textureStore(vOut, i, vec4f(clamp(0.5 * vec2f(xr + xl, yu + yd), vec2f(-3.0), vec2f(3.0)), 0.0, 0.0));
}
