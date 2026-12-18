// Right-hand side of the pressure equation: div(A u*) - s, with s the divergence the liquid should have.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var ustar: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> rhs: array<f32>;
fn AU(i: vec2i, n: i32) -> vec2f { if (any(i < vec2i(0)) || any(i >= vec2i(n))) { return vec2f(0.0); } let v = textureLoad(ustar, i, 0); return v.xy * v.z; }
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = U.g[0].x; let n = i32(N); if (i32(id.x) >= n || i32(id.y) >= n) { return; }
  let i = vec2i(id.xy); let k = id.y * u32(n) + id.x;
  let div = 0.5 * (AU(i + vec2i(1, 0), n).x - AU(i - vec2i(1, 0), n).x + AU(i + vec2i(0, 1), n).y - AU(i - vec2i(0, 1), n).y) * N;
  rhs[k] = div - textureLoad(ustar, i, 0).w;
}
