// The simulation, kernel by kernel: the TSL port of seed, cone, coarse, forces, rhs, mg_*, project, transport, sharpen
// and particles (.wgsl). Each builder takes a dish (its textures, buffers and sizes, see Dish in engine.js) and returns a
// compute node. Grid sizes are baked in as constants when the node is built; a quality change rebuilds them.
import {
  Fn, float, int, uint, vec2, vec3, vec4, ivec2, floor, dot, mix, smoothstep, exp, length, sqrt, abs, min, max, clamp, cos,
  sin, select, If, Loop, Return, Continue, textureStore, globalId, localId, workgroupId, invocationLocalIndex,
  workgroupArray, workgroupBarrier, atomicAdd,
} from 'three/tsl';
import {
  R, PI, tex, isSolid, noise3, fbm, hash1, hash2, droplet, droplets, bspline, gapRef, gapWith, squeeze, cone, bloomDye, lobes,
} from './common.js';

export const MAXP = 16384;          // droplet particles per dish
const RMIN = 0.0006;                // below this radius a particle has dissolved into the film
const wg = (n) => Math.ceil(n / 8);
const grid = (fn, w, h = w) => Fn(fn)().compute([wg(w), wg(h), 1], [8, 8, 1]);
// The thread's cell, or an early return outside a w x h grid.
const cell2 = (w, h = w) => { const id = globalId.xy; If(id.x.greaterThanEqual(w).or(id.y.greaterThanEqual(h)), () => { Return(); }); return id; };
const uvOf = (id, n) => vec2(id).add(0.5).div(n);
const consts = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.toConst()]));

/* ---------- small utilities ---------- */
export const clearTex = (dst, w, h = w) => grid(() => { const id = cell2(w, h); textureStore(dst, id, vec4(0.0)); }, w, h);
export const clearBuf = (buf, count) => Fn(() => {
  If(globalId.x.greaterThanEqual(count), () => { Return(); }); buf.element(globalId.x).assign(0.0);
})().compute([Math.ceil(count / 256), 1, 1], [256, 1, 1]);
export const resample = (src, dst, w, h = w) => grid(() => { const id = cell2(w, h); textureStore(dst, id, tex(src)(vec2(id).add(0.5).div(vec2(w, h)))); }, w, h);

/* ---------- seed: marbled dye in both liquids, oil pools and colonies of droplets ---------- */
// P: a, w[3], o[3] (seed, scale, oil amount; water dyes; oil dyes)
export const seed = (d, P, c) => grid(() => {
  const n = d.nd, id = cell2(n); const uv = uvOf(id, n).toConst();
  const a0 = P.element(0).toConst(), sd = a0.x, sc = a0.y;
  const pick = (base, t0) => {
    const t = clamp(t0, 0.0, 1.0).mul(2.0).toConst();
    const c0 = P.element(base).rgb, c1 = P.element(base + 1).rgb, c2 = P.element(base + 2).rgb;
    return select(t.lessThan(1.0), mix(c0, c1, smoothstep(0.25, 0.75, t)), mix(c1, c2, smoothstep(1.25, 1.75, t)));
  };
  const p = vec3(uv.sub(0.5).mul(sc), sd.mul(9.7)).toConst();
  const w = vec2(fbm(p.add(3.1)), fbm(p.add(vec3(8.2, 1.3, 4.0)))).toConst();
  const a = fbm(p.mul(0.9).add(vec3(w.mul(2.6), 0.0))).toConst(); const b = fbm(p.mul(1.3).add(vec3(w.yx.mul(1.8), 5.0))).toConst();
  const ph = smoothstep(-0.012, 0.012, b.add(a0.z.sub(0.5).mul(0.42))).toVar();
  const area = smoothstep(-0.1, 0.25, noise3(p.mul(1.7).add(40.0))).toConst();
  ph.assign(max(ph, droplets(uv.mul(sc).mul(5.0).add(w.mul(2.0)), sd, 0.5)));
  ph.assign(max(ph, area.mul(droplets(uv.mul(sc).mul(11.0).add(w.mul(3.0)), sd.add(1.0), 0.7))));
  ph.assign(min(ph, droplets(uv.mul(sc).mul(6.0).add(w.mul(1.5)), sd.add(3.0), 0.4).oneMinus()));
  ph.assign(min(ph, area.mul(droplets(uv.mul(sc).mul(13.0).add(w.mul(2.0)), sd.add(5.0), 0.7)).oneMinus()));
  textureStore(d.S, id, vec4(ph, 0.0, 1.0, 0.0));
  textureStore(d.W[c], id, vec4(pick(1, a.mul(1.5).add(0.5)).mul(clamp(w.x.mul(3.2).add(0.95), 0.2, 2.2)), 1.0));
  textureStore(d.O[c], id, vec4(pick(4, noise3(p.mul(1.1).add(20.0)).mul(1.5).add(0.5)).mul(clamp(w.y.mul(2.4).add(1.0), 0.35, 2.0)), 1.0));
}, d.nd);

/* ---------- the speaker's drum shape, once a frame, on a 128² grid ---------- */
export const coneK = (d) => grid(() => {
  const id = cell2(128); const q = uvOf(id, 128).sub(0.5);
  textureStore(d.cone, id, vec4(cone(q, d.U), 0.0, 0.0, 0.0));
}, 128);

/* ---------- oil fraction, alcohol and film thickness, brought down to the velocity grid and smoothed ---------- */
export const coarse = (d) => grid(() => {
  const N = d.nv, id = cell2(N), uv = uvOf(id, N).toConst(), e = 1.3 / N, S = tex(d.S);
  let s = vec4(0.0);
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) s = s.add(S(uv.add(vec2(x * e, y * e))).mul((2 - Math.abs(x)) * (2 - Math.abs(y))));
  textureStore(d.C, id, s.div(16.0));
}, d.nv);

