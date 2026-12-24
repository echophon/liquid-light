// Every edge in the gap as a lens: slope (xy, stored /100), curvature (z, stored /10000, so half floats never overflow).
// Between flat glasses the liquid is as thick as the gap everywhere except at its edges, where its surface curves away
// (the meniscus) and bends the light out of the projector's lens: a dark line around every drop and bubble, darkest
// where liquid meets gas, fainter where oil meets water. On an open slide the drops are domed beads: whole lenses.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var sTex: texture_2d<f32>;
@group(0) @binding(2) var b1: texture_2d<f32>;
@group(0) @binding(3) var b2: texture_2d<f32>;
@group(0) @binding(4) var samp: sampler;
@group(0) @binding(5) var lOut: texture_storage_2d<rgba16float, write>;
// How much a column bends light: water against air by .33; oil and water, nearly alike, hardly at all, so the edge
// between two liquids is a change of colour, not a line. Alcohol mixing into water bends it a little more where there
// is more of it: the swirls where they mix show as ripples of light and shade (schlieren).
fn optic(s: vec4f) -> f32 {
  let w = max(0.0, 1.0 - s.r - s.g);
  return 0.33 * (1.0 - clamp(s.g, 0.0, 1.0)) + 0.035 * clamp(s.r, 0.0, 1.0) + 0.05 * clamp(s.a, 0.0, 1.0) * w;
}
fn H(p: vec2f) -> f32 {
  // On bare glass the drops are low puddles, a little domed; cellophane flattens them partway, glass all the way.
  let open = 0.45 * smoothstep(3.0, 12.0, U.g[3].z);
  return optic(textureSampleLevel(sTex, samp, p, 0.0)) * 0.3 + optic(bspline(b1, samp, p)) * 0.7 + open * optic(bspline(b2, samp, p)) * 2.2;
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = U.g[0].y; if (f32(id.x) >= N || f32(id.y) >= N) { return; }
  let uv = (vec2f(id.xy) + 0.5) / N; let e = 1.5 / N;
  let c = H(uv); let l = H(uv - vec2f(e, 0.0)); let r = H(uv + vec2f(e, 0.0)); let d = H(uv - vec2f(0.0, e)); let u = H(uv + vec2f(0.0, e));
  textureStore(lOut, id.xy, vec4f(vec2f(r - l, u - d) / (2.0 * e) * 0.01, (l + r + d + u - 4.0 * c) / (e * e) * 0.0001, c));
}
