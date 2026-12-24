// Carry oil, gas, alcohol and both dye sets on the flow, then apply whatever is being dropped, and let new steam bubbles form.
// A dye is its absorbance (rgb) and, in w, how much of it glows: see composite.wgsl.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var vel: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var sIn: texture_2d<f32>;
@group(0) @binding(4) var wIn: texture_2d<f32>;
@group(0) @binding(5) var oIn: texture_2d<f32>;
@group(0) @binding(6) var hTex: texture_2d<f32>;
@group(0) @binding(7) var sOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(8) var wOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(9) var oOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(10) var cB: texture_2d<f32>;   // the cellophane under this layer (blank for glass)
@group(0) @binding(11) var cA: texture_2d<f32>;   // and over it
fn sg(p: vec2f) -> f32 { return sheetGap(textureSampleLevel(cB, samp, p, 0.0), textureSampleLevel(cA, samp, p, 0.0), U.g[8], U.g[9]); }

// Catmull-Rom from nine bilinear taps, clamped to the local range: keeps edges sharp without ringing.
fn catrom(t: texture_2d<f32>, uv: vec2f) -> vec4f {
  let sz = vec2f(textureDimensions(t)); let p = uv * sz; let c = floor(p - 0.5) + 0.5; let f = p - c;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f)); let w1 = 1.0 + f * f * (-2.5 + 1.5 * f); let w2 = f * (0.5 + f * (2.0 - 1.5 * f)); let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2; let a = (c - 1.0) / sz; let b = (c + w2 / w12) / sz; let d = (c + 2.0) / sz;
  let r = (textureSampleLevel(t, samp, a, 0.0) * w0.x + textureSampleLevel(t, samp, vec2f(b.x, a.y), 0.0) * w12.x + textureSampleLevel(t, samp, vec2f(d.x, a.y), 0.0) * w3.x) * w0.y
        + (textureSampleLevel(t, samp, vec2f(a.x, b.y), 0.0) * w0.x + textureSampleLevel(t, samp, b, 0.0) * w12.x + textureSampleLevel(t, samp, vec2f(d.x, b.y), 0.0) * w3.x) * w12.y
        + (textureSampleLevel(t, samp, vec2f(a.x, d.y), 0.0) * w0.x + textureSampleLevel(t, samp, vec2f(b.x, d.y), 0.0) * w12.x + textureSampleLevel(t, samp, d, 0.0) * w3.x) * w3.y;
  let q = c / sz; let e = 1.0 / sz;
  let A = textureSampleLevel(t, samp, q, 0.0); let B = textureSampleLevel(t, samp, q + vec2f(e.x, 0.0), 0.0);
  let C = textureSampleLevel(t, samp, q + vec2f(0.0, e.y), 0.0); let D = textureSampleLevel(t, samp, q + e, 0.0);
  return clamp(r, min(min(A, B), min(C, D)), max(max(A, B), max(C, D)));
}
fn ld(t: texture_2d<f32>, i: vec2i, m: vec2i) -> vec4f { return textureLoad(t, clamp(i, vec2i(0), m), 0); }
// The one-texel checkerboard, which interpolation never damps in still liquid. Symmetric stencil: response in [0,1].
fn checker(t: texture_2d<f32>, uv: vec2f) -> vec4f {
  let sz = vec2f(textureDimensions(t)); let p = uv * sz - 0.5; let n = floor(p + 0.5); let d = p - n; let i = vec2i(n); let m = vec2i(sz) - 1;
  let k = 4.0 * ld(t, i, m) - 2.0 * (ld(t, i + vec2i(1, 0), m) + ld(t, i - vec2i(1, 0), m) + ld(t, i + vec2i(0, 1), m) + ld(t, i - vec2i(0, 1), m))
        + ld(t, i + vec2i(1, 1), m) + ld(t, i + vec2i(-1, 1), m) + ld(t, i + vec2i(1, -1), m) + ld(t, i + vec2i(-1, -1), m);
  return 0.5 * cos(PI * d.x) * cos(PI * d.y) * k / 16.0;
}
// Dye is kept in half floats, and storing one truncates: anything a step moves by less than the last bit is lost, and
// always downward, so still dye fades a percent or two a second. Rounded here instead, up or down at random in
// proportion, and exactly to a half float's precision, so no bias is left for the store to add. PH16: the phases are
// half floats too (a GPU without filterable 32-bit textures).
override PH16: bool = false;
fn fit(v: vec4f, i: vec2u, k: f32) -> vec4f {
  var o = v;
  for (var c = 0; c < 4; c++) {
    let r = hash1(vec2f(i) * 1.37 + vec2f(f32(c) * 17.1 + k, fract(U.g[0].w * 0.731) * 311.0));
    o[c] = bitcast<f32>((bitcast<u32>(v[c]) + u32(r * 8191.0)) & 0xffffe000u);
  }
  return o;
}
fn seg(p: vec2f, a: vec2f, b: vec2f) -> f32 { let d = b - a; return length(p - a - d * clamp(dot(p - a, d) / (dot(d, d) + 1e-9), 0.0, 1.0)); }
fn waterOf(s: vec4f) -> f32 { return clamp(1.0 - s.r - s.g, 0.0, 1.0); }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = U.g[0].y; let n = u32(N); if (id.x >= n || id.y >= n) { return; }
  let uv = (vec2f(id.xy) + 0.5) / N; let dt = U.g[0].z; let t = U.g[0].w;
  let v = textureSampleLevel(vel, samp, uv, 0.0).xy; let b = uv - dt * bspline(vel, samp, uv - 0.5 * dt * v).xy;
  var S: vec4f; var W: vec4f; var O: vec4f;
  if (U.g[7].x > 0.5) {
    S = catrom(sIn, b); W = catrom(wIn, b) - checker(wIn, b); O = catrom(oIn, b) - checker(oIn, b);
  } else { S = textureSampleLevel(sIn, samp, b, 0.0); W = textureSampleLevel(wIn, samp, b, 0.0); O = textureSampleLevel(oIn, samp, b, 0.0); }

  // While a glass is spreading the liquid, the dye is left behind (chromatography: it clings to the glass, and the
  // liquid runs on ahead), each colour by its own amount: red's absorber keeps up best, blue's worst. So a spreading
  // drop keeps a dark core and grows a pale, shifted halo (a blue drop's goes cyan), and where two fronts meet they
  // leave a pale seam. Dye moving at a share lag of the liquid's speed, and what lags is gathered into the core.
  let D = max(0.0, -U.g[3].w / max(U.g[3].z, 0.15)); let spread = smoothstep(0.02, 0.6, D);
  let lag = vec3f(1.0) - spread * vec3f(0.06, 0.16, 0.28);
  if (spread > 0.0) {
    let Wc = textureSampleLevel(wIn, samp, uv, 0.0); let Oc = textureSampleLevel(oIn, samp, uv, 0.0);
    W = vec4f(mix(Wc.rgb, W.rgb, lag) * (vec3f(1.0) + dt * D * (vec3f(1.0) - lag)), W.w);
    O = vec4f(mix(Oc.rgb, O.rgb, lag) * (vec3f(1.0) + dt * D * (vec3f(1.0) - lag)), O.w);
  }

  // Each dye lives in one liquid. Carry its colour a little past the edge, so a moving edge uncovers its own dye.
  var offs = array<vec2f, 4>(vec2f(-1.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, -1.0), vec2f(0.0, 1.0));
  var oo = vec4f(0.0); var ww = vec4f(0.0); var on = 0.0; var wn = 0.0; var lap = vec4f(0.0); var aa = 0.0; var alap = 0.0; var gm = 0.0;
  let pc = clamp(S.r, 0.0, 1.0); let wc = waterOf(S);
  for (var k = 0; k < 4; k++) {
    let p2 = b + offs[k] * 2.0 / N; let s2 = textureSampleLevel(sIn, samp, p2, 0.0); let a = clamp(s2.r, 0.0, 1.0); let wa = waterOf(s2);
    let wk = textureSampleLevel(wIn, samp, p2, 0.0);
    oo += textureSampleLevel(oIn, samp, p2, 0.0) * a * a; on += a * a;
    ww += wk * wa * wa; wn += wa * wa;
    lap += (wk - W) * wa * wc;
    aa += s2.a * wa * wa; alap += (s2.a - S.a) * wa * wc; gm = max(gm, s2.g);
  }
  // Dye diffuses, slowly, through the water and never into the oil: two drops of one colour that meet blend at the seam.
  W += lap * min(0.2, 4e-6 * dt * N * N / 4.0);
  // (Not while spreading: glass about to be wet carries no dye ahead of the liquid, so the front comes in pale.)
  let ahead = 0.7 * (1.0 - 0.6 * spread);
  if (spread > 0.0) { W = vec4f(W.rgb * mix(1.0, exp(-dt * 3.0), spread * (1.0 - wc)), W.w); O = vec4f(O.rgb * mix(1.0, exp(-dt * 3.0), spread * (1.0 - pc)), O.w); }
  if (on > 0.02) { O = mix(O, oo / on, ahead * (1.0 - pc)); }
  if (wn > 0.02) { W = mix(W, ww / wn, ahead * (1.0 - wc)); }
  // A bubble moving through liquid leaves a wake of specks a few percent gas, which interpolation never quite clears
  // and the lens shows as rows of dots. They dissolve (steam condenses, a speck of air goes into solution) within a few
  // frames: only a speck, more gas than all around it. The faint tail of gas every edge trails into the liquid falls
  // away smoothly and is left alone: dissolving it, the edge sharpener refills it from the edge, and the liquid creeps.
  let Hh = textureSampleLevel(hTex, samp, uv, 0.0);
  if (S.g < 0.12 && S.g > gm && Hh.g < 0.02) { S.g *= exp(-dt * 12.0); }

  // Vapour made or lost where it is: carried on the flow, gas only keeps its share of a cell, but where water boils into
  // it its share grows, and where steam condenses it falls: as share*(1-share) times the rate the forces kernel swells
  // it by (the term carrying alone leaves out). A bubble already whole grows only at its edge; a speck far smaller than
  // a texel grows slowly at first, then faster, so a bubble swells into view instead of appearing. Below water's
  // boiling point only alcohol boils. What it makes is steam, not air.
  // The rate is the forces kernel's own (its swelling of gas, per unit of gas), read the same way: how far this is
  // inside liquid from a ring of eight taps, and the alcohol in it. Any other and liquid is made or lost from nothing.
  var lq = 0.0; var alr = 0.0;
  for (var j = 0; j < 8; j++) {
    let a = f32(j) * 0.7854 + 0.39; let cc = textureSampleLevel(sIn, samp, uv + 0.035 * vec2f(cos(a), sin(a)), 0.0); let l = 1.0 - clamp(cc.g, 0.0, 1.0);
    lq += l; alr += clamp(cc.a, 0.0, 1.0) * max(0.0, 1.0 - cc.r - cc.g);
  }
  let wetR = smoothstep(0.55, 0.9, lq / 8.0); alr = max(alr / max(lq, 1e-3), clamp(S.a, 0.0, 1.0));
  let stm = 1.0 - clamp(S.b, 0.0, 1.0);   // into steam only, never air (see forces.wgsl)
  let sf = sg(uv); let bw = steer(sf, U.g[12].x);   // the forces kernel's own, in cellophane's channels
  let vap = steam(Hh, alr) * stm * bw;
  let k = wetR * fire(Hh, U.g[11].y) * (U.g[2].z * vap - U.g[2].w * Hh.b * stm / bw) + U.g[5].z * Hh.a + U.g[10].x;
  let g0 = S.g; S.g = clamp(S.g + dt * k * S.g * (1.0 - S.g), 0.0, 1.0);
  if (S.g > g0) { S.b = S.b * g0 / S.g; }
  // Alcohol: carried in the water the same way, past its edges too, and it mixes in far faster than dye spreads.
  S.a += alap * min(0.2, 6e-5 * dt * N * N / 4.0);
  if (wn > 0.02) { S.a = mix(S.a, aa / wn, 0.7 * (1.0 - wc)); }
  // It boils away where the glass is past its boiling point: all of it, in a few seconds of hard boiling.
  let Tn = textureSampleLevel(hTex, samp, uv, 0.0).r;
  S.a -= dt * U.g[6].w * smoothstep(U.g[6].z, U.g[6].z + 0.08, Tn) * S.a;
  W = clamp(W, vec4f(0.0), vec4f(64.0)); O = clamp(O, vec4f(0.0), vec4f(24.0));   // concentrated dye is near black

  // Drops: each lands round (it is a bead until a glass flattens it), its edge only a little uneven.
  for (var k = 0; k < i32(U.g[7].y); k++) {
    let P = U.pours[k]; let r = P.b.x; let ty = i32(P.b.y + 0.5); let amt = P.b.z; let sd = P.b.w; let col = P.c;
    let d = seg(uv, P.a.xy, P.a.zw); if (d > r * 1.4) { continue; }
    let nz = noise3(vec3f(uv / r * 1.3, sd)) + 0.5 * noise3(vec3f(uv / r * 3.1, sd + 4.0));
    let m = 1.0 - smoothstep(0.86, 1.0, d / r + nz * 0.05);
    if (ty == 1) { S.r = mix(S.r, 1.0, m); S.g = mix(S.g, 0.0, m); O = mix(O, col, m * amt); }        // oil, tinted or clear
    else if (ty == 3 || ty == 5) {   // water and its dye, or alcohol (and its own, if any)
      // Into water already there, alcohol mixes rather than pushing it aside: it brings its colour only where it lands on
      // glass or in what it displaces.
      let into = waterOf(S) * select(0.0, 0.6, ty == 5);
      S.r = mix(S.r, 0.0, m); S.g = mix(S.g, 0.0, m); S.a = mix(S.a, select(0.0, 1.0, ty == 5), m); W = mix(W, col, m * amt * (1.0 - into));
    }
    else if (ty == 6) {   // raw dye, from the bottle: water-borne, so it adds to any water it lands in and pushes oil aside
      let w0 = waterOf(S);
      S.r = mix(S.r, 0.0, m); S.g = mix(S.g, 0.0, m); W = mix(W, col, m * (1.0 - w0)) + col * (m * w0 * amt * 0.6);
    }
    else if (ty == 4) { S.r = mix(S.r, 0.0, m); S.g = mix(S.g, 1.0, m); S.b = mix(S.b, 1.0, m); }    // a pocket of air
    else if (ty == 7) {   // air caught in cellophane's channels: only where the channel is deep, so a length of it, a sausage
      let mm = m * smoothstep(1.0, 1.16, sf);
      S.r = mix(S.r, 0.0, mm); S.g = mix(S.g, 1.0, mm); S.b = mix(S.b, 1.0, mm);
    }
  }

  // Boiling: steam starts at specks on the glass in hot water (never in oil, which boils far hotter). Every fifth of a
  // second each patch of glass has a chance, the better the harder the water there is boiling. It starts as a speck of
  // vapour a fraction of a texel's worth, and grows from there (above). Glass far past boiling (under a hot tip, or
  // dark dye deep in the lamp) starts steam at many more specks (1 + U.g[11].z times as many, at 135 degrees).
  let NE = 0.2; let ep = floor(t / NE);
  if (U.g[2].z > 0.0 && floor((t - dt) / NE) < ep) {
    let cs = 0.03; let cell = floor(uv / cs);
    for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
      let gc = cell + vec2f(f32(x), f32(y)); let h = hash2(gc * 1.37 + vec2f(ep * 0.618, ep * 1.71)); let c2 = (gc + 0.15 + 0.7 * h) * cs;
      let hb = textureSampleLevel(hTex, samp, c2, 0.0).g;
      if (hb > 0.0 && hash1(gc * 2.11 + vec2f(ep * 0.37, 5.0)) < hb * U.g[5].w * (1.0 + U.g[11].z * smoothstep(1.0, 1.45, textureSampleLevel(hTex, samp, c2, 0.0).r)) * steer(sg(c2), U.g[12].x)) {
        // Below water's boiling point, only where there is alcohol to boil.
        let s2 = textureSampleLevel(sIn, samp, c2, 0.0); let T2 = textureSampleLevel(hTex, samp, c2, 0.0).r;
        if (waterOf(s2) > 0.7 && (T2 >= 1.0 || s2.a > 0.15)) {
          let z = (uv - c2) * N; let mm = 0.04 * exp(-dot(z, z) / 2.0);
          S.g = min(S.g + mm, 1.0 - S.r); S.b = S.b * (1.0 - mm / max(S.g, 1e-3));
        }
      }
    } }
  }
  S = vec4f(clamp(S.r, 0.0, 1.0), clamp(S.g, 0.0, 1.0), clamp(S.b, 0.0, 1.0), clamp(S.a, 0.0, 1.0));
  W = clamp(W, vec4f(0.0), vec4f(64.0));
  if (PH16) { S = fit(S, id.xy, 0.0); }
  textureStore(sOut, id.xy, S); textureStore(wOut, id.xy, fit(W, id.xy, 3.0)); textureStore(oOut, id.xy, fit(O, id.xy, 7.0));
}