/* ---------- forces: self-advection and every body force ---------- */
// Writes u* (xy), the drag factor A = 1/(1+dt*drag) (z) and the divergence the liquid should have (w), plus the
// pressure-solve coefficient c = dt*A for multigrid.
export const forces = (d) => grid(() => {
  const N = d.nv, U = d.U, id = cell2(N), vel = tex(d.vel), C = tex(d.C), coneT = tex(d.cone), coef = d.levels[0].c;
  const i = ivec2(id).toConst(), k = id.y.mul(N).add(id.x).toConst(), uv = uvOf(id, N).toConst(), q = uv.sub(0.5).toConst();
  const G = [0, 1, 2, 3, 4, 5, 6, 7].map((j) => U.g(j).toConst()); const dt = G[0].z;
  // Beyond the rim: the reservoir. Five times as mobile as liquid under the glass, so squeezed liquid escapes there.
  If(isSolid(uv), () => { textureStore(d.ustar, id, vec4(0.0, 0.0, 1.0, 0.0)); coef.element(k).assign(dt.mul(5.0)); Return(); });
  const t = G[0].w, e = 1.0 / N;

  const vcache = new Map();
  const Vl = (x, y) => { const key = x + ',' + y; if (!vcache.has(key)) vcache.set(key, vel.load(clamp(i.add(ivec2(x, y)), ivec2(0), ivec2(N - 1))).xy.toConst()); return vcache.get(key); };
  const v0 = Vl(0, 0); const b = uv.sub(dt.mul(vel(uv.sub(dt.mul(0.5).mul(v0))).xy)).toConst();
  const u = vel(b).xy.toVar();
  const lap = vel(b.add(vec2(e, 0))).xy.add(vel(b.sub(vec2(e, 0))).xy).add(vel(b.add(vec2(0, e))).xy).add(vel(b.sub(vec2(0, e))).xy).sub(u.mul(4.0)).toConst();

  // Tension reads the phase through a 1-2-1 blur (four bilinear taps around each stencil point, sixteen in all).
  // The blur removes the finest wiggle the grid holds, a cell each way, which explicit tension would otherwise push
  // until still edges grew a comb; it treats every direction alike, so drops stay round.
  const c = C.load(i).toConst(); const T = [];
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) T[y * 4 + x] = C(uv.add(vec2((x - 1.5) * e, (y - 1.5) * e))).r.toConst();
  const B = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) { const j = y * 4 + x; B[y * 3 + x] = T[j].add(T[j + 1]).add(T[j + 4]).add(T[j + 5]).mul(0.25).toConst(); }
  const [ld, d0, rd, l, pb, r, lt, tp, rt] = B;
  const ph = c.r, al = clamp(c.g, 0.0, 1.0).toConst();
  // Alcohol slackens the oil-water boundary where it is: fresh on the surface (g) or dissolved in the water (a).
  const m = 1.5 * e;
  const x0 = C(uv.sub(vec2(m, 0))).toConst(), x1 = C(uv.add(vec2(m, 0))).toConst(), y0 = C(uv.sub(vec2(0, m))).toConst(), y1 = C(uv.add(vec2(0, m))).toConst();
  u.addAssign(lap.mul(min(0.22, G[1].y.mul(ph.mul(3.0).add(1.0)).mul(dt).mul(N * N))));

  // Interfacial tension, sigma * curvature * grad(phase), in a form that stays bounded.
  const g = vec2(r.sub(l).mul(2.0).add(rd).sub(ld).add(rt).sub(lt), tp.sub(d0).mul(2.0).add(lt).sub(ld).add(rt).sub(rd)).mul(N / 8).toConst();
  const xx = r.add(l).sub(pb.mul(2.0)).mul(N * N).toConst(), yy = tp.add(d0).sub(pb.mul(2.0)).mul(N * N).toConst();
  const xy = rt.add(ld).sub(lt).sub(rd).mul(N * N * 0.25).toConst();
  const g2 = dot(g, g).toConst();
  const kap = xx.add(yy).sub(g.x.mul(g.x).mul(xx).add(g.x.mul(g.y).mul(xy).mul(2.0)).add(g.y.mul(g.y).mul(yy)).div(g2.add(4.0))).negate().toConst();
  const nn = sqrt(g2.add(4.0)).toConst();
  const slack = (v) => min(1.0, v.g.add(v.a.mul(1.2))).mul(0.9).oneMinus();
  const f = G[1].z.mul(slack(c)).mul(kap).mul(g).div(nn).toVar();
  const small = kap.div(nn.mul(N * 0.26)).toConst(); f.divAssign(small.mul(small).add(1.0));   // drops a cell or two wide are already round
  f.mulAssign(min(1.0, float(9.0).div(length(f).add(1e-5))));
  // Where the tension differs along an edge, the edge is pulled along itself toward the side with more: oil peels away
  // from alcohol. Only the part along the edge: a plain push would be undone by the pressure, as liquid can't pile up.
  const gs = vec2(slack(x1).sub(slack(x0)), slack(y1).sub(slack(y0))).mul(G[1].z).div(2.0 * m).toConst(); const gl = sqrt(g2).add(1e-3).toConst();
  const fm = gs.mul(gl).sub(g.mul(dot(g, gs)).div(gl)).mul(2.5).toVar(); fm.mulAssign(min(1.0, float(6.0).div(length(fm).add(1e-5)))); f.addAssign(fm);

  f.addAssign(ph.sub(0.4).mul(G[3].xy.sub(q.mul(G[2].x).mul(G[2].x).mul(0.35))));   // tilted plate, spinning plate
  f.addAssign(vec2(q.y.negate(), q.x).mul(G[2].y.negate()));                       // liquid lags when the platter speeds up
  const psi = (p) => noise3(vec3(p.mul(5.0), t.mul(0.11))).add(noise3(vec3(p.mul(12.0).add(9.0), t.mul(0.17))).mul(0.45));
  const h = 0.004, p0 = psi(q).toConst();
  f.addAssign(vec2(psi(q.add(vec2(0, h))).sub(p0), psi(q.add(vec2(h, 0))).sub(p0).negate()).div(h).mul(G[1].w).mul(ph.mul(0.45).oneMinus()));
  If(al.greaterThan(0.004), () => {
    const kk = uv.mul(70.0).toConst();
    f.addAssign(vec2(noise3(vec3(kk, t.mul(1.3))), noise3(vec3(kk.add(31.0), t.mul(1.3)))).mul(al.mul(al.oneMinus()).mul(2.4)));
  });
  const curl = (x, y) => Vl(x + 1, y).y.sub(Vl(x - 1, y).y).sub(Vl(x, y + 1).x).add(Vl(x, y - 1).x);
  const w0 = curl(0, 0).toConst();
  const gw = vec2(abs(curl(1, 0)).sub(abs(curl(-1, 0))), abs(curl(0, 1)).sub(abs(curl(0, -1)))).toConst();
  f.addAssign(vec2(gw.y, gw.x.negate()).div(length(gw).add(1e-4)).mul(G[2].z.mul(w0).mul(N * 0.5 * 0.05)));
  u.addAssign(f.mul(dt));
  Loop(int(G[7].z), ({ i: j }) => {
    const s = U.stir(j); const z = uv.sub(s.a.xy).toConst(); const sb = s.b.toConst();
    u.assign(mix(u, s.a.zw, exp(dot(z, z).negate().div(sb.x.mul(sb.x))).mul(sb.y)));
  });

  // Drag between two glasses grows as the gap closes, and oil is thicker than water.
  const cn = coneT(uv).r.toConst(); const gp = gapWith(q, G[3], G[4], G[5].x, U.spk(0), cn); const gr = gapRef(G[5].x).div(gp).toConst();
  const drag = G[1].x.mul(G[5].y.sub(1.0).mul(ph).add(1.0)).mul(min(gr.mul(gr), 40.0));
  const A = float(1.0).div(dt.mul(drag).add(1.0)).toConst();

  const s = squeeze(q, G[3], G[4], G[5].x, U.spk(0), cn).toVar();
  Loop(int(G[7].w), ({ i: j }) => { const p = U.press(j).toConst(); const z = uv.sub(p.xy).toConst(); s.addAssign(p.w.mul(exp(dot(z, z).negate().div(p.z.mul(p.z))))); });
  // Fresh surface alcohol spreads outward fast and carries the liquid with it (Marangoni): the burst that opens a cell.
  const la = x1.g.add(x0.g).add(y1.g).add(y0.g).sub(c.g.mul(4.0)).mul(N * N / 2.25);
  s.addAssign(clamp(G[2].w.negate().mul(la), -14.0, 14.0).mul(smoothstep(R - 0.03, R, length(q)).oneMinus()));

  textureStore(d.ustar, id, vec4(clamp(u, vec2(-3.0), vec2(3.0)), A, clamp(s, -40.0, 40.0)));
  coef.element(k).assign(dt.mul(A));
}, d.nv);

