// Shared by every kernel. A slide is the unit square in uv: a 50 mm square of glass, open to the air at its edges.
// Three things share the gap between its glasses: water (and the dyes in it), oil (and its own), and gas, which is air
// to begin with and steam once the water boils. The phase texture holds oil (r), gas (g), how much of the gas is air
// (b), and how much of the water is alcohol (a: the two mix, so it is a share of the water, not a phase of its own);
// water is what is left.
const PI: f32 = 3.14159265;

struct Pour { a: vec4f, b: vec4f, c: vec4f }   // a: from xy, to xy   b: radius, type, amount, seed   c: dye (w: glow)
struct Stir { a: vec4f, b: vec4f }             // a: xy, velocity xy  b: radius, strength
// g[0] nv, nd, dt, time                          g[1] drag, viscosity, oil tension, gas tension
// g[2] gravity, thermal Marangoni, boiling, condensing
// g[3] which way is up (xy), glass gap, gap rate g[4] the meniscus's pull toward heat, oil viscosity, how fast heat thins water, oil
// g[5] how stiff cold liquid is, alcohol's Marangoni pull, how much warming air swells, how readily steam forms
// g[6] dye strength, how much tension alcohol takes away, its boiling point, how fast it boils away
// g[7] fine, pours, stirs, presses
// g[8] the cellophane under this layer, g[9] the one over it: how deep its ridges fresh, how far they have crept (a
//      phase), -, and how fast they creep (0 for glass)
// g[10] volume: how hard to turn liquid to gas at its edges (negative: back), how hard bubbles are drawn into channels,
//      how fast cellophane cooks at full heat (cook.wgsl), how much the meniscus pulls the air round a drop (arms)
// g[11] how much lighter hot water is, how much faster steam comes on glass far past boiling (fierce), how many more
//      specks it starts at there (sparks), and whether the layer is sealed (1: nothing passes its edges)
// g[12] how hard cellophane's channels decide where steam boils and condenses (steer: see steer), how freely gas slips
//      through the gap against water (fingering, 0..1: see forces.wgsl)
struct Dish { g: array<vec4f, 13>, pours: array<Pour, 16>, stirs: array<Stir, 8>, press: array<vec4f, 16> }

// The glass's temperature, on a grid of its own: r temperature (0 the room, 1 water's boiling point), g how hard the
// water boils, b how readily steam condenses, a how fast it is warming.
// a: step, lamp power, cooling, conduction   b: layers, what the glass itself absorbs, window half size
// c: latent heat, touches, hot spot, alcohol's boiling point   d: the window is round, how far past boiling the glass runs at a full boil   touch: xy, radius, rate (heat up, or down if negative)
struct Heat { a: vec4f, b: vec4f, c: vec4f, d: vec4f, touch: array<vec4f, 8> }
const HN: f32 = 128.0;

fn hash1(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn hash2(p: vec2f) -> vec2f { var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
fn hash3(p0: vec3f) -> vec3f { var p = fract(p0 * vec3f(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0; }
fn gr3(i: vec3f, f: vec3f, o: vec3f) -> f32 { return dot(hash3(i + o), f - o); }
fn noise3(p: vec3f) -> f32 {
  let i = floor(p); let f = p - i; let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(mix(gr3(i, f, vec3f(0, 0, 0)), gr3(i, f, vec3f(1, 0, 0)), u.x), mix(gr3(i, f, vec3f(0, 1, 0)), gr3(i, f, vec3f(1, 1, 0)), u.x), u.y),
             mix(mix(gr3(i, f, vec3f(0, 0, 1)), gr3(i, f, vec3f(1, 0, 1)), u.x), mix(gr3(i, f, vec3f(0, 1, 1)), gr3(i, f, vec3f(1, 1, 1)), u.x), u.y), u.z);
}
// A sheet of cellophane in the heat works into long ridges side by side, bent into wavy lines like a fingerprint. Its
// texture holds the ridges' phase (xy: its sine and cosine, so it filters smoothly); ph: how far they have crept.
// Height -1..1, and its change per unit of ph.
fn ridge(t: vec4f, ph: f32) -> f32 { return t.x * cos(ph) + t.y * sin(ph); }
fn ridgeRate(t: vec4f, ph: f32) -> f32 { return t.y * cos(ph) - t.x * sin(ph); }
// How thick a layer is here against its even gap: the sheet over it lifts (more room), the sheet under it lifts (less).
// W: [depth, phase, ...] of the sheet under (b, its texel tb) and over (a, ta). Where a sheet is cooked (t.w) its ridges
// are up to 1 + DEEP times as deep as fresh.
const DEEP = 0.75;
fn depth(t: vec4f, w: vec4f) -> f32 { return w.x * (1.0 + DEEP * t.w); }
fn sheetGap(tb: vec4f, ta: vec4f, b: vec4f, a: vec4f) -> f32 { return clamp(1.0 + depth(ta, a) * ridge(ta, a.y) - depth(tb, b) * ridge(tb, b.y), 0.3, 2.0); }
// Where steam is made and unmade, in cellophane's channels: a bubble's pressure is the gap's 2*sigma/h above the
// liquid's, so steam squeezed into a shallow is at the higher pressure and condenses first, and in a channel's deep it
// is at the lower and boils first. As factors on boiling (and, 1 over it, on condensing): 1 on even glass, steer (from
// U.g[12].x) how hard. So steam gathers in the channels and grows along them, into long bubbles.
fn steer(sf: f32, c: f32) -> f32 { return exp(clamp(c * (sf - 1.0) / 0.4, -3.0, 3.0)); }
fn fbm(p0: vec3f) -> f32 { var p = p0; var a = 0.5; var s = 0.0; for (var i = 0; i < 4; i++) { s += a * noise3(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }

// Smooth B-spline lookup from four bilinear taps: hides the grid when magnified.
fn bspline(t: texture_2d<f32>, s: sampler, uv: vec2f) -> vec4f {
  let sz = vec2f(textureDimensions(t)); var x = uv * sz - 0.5; let f = fract(x); x -= f;
  let f2 = f * f; let f3 = f2 * f;
  let w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0; let w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0; let w3 = f3 / 6.0; let w2 = 1.0 - w0 - w1 - w3;
  let s0 = w0 + w1; let s1 = w2 + w3;
  let a = (x - 0.5 + w1 / s0) / sz; let b = (x + 1.5 + w3 / s1) / sz;
  return (textureSampleLevel(t, s, a, 0.0) * s0.x + textureSampleLevel(t, s, vec2f(b.x, a.y), 0.0) * s1.x) * s0.y
       + (textureSampleLevel(t, s, vec2f(a.x, b.y), 0.0) * s0.x + textureSampleLevel(t, s, b, 0.0) * s1.x) * s1.y;
}

// How fast water boils into the bubbles in it: as hard as the glass is boiling there (h.g), once the water is at its
// boiling point, or wherever there is alcohol to boil.
fn steam(h: vec4f, alr: f32) -> f32 { return h.g * max(smoothstep(1.0, 1.03, h.r), min(1.0, 3.0 * alr)); }
// And how much quicker it all goes on glass past boiling: steam both comes on and condenses 1 + fierce times as fast
// on glass at 135 degrees and up (where the lamp takes dark dye; a hot tip goes further). Both, so a bubble grows or shrinks where it would anyway, only faster:
// faster boiling alone would only turn more of the slide to steam.
fn fire(h: vec4f, fierce: f32) -> f32 { return 1.0 + fierce * smoothstep(1.0, 1.45, h.r); }
