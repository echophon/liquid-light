// The glow source: a quarter-size copy keeping only what is bright.
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = textureDimensions(dst); if (id.x >= sz.x || id.y >= sz.y) { return; }
  let uv = (vec2f(id.xy) + 0.5) / vec2f(sz); let px = 1.0 / vec2f(textureDimensions(src)); var s = vec3f(0.0);
  for (var y = 0; y < 2; y++) { for (var x = 0; x < 2; x++) { s += textureSampleLevel(src, samp, uv + (vec2f(f32(x), f32(y)) * 2.0 - 1.0) * px, 0.0).rgb; } }
  s *= 0.25; textureStore(dst, id.xy, vec4f(s * s / (s + 0.6), 1.0));
}
