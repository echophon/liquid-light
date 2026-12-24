// A sheet of cellophane between the glasses. Wet, it crinkles into long ridges side by side that meander like a
// fingerprint, fork and join, and it lies in faint creases from being crumpled. xy: the sine and cosine of the ridges' phase (the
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
// The ridges' course where they are: across the slide (P.w) give or take, wandering slowly and a little quicker.
fn course(p: vec2f, seed: f32, a0: f32) -> f32 { return a0 + 2.4 * (fbm(vec3f(p * 1.7, seed + 3.1)) - 0.5) + 0.9 * (fbm(vec3f(p * 4.3, seed + 8.7)) - 0.5); }
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(dst).x; if (id.x >= n || id.y >= n) { return; }
  let uv = (vec2f(id.xy) + 0.5) / f32(n); let w = vec2f(fbm(vec3f(uv * 3.0, P.x)), fbm(vec3f(uv * 3.0 + 5.0, P.x))) * 0.35;
  // The ridges as phasor noise: many small wave packets, each a ridge or two wide and running the ridges' course where it
  // sits, a little off it and a little closer or wider set, summed as complex numbers. Only the angle of the sum is
  // kept, so the ridges stand out evenly everywhere, and where packets of different courses meet they fork and join.
  // (Where the sum all but cancels, at a fork, the ridge flattens out.)
  let f = P.z; let cs = 1.7 / f; let cell = floor(uv / cs); var z = vec2f(0.0); var e = 0.0;
  for (var y = -2; y <= 2; y++) { for (var x = -2; x <= 2; x++) { for (var k = 0; k < 3; k++) {
    let gc = cell + vec2f(f32(x), f32(y)); let hs = gc * 1.17 + vec2f(f32(k) * 7.3, P.x * 3.7);
    let c = (gc + hash2(hs)) * cs; let r = hash2(hs + 19.1);
    let a = course(c, P.x, P.w) + 0.2 * (r.x - 0.5); let fk = f * (0.92 + 0.16 * r.y);
    let d = uv - c; let g = exp(-PI * dot(d, d) * (f / 1.7) * (f / 1.7));
    let ph = 2.0 * PI * (fk * dot(d, vec2f(cos(a), sin(a))) + hash1(hs + 4.4));
    z += g * vec2f(cos(ph), sin(ph)); e += g * g;
  } } }
  let s = z / sqrt(dot(z, z) + 0.04 * e);
  textureStore(dst, id.xy, vec4f(s.y, s.x, 0.5 * crease((uv + w) * P.y, P.x), 0.0));   // w: not yet cooked (cook.wgsl)
}
