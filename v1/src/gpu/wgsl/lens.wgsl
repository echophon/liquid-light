// The oil as a lens: slope (xy, stored /100), curvature (z, stored /10000, so half floats never overflow), dome height (w).
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var pv: texture_2d<f32>;
@group(0) @binding(2) var b1: texture_2d<f32>;
@group(0) @binding(3) var b2: texture_2d<f32>;
@group(0) @binding(4) var b3: texture_2d<f32>;
@group(0) @binding(5) var samp: sampler;
@group(0) @binding(6) var lOut: texture_storage_2d<rgba16float, write>;
fn H(p: vec2f) -> f32 {
  let s = textureSampleLevel(pv, samp, p, 0.0); let a = bspline(b1, samp, p); let b = bspline(b2, samp, p);
  return smoothstep(0.15, 0.85, s.r) * 0.16 + a.r * 0.42 + b.r * 0.42 + (a.b - 1.0) * 0.28;
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = U.g[0].y; if (f32(id.x) >= N || f32(id.y) >= N) { return; }
  let uv = (vec2f(id.xy) + 0.5) / N; let e = 1.5 / N;
  let c = H(uv); let l = H(uv - vec2f(e, 0.0)); let r = H(uv + vec2f(e, 0.0)); let d = H(uv - vec2f(0.0, e)); let u = H(uv + vec2f(0.0, e));
  textureStore(lOut, id.xy, vec4f(vec2f(r - l, u - d) / (2.0 * e) * 0.01, (l + r + d + u - 4.0 * c) / (e * e) * 0.0001, bspline(b3, samp, uv).r * 0.75 + c * 0.25));
}