/* ---------- pressure: div(c grad p) = div(A u*) - s ---------- */
const AU = (ustar, i, n) => {
  const v = ustar.load(clamp(i, ivec2(0), ivec2(n - 1)));
  const out = i.x.lessThan(0).or(i.y.lessThan(0)).or(i.x.greaterThanEqual(n)).or(i.y.greaterThanEqual(n));
  return select(out, vec2(0.0), v.xy.mul(v.z));
};
export const rhs = (d) => grid(() => {
  const N = d.nv, id = cell2(N), ustar = tex(d.ustar), i = ivec2(id).toConst(), k = id.y.mul(N).add(id.x);
  const div = AU(ustar, i.add(ivec2(1, 0)), N).x.sub(AU(ustar, i.sub(ivec2(1, 0)), N).x).add(AU(ustar, i.add(ivec2(0, 1)), N).y).sub(AU(ustar, i.sub(ivec2(0, 1)), N).y).mul(0.5 * N);
  d.levels[0].b.element(k).assign(div.sub(ustar.load(i).w));
}, d.nv);

// A neighbour's face weight and pressure: p = 0 on the box face itself, on every level; c <= 0 is a wall;
// otherwise the harmonic mean of the two coefficients, which is right for a jump in mobility.
const nb = (P, Cf, x, y, n, c0) => {
  const out = x.lessThan(0).or(y.lessThan(0)).or(x.greaterThanEqual(n)).or(y.greaterThanEqual(n));
  const j = clamp(y, 0, n - 1).mul(n).add(clamp(x, 0, n - 1)).toConst(); const cn = Cf(j).toConst();
  return select(out, vec2(c0.mul(2.0), 0.0), select(cn.lessThanEqual(0.0), vec2(c0, 0.0), vec2(c0.mul(cn).mul(2.0).div(c0.add(cn)), P(j))));
};

// One red-black Gauss-Seidel sweep of  sum_faces c_f (p_nb - p) N^2 = b  on one multigrid level. Every cell takes part:
// beyond the rim is a reservoir, so the domain is the same square on every level, which keeps the levels consistent.
export const smooth = (L, color) => grid(() => {
  const n = L.n, id = globalId.xy, x = int(id.x).toConst(), y = int(id.y).toConst();
  If(x.greaterThanEqual(n).or(y.greaterThanEqual(n)).or(id.x.add(id.y).bitAnd(1).notEqual(color)), () => { Return(); });
  const i = y.mul(n).add(x).toConst(), c0 = L.c.element(i).toConst();
  If(c0.lessThanEqual(0.0), () => { L.p.element(i).assign(0.0); Return(); });
  const P = (j) => L.p.element(j), Cf = (j) => L.c.element(j);
  const a = nb(P, Cf, x.add(1), y, n, c0).toConst(), w = nb(P, Cf, x.sub(1), y, n, c0).toConst();
  const u = nb(P, Cf, x, y.add(1), n, c0).toConst(), dn = nb(P, Cf, x, y.sub(1), n, c0).toConst();
  L.p.element(i).assign(a.x.mul(a.y).add(w.x.mul(w.y)).add(u.x.mul(u.y)).add(dn.x.mul(dn.y)).sub(L.b.element(i).div(n * n)).div(a.x.add(w.x).add(u.x).add(dn.x)));
}, L.n);

