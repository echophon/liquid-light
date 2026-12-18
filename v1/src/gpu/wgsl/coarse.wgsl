// Oil fraction, alcohol and film thickness, brought down to the velocity grid and smoothed.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var sTex: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var cOut: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = U.g[0].x; let n = u32(N); if (id.x >= n || id.y >= n) { return; }
  let uv = (vec2f(id.xy) + 0.5) / N; let e = 1.3 / N; var s = vec4f(0.0);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    s += f32((2 - abs(x)) * (2 - abs(y))) * textureSampleLevel(sTex, samp, uv + vec2f(f32(x), f32(y)) * e, 0.0);
  } }
  textureStore(cOut, id.xy, s / 16.0);
}
