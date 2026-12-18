// Projector lens and film: lateral colour, glow, vignette, a shoulder that keeps dyes saturated, grain.
struct G { view: vec4f, opt: vec4f, opt2: vec4f, lamp0: vec4f, lamp1: vec4f, lamp2: vec4f, fin: vec4f }   // the start of composite.wgsl's
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var scene: texture_2d<f32>;
@group(0) @binding(3) var ga: texture_2d<f32>;
@group(0) @binding(4) var gb: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / g.fin.zw; let q = uv - 0.5; let ab = q * dot(q, q) * 0.0045;
  var c = vec3f(textureSampleLevel(scene, samp, uv - ab, 0.0).r, textureSampleLevel(scene, samp, uv, 0.0).g, textureSampleLevel(scene, samp, uv + ab, 0.0).b);
  c += (textureSampleLevel(ga, samp, uv, 0.0).rgb * 0.55 + textureSampleLevel(gb, samp, uv, 0.0).rgb * 0.75) * g.fin.y;
  c *= g.opt2.w * (1.0 - 0.55 * dot(q, q));
  let a = max(c - 0.62, vec3f(0.0)); c = min(c, vec3f(0.62)) + 0.38 * (1.0 - exp(-a / 0.38 * 0.8));
  c = pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.2));
  let n = hash1(pos.xy + fract(g.opt.z) * vec2f(917.0, 613.0)) - 0.5; c += n * g.fin.x * (0.35 + 0.65 * (1.0 - c));
  return vec4f(c, 1.0);
}
