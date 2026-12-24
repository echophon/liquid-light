// The light path through the slide, one layer at a time: the lamp through the first layer of liquid, then each sheet of
// cellophane and the layer on it, over the picture of what is beneath. Each pass bends its lookup into that picture, so
// every edge refracts everything under it. The last pass is the projector's gate: only the mount's window lets light by.
// One thread per screen pixel.
struct Layer { a: vec4f, k: vec4f, t: vec4f, w: vec4f }
// a: gap (how thick the liquid is), cellophane under it, cellophane's bend, dye strength
// k: refraction, light gather, unused, lit by the lamp     t: cellophane tint (rgb), the gate (last layer)
// w: the cellophane under this layer, its ridges' depth and phase, then the same for the sheet over it
struct G { view: vec4f, opt: vec4f, opt2: vec4f, lamp0: vec4f, win: vec4f, fin: vec4f, rot: vec4f, L: array<Layer, 3> }
// view: visible size xy, pan xy   opt: refraction, dye, time, focus   opt2: gain, shimmer, unused, exposure
// lamp0: lamp colour, its hot spot   win: window half size xy, mount edge softness, round   fin: grain, bloom, width, height
// rot: the slide's turn in the gate (cos, sin), and where the lamp's hot spot sits in the gate (xy)
@group(0) @binding(0) var<uniform> g: G;
@group(0) @binding(1) var<uniform> P: vec4f;            // which layer
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var tS: texture_2d<f32>;
@group(0) @binding(4) var tW: texture_2d<f32>;
@group(0) @binding(5) var tO: texture_2d<f32>;
@group(0) @binding(6) var tL: texture_2d<f32>;
@group(0) @binding(7) var tC: texture_2d<f32>;
@group(0) @binding(8) var below: texture_2d<f32>;
@group(0) @binding(9) var outTex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(10) var tH: texture_2d<f32>;
@group(0) @binding(11) var tA: texture_2d<f32>;   // the cellophane over this layer (blank for glass)
fn sheetAt(p: vec2f, w: vec4f) -> f32 { return sheetGap(textureSampleLevel(tC, samp, p, 0.0), textureSampleLevel(tA, samp, p, 0.0), vec4f(w.xy, 0.0, 0.0), vec4f(w.zw, 0.0, 0.0)); }

