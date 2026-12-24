// Self-advection and every body force between two flat glasses. Writes u* (xy), the drag factor A = 1/(1+dt*drag) (z)
// and the divergence the liquid should have (w), plus the pressure-solve coefficient c = dt*A for multigrid.
@group(0) @binding(0) var<uniform> U: Dish;
@group(0) @binding(1) var vel: texture_2d<f32>;
@group(0) @binding(2) var cTex: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
@group(0) @binding(4) var ustar: texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var<storage, read_write> coef: array<f32>;
@group(0) @binding(6) var hTex: texture_2d<f32>;
@group(0) @binding(7) var cB: texture_2d<f32>;   // the cellophane under this layer (blank for glass)
@group(0) @binding(8) var cA: texture_2d<f32>;   // and over it
@group(0) @binding(9) var steamOut: texture_storage_2d<rgba16float, write>;   // how hard each cell could boil and condense
fn sg(p: vec2f) -> f32 { return sheetGap(textureSampleLevel(cB, samp, p, 0.0), textureSampleLevel(cA, samp, p, 0.0), U.g[8], U.g[9]); }

fn Cl(i: vec2i) -> vec4f { let n = i32(U.g[0].x); return textureLoad(cTex, clamp(i, vec2i(0), vec2i(n - 1)), 0); }
fn Vl(i: vec2i) -> vec2f { let n = i32(U.g[0].x); return textureLoad(vel, clamp(i, vec2i(0), vec2i(n - 1)), 0).xy; }
fn Th(p: vec2f) -> vec4f { return textureSampleLevel(hTex, samp, p, 0.0); }
// How much lighter than water: gas most of all, then oil, and hot water or alcohol a little.
// (How much lighter hot water is, per unit of temperature, is U.g[11].x: it drives the slow convection of a slide
// standing hot in the gate, rising in the hot middle and sinking at the cooler sides.)
fn lightness(c: vec4f, T: f32) -> f32 { return c.g + 0.15 * c.r + (U.g[11].x * T + 0.1 * clamp(c.a, 0.0, 1.0)) * max(0.0, 1.0 - c.r - c.g); }

