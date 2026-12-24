// The projector's lens and the screen: focus, a little lateral colour, glow, a gentle vignette, a shoulder that keeps
// dyes saturated, and the screen's own faint grain.
struct G { view: vec4f, opt: vec4f, opt2: vec4f, lamp0: vec4f, win: vec4f, fin: vec4f }   // the start of composite.wgsl's
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var scene: texture_2d<f32>;
@group(0) @binding(3) var ga: texture_2d<f32>;
@group(0) @binding(4) var gb: texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}
fn look(uv: vec2f, ab: vec2f) -> vec3f {
  return vec3f(textureSampleLevel(scene, samp, uv - ab, 0.0).r, textureSampleLevel(scene, samp, uv, 0.0).g, textureSampleLevel(scene, samp, uv + ab, 0.0).b);
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / g.fin.zw; let q = uv - 0.5; let ab = q * dot(q, q) * 0.003;
  var c = look(uv, ab);
  // Out of focus: the lens spreads each point into a disc. Twelve taps on two rings.
  let f = g.opt.w;
  if (f > 0.001) {
    let r = f * 0.006 * vec2f(g.fin.w / g.fin.z, 1.0); var s = c;
    for (var i = 0; i < 12; i++) { let a = f32(i) * 0.5236 + select(0.0, 0.26, i % 2 == 1); s += look(uv + vec2f(cos(a), sin(a)) * r * select(1.0, 0.55, i % 2 == 1), ab); }
    c = s / 13.0;
  }
  c += (textureSampleLevel(ga, samp, uv, 0.0).rgb * 0.45 + textureSampleLevel(gb, samp, uv, 0.0).rgb * 0.6) * g.fin.y;
  c *= g.opt2.w * (1.0 - 0.3 * dot(q, q));
  let a = max(c - 0.62, vec3f(0.0)); c = min(c, vec3f(0.62)) + 0.38 * (1.0 - exp(-a / 0.38 * 0.8));
  c = pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.2));
  let n = hash1(pos.xy + fract(g.opt.z) * vec2f(917.0, 613.0)) - 0.5; c += n * g.fin.x * (0.35 + 0.65 * (1.0 - c));
  return vec4f(c, 1.0);
}
