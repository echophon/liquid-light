// Light path, walked back from the lens one dish at a time: the lower dish lit by the lamp, then the middle dish over
// that picture, then the upper dish over that. Each pass bends its lookup into the picture of the layer below, so the
// three dishes refract one another. One thread per screen pixel.
struct Layer { a: vec4f, gap: vec4f, k: vec4f, m: vec4f, o: vec4f }
// a: angle, scale, out-of-focus mix, edge width      gap: glass gap, curvature, slope xy
// k: cone amplitude, dye scale, light gather, refraction      m: highlight, lit by the lamp, camera pass, wall style
// o: where the moving glass has carried the dish's picture (xy), and the prism of its tipped liquid (zw)
struct G { view: vec4f, opt: vec4f, opt2: vec4f, lamp0: vec4f, lamp1: vec4f, lamp2: vec4f, fin: vec4f, rip: vec4f, L: array<Layer, 3>, pic: vec4f }
// view: visible size xy, pan xy   opt: lens, dye, time, feedback   opt2: gain, blacklight, LED tablet, exposure
// fin: grain, bloom, width, height   rip: Faraday ripple strength, wavenumber, phase, Newton's rings   pic: picture half size xy, on
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var<uniform> P: vec4f;            // which layer
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var tPV: texture_2d<f32>;
@group(0) @binding(4) var tW: texture_2d<f32>;
@group(0) @binding(5) var tO: texture_2d<f32>;
@group(0) @binding(6) var tL: texture_2d<f32>;
@group(0) @binding(7) var tB1: texture_2d<f32>;
@group(0) @binding(8) var tD: texture_2d<f32>;
@group(0) @binding(9) var tC: texture_2d<f32>;
@group(0) @binding(10) var below: texture_2d<f32>;
@group(0) @binding(11) var prev: texture_2d<f32>;
@group(0) @binding(12) var outTex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(13) var tPic: texture_2d<f32>;
@group(0) @binding(14) var tV: texture_2d<f32>;