// Residual on the fine level, averaged onto the coarse one, with the coefficients averaged alongside.
export const restrict = (F, Cc) => grid(() => {
  const nf = F.n, nc = Cc.n, id = cell2(nc); const x = int(id.x).mul(2).toConst(), y = int(id.y).mul(2).toConst();
  const P = (j) => F.p.element(j), Cf = (j) => F.c.element(j);
  const resid = (x, y) => {
    const out = float(0.0).toVar(); const i = y.mul(nf).add(x).toConst(); const c0 = Cf(i).toConst();
    If(c0.greaterThan(0.0), () => {
      const p0 = P(i).toConst();
      const a = nb(P, Cf, x.add(1), y, nf, c0).toConst(), w = nb(P, Cf, x.sub(1), y, nf, c0).toConst();
      const u = nb(P, Cf, x, y.add(1), nf, c0).toConst(), dn = nb(P, Cf, x, y.sub(1), nf, c0).toConst();
      out.assign(F.b.element(i).sub(a.x.mul(a.y.sub(p0)).add(w.x.mul(w.y.sub(p0))).add(u.x.mul(u.y.sub(p0))).add(dn.x.mul(dn.y.sub(p0))).mul(nf * nf)));
    });
    return out;
  };
  let r = float(0.0), c = float(0.0);
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { r = r.add(resid(x.add(dx), y.add(dy))); c = c.add(Cf(y.add(dy).mul(nf).add(x.add(dx)))); }
  const k = id.y.mul(nc).add(id.x).toConst();
  Cc.b.element(k).assign(r.mul(0.25)); Cc.c.element(k).assign(c.mul(0.25)); Cc.p.element(k).assign(0.0);
}, Cc.n);

// Coarse correction, interpolated bilinearly back onto the fine level.
export const prolong = (F, Cc) => grid(() => {
  const nf = F.n, nc = Cc.n, id = cell2(nf), x = int(id.x).toConst(), y = int(id.y).toConst();
  const i = y.mul(nf).add(x).toConst(); If(F.c.element(i).lessThanEqual(0.0), () => { Return(); });
  const xc = float(x).add(0.5).mul(0.5).sub(0.5).toConst(), yc = float(y).add(0.5).mul(0.5).sub(0.5).toConst();
  const x0 = int(floor(xc)).toConst(), y0 = int(floor(yc)).toConst(); const fx = xc.sub(float(x0)).toConst(), fy = yc.sub(float(y0)).toConst();
  const Pc = (x, y) => Cc.p.element(clamp(y, 0, nc - 1).mul(nc).add(clamp(x, 0, nc - 1)));
  F.p.element(i).addAssign(mix(mix(Pc(x0, y0), Pc(x0.add(1), y0), fx), mix(Pc(x0, y0.add(1)), Pc(x0.add(1), y0.add(1)), fx), fy));
}, F.n);

// Coarsest level (at most 16 x 16) solved inside one workgroup: the whole grid lives in shared memory.
export const bottom = (L) => Fn(() => {
  const n = L.n, Pw = workgroupArray('float', 256), Cw = workgroupArray('float', 256);
  const x = int(localId.x).toConst(), y = int(localId.y).toConst(), li = localId.y.mul(16).add(localId.x).toConst();
  const inside = x.lessThan(n).and(y.lessThan(n)).toConst(); const bi = float(0.0).toVar(); const gi = y.mul(n).add(x).toConst();
  If(inside, () => { Pw.element(li).assign(L.p.element(gi)); Cw.element(li).assign(L.c.element(gi)); bi.assign(L.b.element(gi)); })
    .Else(() => { Pw.element(li).assign(0.0); Cw.element(li).assign(0.0); });
  workgroupBarrier();
  const P = (j) => Pw.element(j), Cf = (j) => Cw.element(j);
  // Shared memory is laid out 16 wide, whatever n is: index with 16, bound with n.
  const nbw = (xx, yy, c0) => {
    const out = xx.lessThan(0).or(yy.lessThan(0)).or(xx.greaterThanEqual(n)).or(yy.greaterThanEqual(n));
    const j = clamp(yy, 0, 15).mul(16).add(clamp(xx, 0, 15)).toConst(); const cn = Cf(j).toConst();
    return select(out, vec2(c0.mul(2.0), 0.0), select(cn.lessThanEqual(0.0), vec2(c0, 0.0), vec2(c0.mul(cn).mul(2.0).div(c0.add(cn)), P(j))));
  };
  Loop(100, () => {
    for (let col = 0; col < 2; col++) {
      If(inside.and(x.add(y).bitAnd(1).equal(col)), () => {
        const c0 = Cw.element(li).toConst();
        If(c0.greaterThan(0.0), () => {
          const a = nbw(x.add(1), y, c0).toConst(), w = nbw(x.sub(1), y, c0).toConst(), u = nbw(x, y.add(1), c0).toConst(), dn = nbw(x, y.sub(1), c0).toConst();
          Pw.element(li).assign(a.x.mul(a.y).add(w.x.mul(w.y)).add(u.x.mul(u.y)).add(dn.x.mul(dn.y)).sub(bi.div(n * n)).div(a.x.add(w.x).add(u.x).add(dn.x)));
        }).Else(() => { Pw.element(li).assign(0.0); });
      });
      workgroupBarrier();
    }
  });
  If(inside, () => { L.p.element(gi).assign(Pw.element(li)); });
})().compute([1, 1, 1], [16, 16, 1]);

// Face fluxes A u* - c grad p are exactly what the pressure solve balanced; each cell's velocity is the average of its
// four faces. Projecting on faces cannot leave a pressure checkerboard behind.
export const project = (d) => grid(() => {
  const N = d.nv, id = cell2(N), ustar = tex(d.ustar), L = d.levels[0], i = ivec2(id).toConst();
  const k = id.y.mul(N).add(id.x).toConst(), c0 = L.c.element(k).toConst(), p0 = L.p.element(k).toConst(), a = AU(ustar, i, N).toConst();
  // c_f * (p_neighbour - p_here)
  const dp = (j) => {
    const out = j.x.lessThan(0).or(j.y.lessThan(0)).or(j.x.greaterThanEqual(N)).or(j.y.greaterThanEqual(N));
    const kk = clamp(j.y, 0, N - 1).mul(N).add(clamp(j.x, 0, N - 1)).toConst(); const cn = L.c.element(kk).toConst();
    return select(out, c0.mul(p0).mul(-2.0), select(cn.lessThanEqual(0.0), c0.mul(p0).negate(), c0.mul(cn).mul(2.0).div(c0.add(cn)).mul(L.p.element(kk).sub(p0))));
  };
  const X = ivec2(1, 0), Y = ivec2(0, 1);
  const xr = a.x.add(AU(ustar, i.add(X), N).x).mul(0.5).sub(dp(i.add(X)).mul(N));
  const xl = a.x.add(AU(ustar, i.sub(X), N).x).mul(0.5).add(dp(i.sub(X)).mul(N));
  const yu = a.y.add(AU(ustar, i.add(Y), N).y).mul(0.5).sub(dp(i.add(Y)).mul(N));
  const yd = a.y.add(AU(ustar, i.sub(Y), N).y).mul(0.5).add(dp(i.sub(Y)).mul(N));
  textureStore(d.vel, id, vec4(clamp(vec2(xr.add(xl), yu.add(yd)).mul(0.5), vec2(-3.0), vec2(3.0)), 0.0, 0.0));
}, d.nv);

