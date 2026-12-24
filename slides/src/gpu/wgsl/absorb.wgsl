// How much of the lamp's light one layer soaks up, brought down to the heat grid: the darker the dye, the hotter it
// runs. Also how much of it is water (which boils), alcohol (which boils sooner) and oil.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var sTex: texture_2d<f32>;
@group(0) @binding(2) var wTex: texture_2d<f32>;
@group(0) @binding(3) var oTex: texture_2d<f32>;
@group(0) @binding(4) var samp: sampler;
@group(0) @binding(5) var aOut: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(aOut).x; if (id.x >= n || id.y >= n) { return; }
  var a = 0.0; var w = 0.0; var g = 0.0; var o = 0.0; let k = U.g[6].x * max(U.g[3].z, 0.15);
  for (var y = 0; y < 4; y++) { for (var x = 0; x < 4; x++) {
    let p = (vec2f(id.xy) + (vec2f(f32(x), f32(y)) + 0.5) / 4.0) / f32(n);
    let s = textureSampleLevel(sTex, samp, p, 0.0); let wat = max(0.0, 1.0 - s.r - s.g);
    let D = k * (textureSampleLevel(wTex, samp, p, 0.0).rgb * wat + textureSampleLevel(oTex, samp, p, 0.0).rgb * s.r);
    a += 1.0 - dot(exp(-D), vec3f(1.0 / 3.0)); w += wat; g += clamp(s.a, 0.0, 1.0) * wat; o += s.r;
  } }
  textureStore(aOut, id.xy, vec4f(a, w, g, o) / 16.0);
}
