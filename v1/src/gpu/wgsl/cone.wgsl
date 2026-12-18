// The speaker's drum shape on this dish, once a frame, on a small grid: every other kernel samples it.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(dst); if (id.x >= n.x || id.y >= n.y) { return; }
  let q = (vec2f(id.xy) + 0.5) / vec2f(n) - 0.5;
  textureStore(dst, id.xy, vec4f(cone(q, U.spk), 0.0, 0.0, 0.0));
}