/* ---------- transport: carry oil, alcohol, film and both dye sets on the flow, then apply what is poured ---------- */
// Catmull-Rom from nine bilinear taps, clamped to the local range: keeps ink threads sharp without ringing.
const catrom = (t, uv, n) => {
  const p = uv.mul(n).toConst(); const c = floor(p.sub(0.5)).add(0.5).toConst(); const f = p.sub(c).toConst();
  const w0 = f.mul(f.mul(f.mul(-0.5).add(1.0)).sub(0.5)).toConst(); const w1 = f.mul(f).mul(f.mul(1.5).sub(2.5)).add(1.0).toConst();
  const w2 = f.mul(f.mul(f.mul(-1.5).add(2.0)).add(0.5)).toConst(); const w3 = f.mul(f).mul(f.mul(0.5).sub(0.5)).toConst();
  const w12 = w1.add(w2).toConst(); const a = c.sub(1.0).div(n).toConst(); const b = c.add(w2.div(w12)).div(n).toConst(); const dd = c.add(2.0).div(n).toConst();
  const row = (yy) => t(vec2(a.x, yy)).mul(w0.x).add(t(vec2(b.x, yy)).mul(w12.x)).add(t(vec2(dd.x, yy)).mul(w3.x));
  const r = row(a.y).mul(w0.y).add(row(b.y).mul(w12.y)).add(row(dd.y).mul(w3.y));
  const q = c.div(n).toConst(), e = 1.0 / n;
  const A = t(q).toConst(), B = t(q.add(vec2(e, 0))).toConst(), C = t(q.add(vec2(0, e))).toConst(), D = t(q.add(vec2(e, e))).toConst();
  return clamp(r, min(min(A, B), min(C, D)), max(max(A, B), max(C, D)));
};
// The one-texel checkerboard, which interpolation never damps in still liquid. Symmetric stencil: response in [0,1].
const checker = (t, uv, n) => {
  const p = uv.mul(n).sub(0.5).toConst(); const nn = floor(p.add(0.5)).toConst(); const d = p.sub(nn).toConst(); const i = ivec2(nn).toConst();
  const ld = (x, y) => t.load(clamp(i.add(ivec2(x, y)), ivec2(0), ivec2(n - 1))).rgb;
  const k = ld(0, 0).mul(4.0).sub(ld(1, 0).add(ld(-1, 0)).add(ld(0, 1)).add(ld(0, -1)).mul(2.0)).add(ld(1, 1)).add(ld(-1, 1)).add(ld(1, -1)).add(ld(-1, -1));
  return k.mul(cos(d.x.mul(PI)).mul(cos(d.y.mul(PI))).mul(0.5 / 16));
};
const seg = (p, a, b) => { const d = b.sub(a).toConst(); return length(p.sub(a).sub(d.mul(clamp(dot(p.sub(a), d).div(dot(d, d).add(1e-9)), 0.0, 1.0)))); };

