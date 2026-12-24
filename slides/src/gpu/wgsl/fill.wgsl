// A texture set to one value everywhere: an empty slide is all air.
@group(0) @binding(0) var<uniform> V: vec4f;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = textureDimensions(dst); if (id.x >= sz.x || id.y >= sz.y) { return; }
  textureStore(dst, id.xy, V);
}