fn rot(a: f32) -> mat2x2f { let c = cos(a); let s = sin(a); return mat2x2f(c, s, -s, c); }
fn unpackL(v: vec4f) -> vec4f { return vec4f(v.xy * 100.0, v.z * 10000.0, v.w); }
// Where the glasses are pressed together there is less liquid to colour the light. cn: the speaker's push here.
fn glassGap(gl: vec4f, q: vec2f, cn: f32) -> f32 { return max(0.08, gl.x + gl.y * dot(q, q) + dot(gl.zw, q) + cn); }
fn gapRatio(gap: f32, curve: f32) -> f32 { return pow(gap / (1.0 + curve * 0.12), 0.7); }
// Newton's rings: light bouncing between two glasses nearly touching cancels or adds up by colour, so each ring marks
// one thickness of the gap. They show only where a hand or the speaker brings the glasses close.
fn newton(gap: f32) -> vec3f { return 1.0 + 0.5 * g.rip.w * (1.0 - smoothstep(0.2, 0.75, gap)) * cos(2.0 * PI * (gap - 0.1) / (0.075 * vec3f(1.2, 1.0, 0.84))); }
// Dye here: rgb absorbance, and in w how much glows (+) or is pearl (-).
fn density(pv: vec4f, W: vec4f, O0: vec4f, H: f32, e: f32, D: vec4f, gs: f32) -> vec4f {
  let ph = smoothstep(0.5 - e, 0.5 + e, pv.r);
  let dc = clamp(D.a, 0.0, 1.0); let O = mix(O0, vec4f(D.rgb / max(D.a, 1e-4), 0.0), dc * (1.0 - smoothstep(0.4, 0.6, pv.g)));
  let deep = H * H;   // pools are deepest in the middle, for oil and water alike
  return gs * mix(W * pv.b * (0.45 + 1.25 * (1.0 - H) * (1.0 - H)), O * (0.36 + 1.2 * max(deep, 0.35 * dc)) * mix(1.0, pv.b, 0.6), ph);
}
// A fluorescent dye gives off light of its own hue, most of it under the blacklight and a little under the white lamp.
// The hue is what the dye would pass at a modest strength, so a dark core glows as brightly as its edge.
fn glow(D: vec4f) -> vec3f {
  return exp(-2.2 * D.rgb / max(max(D.r, max(D.g, D.b)), 1e-4)) * (1.0 - exp(-0.9 * max(D.w, 0.0))) * (0.1 + 1.5 * g.opt2.y);
}
// Pearl: flakes of mica lying in the liquid, which turn with it. Their tilt follows the folds the flow has drawn the
// pearl into, and swings where the liquid shears, so a swirl shows as satin. Returns what the flakes do to the light.
fn special(uv: vec2f, ph: f32) -> f32 { return mix(textureSampleLevel(tW, samp, uv, 0.0).a, textureSampleLevel(tO, samp, uv, 0.0).a, ph); }
fn pearl(uv: vec2f, ph: f32, amt: f32, fr: mat2x2f) -> vec3f {
  let e = 2.0 / f32(textureDimensions(tW).x); let h = 1.0 / f32(textureDimensions(tV).x);
  let s = vec2f(special(uv + vec2f(e, 0.0), ph) - special(uv - vec2f(e, 0.0), ph), special(uv + vec2f(0.0, e), ph) - special(uv - vec2f(0.0, e), ph));
  let vx = (textureSampleLevel(tV, samp, uv + vec2f(h, 0.0), 0.0).xy - textureSampleLevel(tV, samp, uv - vec2f(h, 0.0), 0.0).xy) / (2.0 * h);
  let vy = (textureSampleLevel(tV, samp, uv + vec2f(0.0, h), 0.0).xy - textureSampleLevel(tV, samp, uv - vec2f(0.0, h), 0.0).xy) / (2.0 * h);
  let st = vec2f(vx.x - vy.y, vy.x + vx.y);
  let n = fr * (s / (length(s) + 0.008 + 0.012 * amt)) + 0.9 * st / (length(st) + 0.6);
  let sheen = clamp(0.5 + 0.5 * dot(n, vec2f(0.55, 0.83)), 0.0, 1.0);
  let lit = mix(vec3f(0.2, 0.2, 0.27), vec3f(1.35, 1.3, 1.2), sheen * sheen * (3.0 - 2.0 * sheen));
  return mix(vec3f(1.0), lit, 1.0 - exp(-2.5 * amt));
}
// Light still reaching the lens after a surface of slope L.xy bends it, and where curvature focuses it.
fn gather(L: vec4f, k: f32) -> f32 { let s = dot(L.xy, L.xy) * k * k; return 1.0 / (1.0 + s * 2.2) * clamp(1.0 - L.z * k * 0.0042, 0.35, 2.6); }
// A picture on the lamp, under the dishes: what its paper and ink let through (baked in paper.js). It lies still on
// the lamp while the dishes turn above it, and the liquid bends the view of it like everything else beneath.
fn sheet(q: vec2f) -> vec3f {
  if (g.pic.z < 0.5) { return vec3f(1.0); }
  let u = vec2f(0.5 + q.x / (2.0 * g.pic.x), 0.5 - q.y / (2.0 * g.pic.y));   // the image's top row at the top
  let e = min(min(u.x, 1.0 - u.x) * g.pic.x, min(u.y, 1.0 - u.y) * g.pic.y);   // how far inside the sheet's edge
  let t = textureSampleLevel(tPic, samp, clamp(u, vec2f(0.0), vec2f(1.0)), 0.0).rgb;
  return mix(vec3f(1.0), pow(t, vec3f(2.2)), smoothstep(0.0, 0.0018, e));
}
fn lamp(q: vec2f) -> vec3f {
  let t = g.opt.z; let r = dot(q, q); let bulb = g.lamp0.rgb * (1.12 - 0.9 * r);
  let a = t * 0.07; let d = vec2f(cos(a), sin(a));
  let tt = 0.5 + 0.5 * sin(dot(q, d) * 4.0 + t * 0.13); let ss = 0.5 + 0.5 * sin(dot(q, d.yx * vec2f(1.0, -1.0)) * 3.3 - t * 0.09);
  return mix(bulb, mix(mix(g.lamp0.rgb, g.lamp1.rgb, tt), g.lamp2.rgb, ss * 0.6) * 1.1, g.opt2.z) * sheet(q);
}
// Faraday ripples on the liquid while the bass is loud: three standing waves at 60 degrees, a shimmering lattice.
// Returns the surface slope (xy) and its height (z), for bending and focusing the light.
fn ripple(q: vec2f) -> vec3f {
  if (g.rip.x < 0.001) { return vec3f(0.0); }
  let k = g.rip.y; let tw = cos(g.rip.z); var s = vec3f(0.0);
  for (var i = 0; i < 3; i++) {
    let a = f32(i) * 2.0944 + 0.3; let d = vec2f(cos(a), sin(a)); let p = k * dot(d, q);
    s += vec3f(-d * sin(p), cos(p));
  }
  return s * tw * g.rip.x / 3.0;
}
// The picture of the layer below, at the place q on the projection.
fn under(q: vec2f) -> vec3f {
  let v = (q - g.view.zw) / g.view.xy + 0.5;
  return textureSampleLevel(below, samp, vec2f(v.x, 1.0 - v.y), 0.0).rgb;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = textureDimensions(outTex); if (id.x >= sz.x || id.y >= sz.y) { return; }
  let Y = g.L[u32(P.x)];
  let vUv = vec2f((f32(id.x) + 0.5) / f32(sz.x), 1.0 - (f32(id.y) + 0.5) / f32(sz.y));
  let q = (vUv - 0.5) * g.view.xy + g.view.zw;
  let fr = rot(Y.a.x); let uv = rot(-Y.a.x) * (q - Y.o.xy) / Y.a.y + 0.5; let r = length(uv - 0.5);
  let lit = Y.m.y > 0.5;
  let in1 = 1.0 - smoothstep(R - 0.0015, R + 0.0015, r);
  var L = vec4f(0.0); var rp = vec3f(0.0);
  if (in1 > 0.0) { L = unpackL(textureSampleLevel(tL, samp, uv, 0.0)) * in1; rp = ripple(uv - 0.5) * in1; }
  var bend = fr * (L.xy * g.opt.x * Y.k.w + rp.xy * select(0.003, 0.004, lit));
  // A dish's wall is a thin lens of its own.
  let w = (r - R) / 0.011; let ring = exp(-w * w); let rn = (q - Y.o.xy) / max(length(q - Y.o.xy), 1e-4);
  if (Y.m.w < 0.5) { bend += rn * ring * w * 0.05; }
  // Liquid between curved glasses thickens toward the rim: a weak diverging lens, so a deeper glass shows the dishes
  // beneath it smaller and bent.
  bend += fr * (uv - 0.5) * Y.gap.y * 0.0055 * in1;
  // Tipped, the glass makes the liquid under it a wedge: a prism that shifts the view of everything beneath.
  bend += Y.o.zw * in1;

  var c: vec3f;
  if (lit) { c = select(vec3f(0.0), lamp(q + bend), r <= R); }
  else { c = vec3f(under(q + bend * 0.93).r, under(q + bend).g, under(q + bend * 1.09).b); }
  if (in1 > 0.0) {
    let S = mix(bspline(tPV, samp, uv), textureSampleLevel(tB1, samp, uv, 0.0), Y.a.z);   // out of focus below the camera's dish
    let uv2 = uv + L.xy * g.opt.x * Y.k.w * 0.2 * (1.0 - Y.a.z);   // .2 x the refraction factor: .00022 at the default
    let cn = Y.k.x * textureSampleLevel(tC, samp, uv, 0.0).r;
    let gap = glassGap(Y.gap, uv - 0.5, cn);
    let D = density(S, textureSampleLevel(tW, samp, uv2, 0.0), textureSampleLevel(tO, samp, uv2, 0.0), L.w, Y.a.w, textureSampleLevel(tD, samp, uv2, 0.0), gapRatio(gap, Y.gap.y)) * g.opt.y * Y.k.y;
    let gg = select(gather(L, g.opt.x * Y.k.z), mix(1.0, gather(L, g.opt.x * Y.k.z), 0.8), lit);
    var t = exp(-D.rgb) * newton(gap) * gg * (1.0 + select(0.25, 0.3, lit) * rp.z);
    let n = normalize(vec3f(-(fr * L.xy) * 0.05, 1.0)); let sp = pow(max(dot(n, normalize(vec3f(0.32, 0.5, 1.0))), 0.0), 90.0);
    if (D.w < -0.002) { t *= pearl(uv2, smoothstep(0.5 - Y.a.w, 0.5 + Y.a.w, S.r), -D.w, fr); }
    c = mix(c, c * t + glow(D) + sp * Y.m.x * g.opt.x * (1.0 - 0.9 * g.opt2.y), in1);
  }
  if (Y.m.w < 0.5) { c *= 1.0 - 0.55 * ring * (0.5 + 0.5 * sin(w * 5.0)); c += ring * 0.035 * max(0.0, dot(rn, vec2f(0.5, 0.8))); }
  else { let wb = (length(q) / Y.a.y - R) / 0.009; c *= 1.0 - 0.6 * exp(-wb * wb); c += 0.03 * exp(-(wb + 0.8) * (wb + 0.8) * 3.0); }

  if (Y.m.z > 0.5) {   // the camera: gain, and a camera pointed back at its own projection
    c *= g.opt2.x;
    if (g.opt.w > 0.001) {
      let f = (rot(0.012) * ((vUv - 0.5) * g.view.xy)) / g.view.xy * 0.985 + 0.5;
      c = mix(c, max(c, textureSampleLevel(prev, samp, vec2f(f.x, 1.0 - f.y), 0.0).rgb * 0.985), g.opt.w);
    }
  }
  textureStore(outTex, id.xy, vec4f(min(c, vec3f(8.0)), 1.0));
}