export const transport = (d, c) => grid(() => {
  const N = d.nd, U = d.U, id = cell2(N), uv = uvOf(id, N).toConst(), q = uv.sub(0.5).toConst();
  const vel = tex(d.vel), sIn = tex(d.S), wIn = tex(d.W[c]), oIn = tex(d.O[c]), ustar = tex(d.ustar), coneT = tex(d.cone);
  const G = [0, 3, 4, 5, 6, 7].reduce((o, j) => (o[j] = U.g(j).toConst(), o), {}); const dt = G[0].z;
  // Beyond the rim is more liquid, out of sight under the lower glass. It is carried like the rest, so whatever a squeeze
  // pushes out there comes back when the glass lifts.
  const v = vel(uv).xy.toConst(); const b = uv.sub(dt.mul(bspline(vel, uv.sub(dt.mul(0.5).mul(v)), d.nv).xy)).toConst();
  const S = vec4(0.0).toVar(), W = vec3(0.0).toVar(), O = vec3(0.0).toVar();
  If(G[7].x.greaterThan(0.5), () => {
    S.assign(catrom(sIn, b, N)); W.assign(catrom(wIn, b, N).rgb.sub(checker(wIn, b, N))); O.assign(catrom(oIn, b, N).rgb.sub(checker(oIn, b, N)));
  }).Else(() => { S.assign(sIn(b)); W.assign(wIn(b).rgb); O.assign(oIn(b).rgb); });
  // The four channels as separate variables: TSL can't assign to one component of a vector.
  const Sr = S.r.toVar(), Sg = S.g.toVar(), Sb = S.b.toVar(), Sa = S.a.toVar();

  // Each dye lives in one liquid. Carry its colour a little past the edge, so a moving edge uncovers its own dye.
  const oo = vec4(0.0).toVar(), ww = vec4(0.0).toVar(), lap = vec3(0.0).toVar(); const pc = clamp(Sr, 0.0, 1.0).toConst();
  for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const p2 = b.add(vec2(ox * 2 / N, oy * 2 / N)).toConst(); const a = sIn(p2).r.toConst(); const wk = wIn(p2).rgb.toConst();
    oo.addAssign(vec4(oIn(p2).rgb, 1.0).mul(a.mul(a)));
    ww.addAssign(vec4(wk, 1.0).mul(a.oneMinus().mul(a.oneMinus())));
    lap.addAssign(wk.sub(W).mul(clamp(a.oneMinus().mul(pc.oneMinus()), 0.0, 1.0)));
  }
  // Dye diffuses, slowly, through the water and never into the oil: about three texels in ten seconds at the top detail.
  W.addAssign(lap.mul(min(0.2, dt.mul(2e-6 * N * N / 4))));
  If(oo.a.greaterThan(0.02), () => { O.assign(mix(O, oo.rgb.div(oo.a), pc.oneMinus().mul(0.7))); });
  If(ww.a.greaterThan(0.02), () => { W.assign(mix(W, ww.rgb.div(ww.a), pc.mul(0.7))); });
  W.assign(clamp(W, vec3(0.0), vec3(64.0))); O.assign(clamp(O, vec3(0.0), vec3(14.0)));   // concentrated dye is near black

  // Film thickness answers only to alcohol and poured volume: the glass gap is handled analytically.
  const s = ustar(uv).w.sub(squeeze(q, G[3], G[4], G[5].x, U.spk(0), coneT(uv).r)).toConst();
  Sb.assign(clamp(Sb.mul(exp(s.negate().mul(dt).mul(0.8))), 0.12, 2.6)); Sb.addAssign(Sb.oneMinus().mul(exp(dt.mul(-0.55)).oneMinus()));
  // Alcohol on the surface spreads and is gone within a second or so. Most of it dissolves into the water underneath
  // (very little into oil) and stays there, slack and local, for tens of seconds: S.a. Lamp heat drives it off sooner.
  const gone = Sg.mul(exp(dt.negate().mul(G[5].z)).oneMinus()).toConst(); Sg.subAssign(gone);
  Sa.assign(min(1.5, Sa.mul(exp(dt.negate().mul(U.bn().y))).add(gone.mul(2.6).mul(pc.mul(0.7).oneMinus()))));
  W.assign(mix(G[6].rgb, W, exp(dt.negate().mul(G[5].w))));

  Loop(int(G[7].y), ({ i: k }) => {
    const P = consts(U.pour(k)); const r = P.b.x, amt = P.b.z, sd = P.b.w, col = P.c.rgb; const ty = int(P.b.y.add(0.5)).toConst();
    const dd = seg(uv, P.a.xy, P.a.zw).toConst(); If(dd.greaterThan(r.mul(2.2)), () => { Continue(); });
    const nz = noise3(vec3(uv.div(r).mul(1.3), sd)).add(noise3(vec3(uv.div(r).mul(3.1), sd.add(4.0))).mul(0.5)).toConst();
    const edge = dd.div(r).add(nz.mul(0.38)).toConst();
    If(ty.equal(0), () => { const m = amt.mul(smoothstep(0.25, 1.15, edge).oneMinus()).toConst(); W.assign(mix(W, col, m)); O.assign(mix(O, col, m.mul(0.6))); })
      .ElseIf(ty.equal(1), () => { const m = smoothstep(0.86, 1.0, edge).oneMinus().toConst(); Sr.assign(mix(Sr, 1.0, m)); O.assign(mix(O, col, m.mul(amt))); })
      .ElseIf(ty.equal(2), () => { const m = amt.mul(smoothstep(0.2, 1.1, edge).oneMinus()); Sg.assign(max(Sg, m.mul(nz.add(0.75)))); })
      .ElseIf(ty.equal(3), () => {   // water pushes oil aside cleanly: half-mixed oil decomposes into grit
        const m = smoothstep(0.86, 1.0, edge).oneMinus().toConst(); Sr.assign(mix(Sr, 0.0, m)); W.assign(mix(W, col, m.mul(amt))); Sa.mulAssign(m.mul(0.6).oneMinus());
      })
      .ElseIf(ty.equal(5), () => {   // mist: clear water drops, denser toward the middle. On oil each sinks in as a bead; on
        // water it lands as a spot of clear water that the dye then closes over
        const sc = float(1.0).div(max(r.div(3.0), 48.0 / N)).toConst(); const D = droplet(uv.mul(sc), sd, 0.45).toConst(); const c2 = D.xy.div(sc).toConst();
        If(D.w.greaterThan(0.0).and(length(c2.sub(P.a.zw)).lessThan(r.mul(hash1(c2.mul(311.0).add(sd)).mul(0.65).add(0.35)))), () => {
          If(sIn(c2).r.greaterThan(0.6), () => { Sr.assign(min(Sr, D.w.oneMinus())); W.assign(mix(W, vec3(0.0), D.w)); })
            .Else(() => { W.assign(mix(W, vec3(0.0), D.w.mul(0.8))); Sa.mulAssign(D.w.mul(0.3).oneMinus()); });
        });
      })
      .Else(() => {   // the larger spatter drops: each decides once, oil in open water or a bubble deep inside oil
        // Drop cells at least 56 texels wide, so the smallest grid drop is ~9 texels: what the edge sharpener leaves alone.
        const sc = float(1.0).div(max(r.div(2.2), 56.0 / N)).toConst(); const D = droplet(uv.mul(sc), sd, 0.45).toConst();
        const c2 = D.xy.div(sc).toConst(); const w = D.z.div(sc).mul(1.7).toConst();
        If(D.w.greaterThan(0.0).and(seg(c2, P.a.xy, P.a.zw).lessThan(r)), () => {
          const a0 = sIn(c2).r.toConst(); let lo = a0, hi = a0;
          for (let j = 0; j < 8; j++) { const t = j * 0.7854; const a = sIn(c2.add(w.mul(vec2(Math.cos(t), Math.sin(t))))).r.toConst(); lo = min(lo, a); hi = max(hi, a); }
          lo = lo.toConst(); hi = hi.toConst();
          If(hi.lessThan(0.2), () => { Sr.assign(max(Sr, D.w)); O.assign(mix(O, col, smoothstep(0.0, 0.2, D.w))); })
            .ElseIf(lo.greaterThan(0.8), () => { Sr.assign(min(Sr, D.w.oneMinus())); });
        });
      });
  });
  // Drops of dye: each bloom adds what its front passed over since the last frame (see LL.DROP in show.js).
  Loop(int(U.bn().x), ({ i: k }) => {
    const B = consts(U.bloom(k)); const cc = B.a.xy; const z = uv.sub(cc).toConst(); const r = length(z).toConst(); const Rm = B.b.x;
    If(r.greaterThan(max(B.a.w, Rm).mul(1.6).add(4.0 / N)), () => { Continue(); });
    If(B.d.x.greaterThan(0.0), () => {   // landing on oil, the drop sinks into it: a round pool of dyed water, dark all through
      // Never smaller than the edge sharpener keeps (it melts anything curved tighter than ~5 texels), or a small drop
      // and all its dye would melt away. Near an edge the pool simply joins the water beside it.
      const bead = max(B.d.x, 8.0 / N);
      If(sIn(cc).r.greaterThan(0.5), () => { const m = smoothstep(0.86, 1.0, r.div(bead)).oneMinus().toConst(); Sr.assign(mix(Sr, 0.0, m)); W.assign(mix(W, B.c.rgb.mul(B.b.y), m)); });
    });
    const rho0 = r.div(Rm).toConst(); const re = r.div(lobes(B, z.div(max(r, 1e-6)), rho0)).toConst(); const w = max(2.0 / N, Rm.mul(0.1)).toConst();
    const s1 = smoothstep(B.a.w.sub(w), B.a.w, re).oneMinus(); const s0 = select(B.a.z.greaterThan(0.0), smoothstep(B.a.z.sub(w), B.a.z, re).oneMinus(), 0.0);
    const ds = s1.sub(s0).toConst(); If(ds.lessThanEqual(0.0), () => { Continue(); });
    // Dye spreads through water only: not across oil lying between the drop and here.
    let block = Sr;
    for (let j = 1; j < 5; j++) block = max(block, sIn(mix(cc, uv, j * 0.2)).r);
    W.addAssign(B.c.rgb.mul(bloomDye(B, re.div(Rm), uv)).mul(ds).mul(smoothstep(0.45, 0.7, block).oneMinus()));
  });
  W.assign(min(W, vec3(64.0)));
  textureStore(d.S2, id, vec4(Sr, Sg, Sb, Sa)); textureStore(d.W[1 - c], id, vec4(W, 1.0)); textureStore(d.O[1 - c], id, vec4(O, 1.0));
}, d.nd);

