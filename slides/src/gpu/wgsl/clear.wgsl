@group(0) @binding(0) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = textureDimensions(dst); if (id.x >= sz.x || id.y >= sz.y) { return; }
  textureStore(dst, id.xy, vec4f(0.0));
}
