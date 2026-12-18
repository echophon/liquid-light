@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = textureDimensions(dst); if (id.x >= sz.x || id.y >= sz.y) { return; }
  textureStore(dst, id.xy, textureSampleLevel(src, samp, (vec2f(id.xy) + 0.5) / vec2f(sz), 0.0));
}