/* ---------- sharpen: conservative Allen-Cahn, two iterations fused in one dispatch ---------- */
// A 20x20 tile with a 2-texel halo sits in shared memory; the first pass fills 18x18, the second writes the 16x16 middle.
// s: the same difference one row either side, so the edge direction has no grid bias and small drops stay round
const flux = Fn(([a, b, t, s]) => {
  const d = b.sub(a).toConst(); const g = vec2(d.mul(0.5).add(s.mul(0.25)), t.mul(0.25)).toConst(); const m = a.add(b).mul(0.5).toConst();
  return d.mul(1.05).sub(m.mul(m.oneMinus()).mul(g.x).div(length(g).add(0.008)));
}, { a: 'float', b: 'float', t: 'float', s: 'float', return: 'float' });
// .14 and .09 are a pair: on a one-texel checkerboard they must remove less than 100% together, or it flips forever.
const cellAC = Fn(([c, L, Rr, D, Up, ld, rd, lu, ru, bias]) => {
  const sum = flux(c.r, Rr.r, Up.r.add(ru).sub(D.r).sub(rd), ru.sub(Up.r).add(rd).sub(D.r)).add(flux(c.r, L.r, Up.r.add(lu).sub(D.r).sub(ld), lu.sub(Up.r).add(ld).sub(D.r)))
    .add(flux(c.r, Up.r, Rr.r.add(ru).sub(L.r).sub(lu), ru.sub(Rr.r).add(lu).sub(L.r))).add(flux(c.r, D.r, Rr.r.add(rd).sub(L.r).sub(ld), rd.sub(Rr.r).add(ld).sub(L.r)));
  const ph = c.r.add(sum.mul(0.14)).toVar();
  // No double-well here: added to this flux it becomes plain Allen-Cahn, which moves every edge by its curvature and
  // dissolves small drops in seconds. The flux alone conserves oil exactly. The oil-level bias acts on big pools only.
  ph.addAssign(ph.mul(ph.oneMinus()).mul(bias));
  // Curvature flow melts what a pinched film leaves behind, and the teeth that grow along a sheared edge: anything
  // curved tighter than about five texels. Measured on the edge band only.
  const g = vec2(Rr.r.sub(L.r).mul(2.0).add(rd).add(ru).sub(ld).sub(lu), Up.r.sub(D.r).mul(2.0).add(lu).add(ru).sub(ld).sub(rd)).mul(0.125).toConst();
  const g2 = dot(g, g).add(2e-4).toConst();
  const xx = Rr.r.add(L.r).sub(c.r.mul(2.0)).toConst(), yy = Up.r.add(D.r).sub(c.r.mul(2.0)).toConst(), xy = ru.add(ld).sub(lu).sub(rd).mul(0.25).toConst();
  const tang = xx.add(yy).sub(g.x.mul(g.x).mul(xx).add(g.x.mul(g.y).mul(xy).mul(2.0)).add(g.y.mul(g.y).mul(yy)).div(g2)).toConst();
  ph.addAssign(tang.mul(0.09).mul(smoothstep(0.18, 0.34, abs(tang).div(sqrt(g2)))).mul(smoothstep(0.12, 0.2, c.r.mul(c.r.oneMinus()))));
  const lap = L.add(Rr).add(D).add(Up).sub(c.mul(4.0)).toConst();
  return vec4(clamp(ph, 0.0, 1.0), max(0.0, c.g.add(lap.g.mul(0.2))), c.b.add(lap.b.mul(0.12)), max(0.0, c.a.add(lap.a.mul(0.05))));   // a: dissolved alcohol, spreading slowly
}, { c: 'vec4', L: 'vec4', Rr: 'vec4', D: 'vec4', Up: 'vec4', ld: 'float', rd: 'float', lu: 'float', ru: 'float', bias: 'float', return: 'vec4' });

