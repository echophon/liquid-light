// Separable seven-tap Gaussian (bilinear taps); also downsamples when the target is smaller.
@group(0) @binding(0) var<uniform> D: vec4f;   // xy: step in source uv
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = textureDimensions(dst); if (id.x >= sz.x || id.y >= sz.y) { return; }
  let uv = (vec2f(id.xy) + 0.5) / vec2f(sz); let d = D.xy;
  var s = textureSampleLevel(src, samp, uv, 0.0) * 0.1964;
  s += (textureSampleLevel(src, samp, uv + d * 1.411, 0.0) + textureSampleLevel(src, samp, uv - d * 1.411, 0.0)) * 0.2969;
  s += (textureSampleLevel(src, samp, uv + d * 3.294, 0.0) + textureSampleLevel(src, samp, uv - d * 3.294, 0.0)) * 0.0945;
  s += (textureSampleLevel(src, samp, uv + d * 5.176, 0.0) + textureSampleLevel(src, samp, uv - d * 5.176, 0.0)) * 0.0104;
  textureStore(dst, id.xy, s);
}
