// Carry oil, alcohol, film thickness and both dye sets on the flow, then apply whatever is being poured.
// A dye is its absorbance (rgb) and, in w, how much of it glows (+) or is pearl (-): see composite.wgsl.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var vel: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var sIn: texture_2d<f32>;
@group(0) @binding(4) var wIn: texture_2d<f32>;
@group(0) @binding(5) var oIn: texture_2d<f32>;
@group(0) @binding(6) var ustar: texture_2d<f32>;
@group(0) @binding(7) var sOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(8) var wOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(9) var oOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(10) var coneT: texture_2d<f32>;

// Catmull-Rom from nine bilinear taps, clamped to the local range: keeps ink threads sharp without ringing.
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
fn seg(p: vec2f, a: vec2f, b: vec2f) -> f32 { let d = b - a; return length(p - a - d * clamp(dot(p - a, d) / (dot(d, d) + 1e-9), 0.0, 1.0)); }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = U.g[0].y; let n = u32(N); if (id.x >= n || id.y >= n) { return; }
  let uv = (vec2f(id.xy) + 0.5) / N; let q = uv - 0.5; let dt = U.g[0].z;
  // Beyond the rim is more liquid, out of sight under the lower glass. It is carried like the rest, so whatever a squeeze
  // pushes out there comes back when the glass lifts.
  let v = textureSampleLevel(vel, samp, uv, 0.0).xy; let b = uv - dt * bspline(vel, samp, uv - 0.5 * dt * v).xy;
  var S: vec4f; var W: vec4f; var O: vec4f;
  if (U.g[7].x > 0.5) {
    S = catrom(sIn, b); W = catrom(wIn, b) - checker(wIn, b); O = catrom(oIn, b) - checker(oIn, b);
  } else { S = textureSampleLevel(sIn, samp, b, 0.0); W = textureSampleLevel(wIn, samp, b, 0.0); O = textureSampleLevel(oIn, samp, b, 0.0); }

  // Each dye lives in one liquid. Carry its colour a little past the edge, so a moving edge uncovers its own dye.
  var offs = array<vec2f, 4>(vec2f(-1.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, -1.0), vec2f(0.0, 1.0));
  var oo = vec4f(0.0); var ww = vec4f(0.0); var on = 0.0; var wn = 0.0; var lap = vec4f(0.0); let pc = clamp(S.r, 0.0, 1.0);
  for (var k = 0; k < 4; k++) {
    let p2 = b + offs[k] * 2.0 / N; let a = textureSampleLevel(sIn, samp, p2, 0.0).r; let wk = textureSampleLevel(wIn, samp, p2, 0.0);
    oo += textureSampleLevel(oIn, samp, p2, 0.0) * a * a; on += a * a;
    ww += wk * (1.0 - a) * (1.0 - a); wn += (1.0 - a) * (1.0 - a);
    lap += (wk - W) * clamp((1.0 - a) * (1.0 - pc), 0.0, 1.0);
  }
  // Dye diffuses, slowly, through the water and never into the oil: about three texels in ten seconds at the top detail.
  W += lap * min(0.2, 2e-6 * dt * N * N / 4.0);
  if (on > 0.02) { O = mix(O, oo / on, 0.7 * (1.0 - pc)); }
  if (wn > 0.02) { W = mix(W, ww / wn, 0.7 * pc); }
  W = clamp(W, vec4f(0.0, 0.0, 0.0, -64.0), vec4f(64.0)); O = clamp(O, vec4f(0.0, 0.0, 0.0, -14.0), vec4f(14.0));   // concentrated dye is near black

  // Film thickness answers only to alcohol and poured volume: the glass gap is handled analytically.
  let s = textureSampleLevel(ustar, samp, uv, 0.0).w - squeeze(q, U.g[3], U.g[4], U.g[5].x, U.spk[0], textureSampleLevel(coneT, samp, uv, 0.0).r);
  S.b = clamp(S.b * exp(-s * dt * 0.8), 0.12, 2.6); S.b += (1.0 - S.b) * (1.0 - exp(-dt * 0.55));
  // Alcohol on the surface spreads and is gone within a second or so. Most of it dissolves into the water underneath
  // (very little into oil) and stays there, slack and local, for tens of seconds: S.a. Lamp heat drives it off sooner.
  let gone = S.g * (1.0 - exp(-dt * U.g[5].z)); S.g -= gone;
  S.a = min(1.5, S.a * exp(-dt * U.bn.y) + 2.6 * gone * (1.0 - 0.7 * pc));
  W = mix(vec4f(U.g[6].rgb, 0.0), W, exp(-dt * U.g[5].w));

  for (var k = 0; k < i32(U.g[7].y); k++) {
    let P = U.pours[k]; let r = P.b.x; let ty = i32(P.b.y + 0.5); let amt = P.b.z; let sd = P.b.w; let col = P.c;
    let d = seg(uv, P.a.xy, P.a.zw); if (d > r * 2.2) { continue; }
    let nz = noise3(vec3f(uv / r * 1.3, sd)) + 0.5 * noise3(vec3f(uv / r * 3.1, sd + 4.0)); let edge = d / r + nz * 0.38;
    if (ty == 0) { let m = amt * (1.0 - smoothstep(0.25, 1.15, edge)); W = mix(W, col, m); O = mix(O, col, m * 0.6); }
    else if (ty == 1) { let m = 1.0 - smoothstep(0.86, 1.0, edge); S.r = mix(S.r, 1.0, m); O = mix(O, col, m * amt); }
    else if (ty == 2) { let m = amt * (1.0 - smoothstep(0.2, 1.1, edge)); S.g = max(S.g, m * (0.75 + nz)); }
    else if (ty == 3) { let m = 1.0 - smoothstep(0.86, 1.0, edge); S.r = mix(S.r, 0.0, m); W = mix(W, col, m * amt); S.a *= 1.0 - 0.6 * m; }   // water pushes oil aside cleanly: half-mixed oil decomposes into grit
    else if (ty == 5) {   // mist: clear water drops, denser toward the middle. On oil each sinks in as a bead; on water it lands as
      // a spot of clear water that the dye then closes over
      let sc = 1.0 / max(r / 3.0, 48.0 / N); let D = droplet(uv * sc, sd, 0.45); let c2 = D.xy / sc;
      if (D.w > 0.0 && length(c2 - P.a.zw) < r * (0.35 + 0.65 * hash1(c2 * 311.0 + sd))) {
        if (textureSampleLevel(sIn, samp, c2, 0.0).r > 0.6) { S.r = min(S.r, 1.0 - D.w); W = mix(W, vec4f(0.0), D.w); }
        else { W = mix(W, vec4f(0.0), 0.8 * D.w); S.a *= 1.0 - 0.3 * D.w; }
      }
    }
    else {   // the larger spatter drops: each decides once, oil in open water or a bubble deep inside oil
      // Drop cells at least 56 texels wide, so the smallest grid drop is ~9 texels: what the edge sharpener leaves alone.
      let sc = 1.0 / max(r / 2.2, 56.0 / U.g[0].y); let D = droplet(uv * sc, sd, 0.45); let c2 = D.xy / sc; let w = D.z / sc * 1.7;
      if (D.w > 0.0 && seg(c2, P.a.xy, P.a.zw) < r) {
        let a0 = textureSampleLevel(sIn, samp, c2, 0.0).r; var lo = a0; var hi = a0;
        for (var j = 0; j < 8; j++) { let t = f32(j) * 0.7854; let a = textureSampleLevel(sIn, samp, c2 + w * vec2f(cos(t), sin(t)), 0.0).r; lo = min(lo, a); hi = max(hi, a); }
        if (hi < 0.2) { S.r = max(S.r, D.w); O = mix(O, col, smoothstep(0.0, 0.2, D.w)); } else if (lo > 0.8) { S.r = min(S.r, 1.0 - D.w); }
      }
    }
  }
  // Drops of dye: each bloom adds what its front passed over since the last frame (see LL.DROP in show.js).
  for (var k = 0; k < i32(U.bn.x); k++) {
    let B = U.blooms[k]; let c = B.a.xy; let z = uv - c; let r = length(z); let Rm = B.b.x; let ink = vec4f(B.c.rgb, B.d.y);
    if (r > max(B.a.w, Rm) * 1.6 + 4.0 / N) { continue; }
    if (B.d.x > 0.0) {   // landing on oil, the drop sinks into it: a round pool of dyed water, dark all through
      // Never smaller than the edge sharpener keeps (it melts anything curved tighter than ~5 texels), or a small drop
      // and all its dye would melt away. Near an edge the pool simply joins the water beside it.
      let bead = max(B.d.x, 8.0 / N);
      if (textureSampleLevel(sIn, samp, c, 0.0).r > 0.5) { let m = 1.0 - smoothstep(0.86, 1.0, r / bead); S.r = mix(S.r, 0.0, m); W = mix(W, ink * B.b.y, m); }
    }
    let rho0 = r / Rm; let re = r / lobes(B, z / max(r, 1e-6), rho0); let w = max(2.0 / N, 0.1 * Rm);
    let s1 = 1.0 - smoothstep(B.a.w - w, B.a.w, re); let s0 = select(0.0, 1.0 - smoothstep(B.a.z - w, B.a.z, re), B.a.z > 0.0);
    let ds = s1 - s0; if (ds <= 0.0) { continue; }
    // Dye spreads through water only: not across oil lying between the drop and here.
    var block = S.r;
    for (var j = 1; j < 5; j++) { block = max(block, textureSampleLevel(sIn, samp, mix(c, uv, f32(j) * 0.2), 0.0).r); }
    W += ink * bloomDye(B, re / Rm, uv) * ds * (1.0 - smoothstep(0.45, 0.7, block));
  }
  W = clamp(W, vec4f(0.0, 0.0, 0.0, -64.0), vec4f(64.0));
  textureStore(sOut, id.xy, S); textureStore(wOut, id.xy, W); textureStore(oOut, id.xy, O);
}