export const sharpen = (d) => Fn(() => {
  const n = d.nd, U = d.U, sIn = tex(d.S2), C = tex(d.C);
  const t0 = workgroupArray('vec4', 400), t1 = workgroupArray('vec4', 400);
  const li = int(invocationLocalIndex).toConst(); const o = ivec2(workgroupId.xy).mul(16).sub(2).toConst();
  const fetch = (p) => sIn.load(clamp(p, ivec2(0), ivec2(n - 1)));
  // The oil-level correction moves big pools only: droplets would vanish under it. A drain (a strong negative bias) takes everything.
  const bias0 = U.g(6).w.toConst();
  const biasAt = (p) => select(bias0.lessThan(-0.1), bias0, bias0.mul(smoothstep(0.3, 0.8, C(vec2(p).add(0.5).div(n)).r)));
  for (const off of [0, 256]) { const k = li.add(off).toConst(); If(k.lessThan(400), () => { t0.element(k).assign(fetch(o.add(ivec2(k.mod(20), k.div(20))))); }); }
  workgroupBarrier();
  const step = (T, j, p) => cellAC(T.element(j), T.element(j.sub(1)), T.element(j.add(1)), T.element(j.sub(20)), T.element(j.add(20)),
    T.element(j.sub(21)).r, T.element(j.sub(19)).r, T.element(j.add(19)).r, T.element(j.add(21)).r, biasAt(p));
  for (const off of [0, 256]) {
    const k = li.add(off).toConst();
    If(k.lessThan(324), () => {
      const x = k.mod(18).add(1).toConst(), y = k.div(18).add(1).toConst(); const j = y.mul(20).add(x).toConst();
      t1.element(j).assign(step(t0, j, o.add(ivec2(x, y))));
    });
  }
  workgroupBarrier();
  const x = int(localId.x).add(2), y = int(localId.y).add(2); const j = y.mul(20).add(x).toConst(); const p = o.add(ivec2(x, y)).toConst();
  If(p.x.greaterThanEqual(n).or(p.y.greaterThanEqual(n)), () => { Return(); });
  textureStore(d.S, p, step(t1, j, p));
})().compute([d.nd / 16, d.nd / 16, 1], [16, 16, 1]);

/* ---------- particles: droplets too small for the grid ---------- */
// Surface tension keeps a real small drop round however the liquid around it shears, and a grid this coarse can't resolve
// that, so these are rigid circles that ride the flow. They last until they touch their own liquid, which absorbs them,
// and the glass wall turns them back. Up to 256 per spray.
// A: pos xy, radius, kind (0 oil droplet, 1 water bubble, -1 free)   B: dye rgb, dissolve rate
// Q: g (dt, capacity, sprays, time), then per spray a (xy, radius, count) b (dye, kind) c (seed, r min, r max, dye from oil) d (dissolve rate)
export const spawn = (d, c) => Fn(() => {
  const Q = d.Q, sTex = tex(d.S), oTex = tex(d.O[c]); const w = workgroupId.x, li = float(invocationLocalIndex).toConst();
  If(float(w).greaterThanEqual(Q.element(0).z), () => { Return(); });
  const base = int(w).mul(4).add(1).toConst(); const s = { a: Q.element(base).toConst(), b: Q.element(base.add(1)).toConst(), c: Q.element(base.add(2)).toConst(), d: Q.element(base.add(3)).toConst() };
  If(li.greaterThanEqual(s.a.w), () => { Return(); });
  const h = hash2(vec2(li.mul(1.37).add(s.c.x), s.c.x.mul(3.1).add(li.mul(0.173)))).toConst(); const h2 = hash2(h.mul(91.7).add(3.3)).toConst();
  const ang = h.x.mul(2 * PI).toConst(); const pos = s.a.xy.add(vec2(cos(ang), sin(ang)).mul(sqrt(h.y)).mul(s.a.z)).toConst();
  If(isSolid(pos), () => { Return(); });
  const ph = sTex(pos).r.toConst(), kind = s.b.w;
  If(kind.lessThan(0.5).and(ph.greaterThan(0.3)).or(kind.greaterThan(0.5).and(ph.lessThan(0.7))), () => { Return(); });
  const col = s.b.rgb.toVar(); If(s.c.w.greaterThan(0.5), () => { col.assign(oTex(pos).rgb.mul(h2.y.mul(0.5).add(0.8))); });
  const slot = atomicAdd(d.counter.element(0), uint(1)).mod(uint(MAXP)).toConst();
  // Each drop dissolves at its own pace around the spray's rate, so a cloud thins out instead of vanishing at once.
  const rate = s.d.x.mul(mix(0.5, 1.6, hash1(h2.mul(37.1).add(0.7))));
  d.partA.element(slot).assign(vec4(pos, mix(s.c.y, s.c.z, h2.x.mul(h2.x).mul(h2.x)), kind));
  d.partB.element(slot).assign(vec4(col, rate));
})().compute([8, 1, 1], [256, 1, 1]);

export const advance = (d) => Fn(() => {
  const vel = tex(d.vel), sTex = tex(d.S), i = globalId.x;
  If(i.greaterThanEqual(MAXP), () => { Return(); });
  const A = d.partA.element(i).toConst(); If(A.w.lessThan(0.0), () => { Return(); });
  const dt = d.Q.element(0).x.toConst(); const rate = d.partB.element(i).w.toConst();
  const v0 = vel(A.xy).xy.toConst(); const pos = A.xy.add(dt.mul(vel(A.xy.add(dt.mul(0.5).mul(v0))).xy)).toVar();
  const q = pos.sub(0.5).toConst(); const lim = A.z.negate().add(R - 0.002).toConst();
  If(length(q).greaterThan(lim), () => { pos.assign(q.mul(lim).div(length(q)).add(0.5)); });
  // A drop merges the moment its rim touches its own liquid: look at the centre and four points on the rim.
  const c0 = sTex(pos).r.toConst(); let hi = c0, lo = c0;
  for (let j = 0; j < 4; j++) { const a = j * 1.5708 + 0.785; const v = sTex(pos.add(vec2(Math.cos(a), Math.sin(a)).mul(A.z.add(0.0007)))).r.toConst(); hi = max(hi, v); lo = min(lo, v); }
  const kind = A.w.toVar();
  If(kind.lessThan(0.5).and(hi.greaterThan(0.5)).or(kind.greaterThan(0.5).and(lo.lessThan(0.5))), () => { kind.assign(-1.0); });
  const r = A.z.mul(exp(rate.negate().mul(dt))).toConst(); If(r.lessThan(RMIN), () => { kind.assign(-1.0); });
  d.partA.element(i).assign(vec4(pos, r, kind));
})().compute([MAXP / 256, 1, 1], [256, 1, 1]);