// Interfacial tension of one phase, per unit of tension: curvature * grad(phase), in a form that stays bounded.
// B: the phase through a 1-2-1 blur at the nine stencil points, row by row from the lower left. zw: its gradient.
fn tension(B: array<f32, 9>, N: f32) -> vec4f {
  let l = B[3]; let r = B[5]; let d = B[1]; let tp = B[7]; let ld = B[0]; let rd = B[2]; let lt = B[6]; let rt = B[8]; let pb = B[4];
  let g = vec2f((r - l) * 2.0 + rd - ld + rt - lt, (tp - d) * 2.0 + lt - ld + rt - rd) * N / 8.0;
  let xx = (r + l - 2.0 * pb) * N * N; let yy = (tp + d - 2.0 * pb) * N * N; let xy = (rt + ld - lt - rd) * N * N * 0.25;
  let g2 = dot(g, g);
  let kap = -(xx + yy - (g.x * g.x * xx + 2.0 * g.x * g.y * xy + g.y * g.y * yy) / (g2 + 4.0));
  let nn = sqrt(g2 + 4.0);
  var f = kap * g / nn;
  let small = kap / (nn * N * 0.26); f /= 1.0 + small * small;      // drops a cell or two wide are already round
  return vec4f(f, g);
}
// Where tension differs along an edge, the edge is pulled along itself toward the side with more. gs: the gradient of
// the tension, g: the phase's. Only the part along the edge: a plain push would be undone by the pressure.
fn marangoni(gs: vec2f, g: vec2f) -> vec2f { let gl = length(g) + 1e-3; return 2.5 * (gs * gl - g * dot(g, gs) / gl); }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = U.g[0].x; let n = u32(N); if (id.x >= n || id.y >= n) { return; }
  let i = vec2i(id.xy); let k = id.y * n + id.x; let uv = (vec2f(id.xy) + 0.5) / N; let dt = U.g[0].z; let e = 1.0 / N;

  let v0 = Vl(i); let b = uv - dt * textureSampleLevel(vel, samp, uv - 0.5 * dt * v0, 0.0).xy;
  var u = textureSampleLevel(vel, samp, b, 0.0).xy;
  let lap = textureSampleLevel(vel, samp, b + vec2f(e, 0.0), 0.0).xy + textureSampleLevel(vel, samp, b - vec2f(e, 0.0), 0.0).xy
          + textureSampleLevel(vel, samp, b + vec2f(0.0, e), 0.0).xy + textureSampleLevel(vel, samp, b - vec2f(0.0, e), 0.0).xy - 4.0 * u;

  let c = Cl(i); let H = Th(uv); let T = H.r;
  let ph = clamp(c.r, 0.0, 1.0); let gas = clamp(c.g, 0.0, 1.0); let water = max(0.0, 1.0 - ph - gas);
  u += lap * min(0.22, U.g[1].y * (1.0 + 3.0 * ph) * dt * N * N);

  // Tension reads each phase through a 1-2-1 blur (four bilinear taps around each stencil point, sixteen in all): it
  // removes the finest wiggle the grid holds, which explicit tension would otherwise push until still edges grew a comb.
  var To: array<f32, 16>; var Tg: array<f32, 16>; var Ta: array<f32, 16>;
  for (var y = 0; y < 4; y++) { for (var x = 0; x < 4; x++) { let s = textureSampleLevel(cTex, samp, uv + (vec2f(f32(x), f32(y)) - 1.5) * e, 0.0); To[y * 4 + x] = s.r; Tg[y * 4 + x] = s.g; Ta[y * 4 + x] = clamp(s.a, 0.0, 1.0); } }
  // Drag between two glasses grows as the gap closes. Gas slips through it (truly, some fifty times more easily than
  // water; a tenth is plenty, and keeps the edge between them from growing a comb); oil is thicker than water; heat thins both,
  // oil the more. Cold, liquid barely moves at all: thick, and held at its edges where it wets the glass.
  let gp = max(U.g[3].z, 0.15); let gr = 1.0 / gp;
  // Cellophane's ridges make the gap uneven: sf, against the even gap, and its gradient (per uv). Channels form where
  // it is deep, and liquid runs along them far more easily than across the shallows between.
  let tb = textureSampleLevel(cB, samp, uv, 0.0); let ta = textureSampleLevel(cA, samp, uv, 0.0);
  let sf = sheetGap(tb, ta, U.g[8], U.g[9]); let se = 1.5 / 512.0;
  let gsf = vec2f(sg(uv + vec2f(se, 0.0)) - sg(uv - vec2f(se, 0.0)), sg(uv + vec2f(0.0, se)) - sg(uv - vec2f(0.0, se))) / (2.0 * se);
  // Next to liquid, gas drags like the liquid does: a thin skin, so tension at the edge can't fling the gas side about.
  // (From the same sixteen bilinear taps as tension: a stencil of whole cells would split odd cells from even.)
  var gd = gas; for (var j = 0; j < 16; j++) { gd = min(gd, clamp(Tg[j], 0.0, 1.0)); }
  // How freely gas slips through the gap against water (fingering, U.g[12].y): as thick as the water here at 0, so a
  // growing bubble pushes it back evenly and stays round; far thinner at 1, so liquid pushed by it, or pushing into it,
  // runs ahead in fingers (Saffman-Taylor), as it does in a real gap where steam is a hundred times the thinner.
  // (The skin of gas along an edge too, which drags like liquid at the middle setting: most of a small bubble is skin.)
  let wt = exp(-U.g[4].z * T); let fg = U.g[12].y;
  let skin = select(mix(1.0, 0.15, 2.0 * fg - 1.0), mix(3.0, 1.0, 2.0 * fg), fg < 0.5);
  let thick = mix(wt, 0.015, fg) * gd + water * wt + ph * U.g[4].y * exp(-U.g[4].w * T) + skin * (gas - gd);
  let cold = 1.0 + U.g[5].x * (1.0 - smoothstep(0.1, 0.75, T)) * (1.0 - gas);
  // At the slide's own edge the liquid's meniscus holds it to the glass: liquid that reaches it stops there, while the
  // air it pushes ahead goes on out. Once the layer is sealed, the air is held too: steam boiling in the middle would
  // otherwise push liquid out at one edge while steam condensing drew air in at another, swapping the one for the other.
  let ed = min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y)); let pin = 1.0 - smoothstep(0.004, 0.03, ed);
  // Where liquid creeps over dry glass, its edge catches on specks and smears (fixed spots on the glass): it advances in
  // lobes and leaves a ragged, feathered front rather than a clean circle. Only against air: a bubble of steam sits on
  // glass the water has wetted, and its edge slides clean.
  let rim = 4.0 * gas * (1.0 - gas) * clamp(c.b, 0.0, 1.0);
  let nz = noise3(vec3f(uv * 46.0, 2.3)) + 0.6 * noise3(vec3f(uv * 130.0, 7.1));
  let snag = 1.0 + 14.0 * rim * smoothstep(0.05, 0.55, nz);
  let drag = U.g[1].x * thick * cold * min(gr * gr / (sf * sf), 60.0) * (1.0 + 300.0 * pin * (1.0 - gas * (1.0 - U.g[11].w))) * snag;
  let A = 1.0 / (1.0 + dt * drag);

  var Bo: array<f32, 9>; var Bg: array<f32, 9>;
  for (var y = 0; y < 3; y++) { for (var x = 0; x < 3; x++) { let j = y * 4 + x;
    Bo[y * 3 + x] = 0.25 * (To[j] + To[j + 1] + To[j + 4] + To[j + 5]); Bg[y * 3 + x] = 0.25 * (Tg[j] + Tg[j + 1] + Tg[j + 4] + Tg[j + 5]); } }
  // Two edges, two tensions: oil against water, and liquid against gas (stronger). Hot liquid holds together less.
  // Alcohol mixed into the water takes some of its tension away (what is around here, read through the same taps).
  var al = 0.0; for (var j = 5; j < 11; j++) { al += Ta[j]; } al = (al - Ta[7] - Ta[8]) * 0.25;
  let soft = (1.0 - 0.3 * clamp(T, 0.0, 1.5)) * (1.0 - U.g[6].y * al);
  let to = tension(Bo, N); let tg = tension(Bg, N);
  // Explicit tension holds only while an edge moves less than about a cell's curvature per step: the finest wiggle
  // grows as sigma*k^3 times how freely the liquid moves (dt*A), and hot, thin liquid moves freely. Past that, the
  // tension here is eased to the most the step can hold, so a boiling slide's edges stay smooth at any slider setting.
  let q = 31.0 * dt * dt * A * (U.g[1].x / 40.0) * soft * (U.g[1].z + U.g[1].w) * N * N * N;
  var f = soft * (U.g[1].z * to.xy + U.g[1].w * tg.xy) / max(1.0, q / 0.35);
  f *= min(1.0, 9.0 / (length(f) + 1e-5));
  // Tension falls as liquid warms, so where an edge is hot at one end and cool at the other, it is pulled toward the
  // cool end (thermal Marangoni): the lamp's hot spot sets edges crawling.
  let m = 1.0 / HN;
  let gT = vec2f(Th(uv + vec2f(m, 0.0)).r - Th(uv - vec2f(m, 0.0)).r, Th(uv + vec2f(0.0, m)).r - Th(uv - vec2f(0.0, m)).r) / (2.0 * m);
  var fm = marangoni(-U.g[2].y * U.g[1].z * gT, to.zw) + marangoni(-U.g[2].y * U.g[1].w * gT, tg.zw);
  // And where alcohol and water meet along an edge, the edge is pulled hard toward the water, which holds tighter: a drop
  // of alcohol touched to a film of colour shoves it back, and the edge tears into fingers.
  let ga = vec2f(Ta[6] + Ta[7] + Ta[10] + Ta[11] - Ta[4] - Ta[5] - Ta[8] - Ta[9], Ta[9] + Ta[13] + Ta[10] + Ta[14] - Ta[1] - Ta[5] - Ta[2] - Ta[6]) * N / 8.0;
  let ka = -U.g[5].y * U.g[6].y;
  fm += marangoni(ka * U.g[1].z * ga, to.zw) + marangoni(ka * U.g[1].w * ga, tg.zw);
  fm *= min(1.0, 6.0 / (length(fm) + 1e-5)); f += fm;

  // In the projector the slide stands on its edge, so what is lighter rises: steam and air through the liquid, oil
  // through water, hot water through cooler. Against what is around it, within a few millimetres: a drop of liquid held
  // in the air is pinned where it is by its own edges, and only what the liquid surrounds can float.
  // The lightness around is the liquid's alone: air beside a drop's edge is no reason for the drop to sink.
  var dl = 0.0; var lq = 0.0; var alr = 0.0; let rr = 0.035;
  for (var j = 0; j < 8; j++) {
    let a = f32(j) * 0.7854 + 0.39; let p = uv + rr * vec2f(cos(a), sin(a)); let cc = textureSampleLevel(cTex, samp, p, 0.0); let l = 1.0 - clamp(cc.g, 0.0, 1.0);
    dl += lightness(cc, Th(p).r) * l; lq += l; alr += clamp(cc.a, 0.0, 1.0) * max(0.0, 1.0 - cc.r - cc.g);
  }
  alr = max(alr / max(lq, 1e-3), al);
  let wet = smoothstep(0.55, 0.9, lq / 8.0);   // how far this is inside liquid
  var lift = (lightness(c, T) - dl / max(lq, 1e-3)) * wet;
  // And against a wider ring, for a bubble too big for the first to see past (in a gap this thin a big bubble rises
  // about as fast as a small one).
  var dl2 = 0.0; var lq2 = 0.0;
  for (var j = 0; j < 8; j++) {
    let a = f32(j) * 0.7854; let p = uv + 0.1 * vec2f(cos(a), sin(a)); let cc = textureSampleLevel(cTex, samp, p, 0.0); let l = 1.0 - clamp(cc.g, 0.0, 1.0);
    dl2 += lightness(cc, Th(p).r) * l; lq2 += l;
  }
  lift = max(lift, (lightness(c, T) - dl2 / max(lq2, 1e-3)) * smoothstep(0.55, 0.9, lq2 / 8.0));
  f += U.g[2].x * U.g[3].xy * lift;
  // The meniscus across the gap. Every edge between two fluids curves across the gap's height as well as along the
  // glass, and that curvature (about 2/h) far outweighs the other: the pressure jump across it is 2*sigma/h. Even, it
  // does nothing (the pressure takes it up); but tension falls as liquid warms, so where the glass is hotter on one side
  // of a bubble or a pool of oil than the other, the jump is smaller on the hot side and the liquid that wets the glass
  // best (water) is drawn toward the cool, pushing bubbles and oil toward the heat. As a force on the phase that wets
  // the glass less: toward rising temperature, in proportion to how fast tension falls with it (0.3) and to 2/h (h a
  // fiftieth of a millimetre on the 50 mm slide: about 2000, the uniform, over the gap's own factor).
  // Fully on what liquid surrounds (wet); on the air around a drop only U.g[10].w of it (arms): there it drags the air
  // into the drop's own hot middle and splits the drop into arms reaching for the heat.
  f += U.g[4].x * 0.3 * (U.g[1].w * gas + U.g[1].z * ph) * gT / gp * mix(U.g[10].w, 1.0, wet);
  // The same jump, 2*sigma/h, where the gap itself varies: smaller where the gap is deep, so bubbles are drawn out of
  // the shallows into the channels (and the water, which wets the glass, into the shallows), and stretch along them.
  f += U.g[4].x * U.g[10].y * U.g[1].w * gas * gsf / (gp * sf * sf) * wet;
  // Between glasses a few hundredths of a millimetre apart nothing coasts: the liquid moves as it is pushed and stops
  // when the push stops (Darcy flow). Drag is high (A near 0), and the forces are scaled with it so that what moves,
  // moves as fast as before, only without momentum: no swirls, no sloshing.
  u += dt * f * (U.g[1].x / 40.0);
  for (var j = 0; j < i32(U.g[7].z); j++) {
    let s = U.stirs[j]; let z = uv - s.a.xy; u = mix(u, s.a.zw, exp(-dot(z, z) / (s.b.x * s.b.x)) * s.b.y);
  }


  // A glass coming down spreads the liquid under it (the same volume in a thinner gap) and the air gives way: out at the
  // slide's edges, and what is trapped between drops squeezed down to small bubbles. So each drop spreads about where it
  // lies, rather than the whole slide swelling from the middle. A fingertip pressing pushes everything out from under
  // it, in one place.
  var s = -U.g[3].w / gp * (1.0 - 2.0 * gas);
  // Ridges deepening or creeping do the same in stripes: liquid is squeezed out of where the gap closes into where it
  // opens.
  let B = U.g[8]; let Av = U.g[9];
  // (Cooking deepens them as fast as cook.wgsl cooks the sheet here; creeping moves them along.)
  let ck = U.g[10].z * smoothstep(0.55, 1.3, T);
  let dsf = Av.x * (DEEP * ck * (1.0 - ta.w) * ridge(ta, Av.y) + (1.0 + DEEP * ta.w) * Av.w * ridgeRate(ta, Av.y))
          - B.x * (DEEP * ck * (1.0 - tb.w) * ridge(tb, B.y) + (1.0 + DEEP * tb.w) * B.w * ridgeRate(tb, B.y));
  if (sf > 0.3 && sf < 2.0) { s -= dsf / sf * (1.0 - 2.0 * gas); }
  for (var j = 0; j < i32(U.g[7].w); j++) { let p = U.press[j]; let z = uv - p.xy; s += p.w * exp(-dot(z, z) / (p.z * p.z)); }
  // Steam: hot water boils into the bubbles inside it and they swell, pushing the colour around them aside; steam
  // condenses where the water is less hot and they shrink, drawing it back (all but the air in them). The layer keeps
  // the two in balance (the condensing rate, from show.js), or every bubble would shove liquid out at the slide's edge.
  // Below water's boiling point only alcohol boils, so then only bubbles in liquid with alcohol in it swell.
  // Warming air swells a little too.
  // Only into steam, though, never into air: the air round the slide's border would otherwise swell into the water along
  // every edge and eat it away. So bubbles of steam start only at specks (transport.wgsl) and grow from there.
  let stm = 1.0 - clamp(c.b, 0.0, 1.0);
  // In cellophane's channels steam boils in the deep and condenses in the shallows (steer, in common.wgsl).
  let bw = steer(sf, U.g[12].x);
  let vap = steam(H, alr) * stm * bw; let fw = gas * wet * fire(H, U.g[11].y); let cd = H.b * stm / bw;
  s += fw * (U.g[2].z * vap - U.g[2].w * cd) + U.g[5].z * H.a * gas;
  // For the balance (show.js): how much this cell would boil and condense at a rate of one, summed over the layer.
  textureStore(steamOut, i, vec4f(fw * vap, fw * cd, 0.0, 0.0));

  textureStore(ustar, i, vec4f(clamp(u, vec2f(-3.0), vec2f(3.0)), A, clamp(s, -40.0, 40.0)));
  coef[k] = dt * A;
}