fn unpackL(v: vec4f) -> vec4f { return vec4f(v.xy * 100.0, v.z * 10000.0, v.w); }
// A fluorescent dye gives off a little light of its own hue, even under a plain lamp.
fn glow(D: vec4f) -> vec3f { return exp(-2.2 * D.rgb / max(max(D.r, max(D.g, D.b)), 1e-4)) * (1.0 - exp(-0.9 * D.w)) * 0.1; }
// Light still reaching the lens after a surface of slope L.xy bends it, and where curvature focuses it.
fn gather(L: vec4f, k: f32) -> f32 { let s = dot(L.xy, L.xy) * k * k; return 1.0 / (1.0 + s * 2.2) * clamp(1.0 - L.z * k * 0.0042, 0.3, 2.4); }
// The projector's lamp through its condenser: even across the gate, a little brighter in the middle.
// The slide turns in the gate: from the gate to the slide and back.
fn toSlide(s: vec2f) -> vec2f { return vec2f(g.rot.x * s.x + g.rot.y * s.y, g.rot.x * s.y - g.rot.y * s.x); }
fn toGate(q: vec2f) -> vec2f { return vec2f(g.rot.x * q.x - g.rot.y * q.y, g.rot.y * q.x + g.rot.x * q.y); }
fn lamp(q: vec2f) -> vec3f { let s = toGate(q) - g.rot.zw; return g.lamp0.rgb * (1.0 + g.lamp0.w * (exp(-dot(s, s) / 0.05) - 0.45)); }
fn under(q: vec2f) -> vec3f { let v = (toGate(q) - g.view.zw) / g.view.xy + 0.5; return textureSampleLevel(below, samp, vec2f(v.x, 1.0 - v.y), 0.0).rgb; }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = textureDimensions(outTex); if (id.x >= sz.x || id.y >= sz.y) { return; }
  let Y = g.L[u32(P.x)];
  let vUv = vec2f((f32(id.x) + 0.5) / f32(sz.x), 1.0 - (f32(id.y) + 0.5) / f32(sz.y));
  let q = toSlide((vUv - 0.5) * g.view.xy + g.view.zw); let uv = q + 0.5;
  let glass = all(uv > vec2f(0.0)) && all(uv < vec2f(1.0));
  var L = vec4f(0.0); var cl = vec4f(0.0); var bend = vec2f(0.0); var sf = 1.0; var sfg = vec2f(0.0);
  if (glass) {
    L = unpackL(textureSampleLevel(tL, samp, uv, 0.0));
    bend = L.xy * g.opt.x * Y.k.x;
    if (Y.a.y > 0.5) { cl = textureSampleLevel(tC, samp, uv, 0.0); }
    // Cellophane's ridges: the layer is deep in the channels and shallow over the ridges, and the sheet's slopes bend
    // the light like a ribbed lens.
    if (Y.w.x + Y.w.z > 0.0) {
      let se = 1.5 / 512.0;
      sfg = vec2f(sheetAt(uv + vec2f(se, 0.0), Y.w) - sheetAt(uv - vec2f(se, 0.0), Y.w), sheetAt(uv + vec2f(0.0, se), Y.w) - sheetAt(uv - vec2f(0.0, se), Y.w)) / (2.0 * se);
      sf = sheetAt(uv, Y.w); bend += sfg * Y.a.z * 0.00012;
    }
    // Boiling water shimmers: the steam and the hot water around it are never still, and they bend the light.
    let hb = textureSampleLevel(tH, samp, uv, 0.0).g;
    if (hb > 0.001) { let t = g.opt.z; bend += g.opt2.y * hb * 0.0012 * vec2f(noise3(vec3f(uv * 60.0, t * 2.3)), noise3(vec3f(uv * 60.0 + 17.0, t * 2.3))); }
  }
  var c: vec3f;
  if (Y.k.w > 0.5) { c = lamp(q + bend); } else { c = under(q + bend); }
  if (glass) {
    // A wisp of a few percent of liquid, left on the glass where boiling spat it, would show its full dye: it reads as
    // specks. A real film that thin is a smear too faint to see, so the dye fades in over the first third.
    let S = bspline(tS, samp, uv); var water = clamp(1.0 - S.r - S.g, 0.0, 1.0); var oil = clamp(S.r, 0.0, 1.0);
    water *= smoothstep(0.04, 0.35, water); oil *= smoothstep(0.04, 0.35, oil);
    let uv2 = uv + L.xy * g.opt.x * Y.k.x * 0.2;
    let D = (textureSampleLevel(tW, samp, uv2, 0.0) * water + textureSampleLevel(tO, samp, uv2, 0.0) * oil) * Y.a.x * sf * Y.a.w * g.opt.y;
    c = c * exp(-D.rgb) * gather(L, g.opt.x * Y.k.y) + glow(D) * c;
    c /= 1.0 + dot(sfg, sfg) * Y.a.z * 1.2e-5;   // steep sides of a ridge throw the light wide of the lens
    if (Y.a.y > 0.5) {   // the sheet itself: its tint, and its creases catching the light
      c *= Y.t.rgb * (1.0 - 0.35 * cl.z) + 0.25 * cl.z * cl.z;
    }
  }
  if (Y.t.w > 0.5) {   // the gate: the mount's window, its edge a little soft (it sits off the plane the lens focuses on)
    // The mount's window, or the lens's round field, whose edge is soft: nothing frames it but the lens.
    let e = select(min(g.win.x - abs(q.x), g.win.y - abs(q.y)), g.win.x - length(q), g.win.w > 0.5);
    c *= smoothstep(-g.win.z, g.win.z, e) * g.opt2.x;
  }
  textureStore(outTex, id.xy, vec4f(min(c, vec3f(8.0)), 1.0));
}
