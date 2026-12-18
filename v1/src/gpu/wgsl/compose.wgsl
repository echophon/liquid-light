// What the camera sees as oil: the grid plus droplet particles. r: visible oil, g: grid oil, b: film thickness.
@group(0) @binding(0) var sTex: texture_2d<f32>;
@group(0) @binding(1) var dTex: texture_2d<f32>;
@group(0) @binding(2) var pOut: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(pOut).x; if (id.x >= n || id.y >= n) { return; }
  let s = textureLoad(sTex, id.xy, 0); let d = textureLoad(dTex, id.xy, 0);
  textureStore(pOut, id.xy, vec4f(min(max(s.r, d.r), 1.0 - d.g), s.r, s.b, 0.0));
}
