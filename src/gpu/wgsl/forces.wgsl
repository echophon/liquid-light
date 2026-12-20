// Self-advection and every body force. Writes u* (xy), the drag factor A = 1/(1+dt*drag) (z) and the
// divergence the liquid should have (w), plus the pressure-solve coefficient c = dt*A for multigrid.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var vel: texture_2d<f32>;
@group(0) @binding(2) var cTex: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
@group(0) @binding(4) var ustar: texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var<storage, read_write> coef: array<f32>;
@group(0) @binding(6) var coneT: texture_2d<f32>;
@group(0) @binding(7) var wTex: texture_2d<f32>;

fn Cl(i: vec2i) -> vec4f { let n = i32(U.g[0].x); return textureLoad(cTex, clamp(i, vec2i(0), vec2i(n - 1)), 0); }
fn Vl(i: vec2i) -> vec2f { let n = i32(U.g[0].x); return textureLoad(vel, clamp(i, vec2i(0), vec2i(n - 1)), 0).xy; }
const DRIFT: f32 = 120.0;   // how hard the gap's slope pushes oil, against the pull of surface tension
fn psi(p: vec2f, t: f32) -> f32 { return noise3(vec3f(p * 5.0, t * 0.11)) + 0.45 * noise3(vec3f(p * 12.0 + 9.0, t * 0.17)); }
// Oil-water tension left where alcohol is, as a fraction: dissolved alcohol counts a little more, being in the water itself.
fn slack(c: vec4f) -> f32 { return 1.0 - 0.9 * min(1.0, c.g + 1.2 * c.a); }
fn curl(i: vec2i) -> f32 { return Vl(i + vec2i(1, 0)).y - Vl(i - vec2i(1, 0)).y - Vl(i + vec2i(0, 1)).x + Vl(i - vec2i(0, 1)).x; }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = U.g[0].x; let n = u32(N); if (id.x >= n || id.y >= n) { return; }
  let i = vec2i(id.xy); let k = id.y * n + id.x; let uv = (vec2f(id.xy) + 0.5) / N; let q = uv - 0.5;
  let dt = U.g[0].z;
  // Beyond the rim: the reservoir. Five times as mobile as liquid under the glass, so squeezed liquid escapes there.
  if (isSolid(uv)) { textureStore(ustar, i, vec4f(0.0, 0.0, 1.0, 0.0)); coef[k] = dt * 5.0; return; }
   let t = U.g[0].w; let e = 1.0 / N;

  let v0 = Vl(i); let b = uv - dt * textureSampleLevel(vel, samp, uv - 0.5 * dt * v0, 0.0).xy;
  var u = textureSampleLevel(vel, samp, b, 0.0).xy;
  let lap = textureSampleLevel(vel, samp, b + vec2f(e, 0.0), 0.0).xy + textureSampleLevel(vel, samp, b - vec2f(e, 0.0), 0.0).xy
          + textureSampleLevel(vel, samp, b + vec2f(0.0, e), 0.0).xy + textureSampleLevel(vel, samp, b - vec2f(0.0, e), 0.0).xy - 4.0 * u;

  // Tension reads the phase through a 1-2-1 blur (four bilinear taps around each stencil point, sixteen in all).
  // The blur removes the finest wiggle the grid holds, a cell each way, which explicit tension would otherwise push
  // until still edges grew a comb; it treats every direction alike, so drops stay round.
  let c = Cl(i); var T: array<f32, 16>;
  for (var y = 0; y < 4; y++) { for (var x = 0; x < 4; x++) { T[y * 4 + x] = textureSampleLevel(cTex, samp, uv + (vec2f(f32(x), f32(y)) - 1.5) * e, 0.0).r; } }
  var B: array<f32, 9>;
  for (var y = 0; y < 3; y++) { for (var x = 0; x < 3; x++) { let j = y * 4 + x; B[y * 3 + x] = 0.25 * (T[j] + T[j + 1] + T[j + 4] + T[j + 5]); } }
  let l = B[3]; let r = B[5]; let d = B[1]; let tp = B[7]; let ld = B[0]; let rd = B[2]; let lt = B[6]; let rt = B[8]; let pb = B[4];
  let ph = c.r; let al = clamp(c.g, 0.0, 1.0);
  // Alcohol slackens the oil-water boundary where it is: fresh on the surface (g) or dissolved in the water (a).
  let m = 1.5 * e;
  let x0 = textureSampleLevel(cTex, samp, uv - vec2f(m, 0.0), 0.0); let x1 = textureSampleLevel(cTex, samp, uv + vec2f(m, 0.0), 0.0);
  let y0 = textureSampleLevel(cTex, samp, uv - vec2f(0.0, m), 0.0); let y1 = textureSampleLevel(cTex, samp, uv + vec2f(0.0, m), 0.0);
  u += lap * min(0.22, U.g[1].y * (1.0 + 3.0 * ph) * dt * N * N);

  // Interfacial tension, sigma * curvature * grad(phase), in a form that stays bounded.
  let g = vec2f((r - l) * 2.0 + rd - ld + rt - lt, (tp - d) * 2.0 + lt - ld + rt - rd) * N / 8.0;
  let xx = (r + l - 2.0 * pb) * N * N; let yy = (tp + d - 2.0 * pb) * N * N; let xy = (rt + ld - lt - rd) * N * N * 0.25;
  let g2 = dot(g, g);
  let kap = -(xx + yy - (g.x * g.x * xx + 2.0 * g.x * g.y * xy + g.y * g.y * yy) / (g2 + 4.0));
  let nn = sqrt(g2 + 4.0);
  var f = U.g[1].z * slack(c) * kap * g / nn;
  let small = kap / (nn * N * 0.26); f /= 1.0 + small * small;      // drops a cell or two wide are already round
  f *= min(1.0, 9.0 / (length(f) + 1e-5));
  // Where the tension differs along an edge, the edge is pulled along itself toward the side with more: oil peels away
  // from alcohol. Only the part along the edge: a plain push would be undone by the pressure, as liquid can't pile up.
  let gs = U.g[1].z * vec2f(slack(x1) - slack(x0), slack(y1) - slack(y0)) / (2.0 * m); let gl = sqrt(g2) + 1e-3;
  var fm = 2.5 * (gs * gl - g * dot(g, gs) / gl); fm *= min(1.0, 6.0 / (length(fm) + 1e-5)); f += fm;

  f += (ph - 0.4) * (U.g[3].xy - q * U.g[2].x * U.g[2].x * 0.35);   // tilted plate, spinning plate
  // Dye is heavier than the water it is in: on a tipped dish it runs downhill, a strong drop faster than a faint wash.
  if (dot(U.bn.zw, U.bn.zw) > 1e-6) { let w = dot(textureSampleLevel(wTex, samp, uv, 0.0).rgb, vec3f(1.0 / 3.0)); f += (1.0 - ph) * w / (w + 0.8) * U.bn.zw; }
  // Oil doesn't wet the glass, so a thin gap squeezes it and it slides to where there is more room: outward under a curved
  // glass, away from a pressed side. The push is the slope of tension / gap, felt by the oil alone.
  // It fades toward the rim, so blobs gather in a loose ring there instead of running off the dish.
  let cn = textureSampleLevel(coneT, samp, uv, 0.0).r; let gp = gapWith(q, U.g[3], U.g[4], U.g[5].x, U.spk[0], cn); let gr = gapRef(U.g[5].x) / gp;
  f += ph * U.g[1].z * slack(c) * DRIFT * (2.0 * U.g[5].x * q + U.g[4].xy) / gapRef(U.g[5].x) * min(gr * gr, 12.0) * (1.0 - smoothstep(0.24, 0.4, length(q)));
  f += -U.g[2].y * vec2f(-q.y, q.x);                                  // liquid lags when the platter speeds up
  let h = 0.004; let p0 = psi(q, t);
  f += U.g[1].w * vec2f(psi(q + vec2f(0.0, h), t) - p0, -(psi(q + vec2f(h, 0.0), t) - p0)) / h * (1.0 - 0.45 * ph);
  if (al > 0.004) { let kk = uv * 70.0; f += al * (1.0 - al) * 2.4 * vec2f(noise3(vec3f(kk, t * 1.3)), noise3(vec3f(kk + 31.0, t * 1.3))); }
  let w0 = curl(i);
  let gw = vec2f(abs(curl(i + vec2i(1, 0))) - abs(curl(i - vec2i(1, 0))), abs(curl(i + vec2i(0, 1))) - abs(curl(i - vec2i(0, 1))));
  f += U.g[2].z * w0 * N * 0.5 * vec2f(gw.y, -gw.x) / (length(gw) + 1e-4) * 0.05;
  u += dt * f;
  for (var j = 0; j < i32(U.g[7].z); j++) {
    let s = U.stirs[j]; let z = uv - s.a.xy; u = mix(u, s.a.zw, exp(-dot(z, z) / (s.b.x * s.b.x)) * s.b.y);
  }

  // Drag between two glasses grows as the gap closes, and oil is thicker than water.
  let drag = U.g[1].x * (1.0 + (U.g[5].y - 1.0) * ph) * min(gr * gr, 40.0);
  let A = 1.0 / (1.0 + dt * drag);

  var s = squeeze(q, U.g[3], U.g[4], U.g[5].x, U.spk[0], cn);
  for (var j = 0; j < i32(U.g[7].w); j++) { let p = U.press[j]; let z = uv - p.xy; s += p.w * exp(-dot(z, z) / (p.z * p.z)); }
  // Fresh surface alcohol spreads outward fast and carries the liquid with it (Marangoni): the burst that opens a cell.
  let la = (x1.g + x0.g + y1.g + y0.g - 4.0 * c.g) * N * N / 2.25;
  s += clamp(-U.g[2].w * la, -14.0, 14.0) * (1.0 - smoothstep(R - 0.03, R, length(q)));

  textureStore(ustar, i, vec4f(clamp(u, vec2f(-3.0), vec2f(3.0)), A, clamp(s, -40.0, 40.0)));
  coef[k] = dt * A;
}
