// A sheet of cellophane between the glasses. In the heat it works into long ridges side by side, bent into wavy lines
// like a fingerprint, and lies in faint creases from being crumpled. xy: the sine and cosine of the ridges' phase (the
// layers read its height from these: see ridge in common.wgsl); z: how much crease is here; w: how cooked (cook.wgsl).
@group(0) @binding(0) var<uniform> P: vec4f;   // seed, facets across the glass (the creases), ridges across, their angle
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
fn crease(p: vec2f, seed: f32) -> f32 {   // how near a crease between two flat facets
  let c = floor(p); var d1 = 9.0; var d2 = 9.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let g = c + vec2f(f32(x), f32(y)); let o = g + 0.1 + 0.8 * hash2(g + seed * 13.7); let d = length(p - o);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
  } }
  return 1.0 - smoothstep(0.0, 0.05, d2 - d1);
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(dst).x; if (id.x >= n || id.y >= n) { return; }
  let uv = (vec2f(id.xy) + 0.5) / f32(n); let w = vec2f(fbm(vec3f(uv * 3.0, P.x)), fbm(vec3f(uv * 3.0 + 5.0, P.x))) * 0.35;
  // The ridges: straight lines across, then bent by a slow warp (a ridge or two out of line over the glass) and a
  // quicker, smaller one, so they meander, bunch and part as in a thumbprint.
  let dir = vec2f(cos(P.w), sin(P.w));
  let th = 2.0 * PI * (P.z * dot(uv - 0.5, dir) + 5.0 * fbm(vec3f(uv * 1.3, P.x + 3.1)) + 1.4 * fbm(vec3f(uv * 3.2, P.x + 6.2)) + 0.35 * fbm(vec3f(uv * 7.0, P.x + 9.4)));
  textureStore(dst, id.xy, vec4f(sin(th), cos(th), 0.5 * crease((uv + w) * P.y, P.x), 0.0));   // w: not yet cooked (cook.wgsl)
}
