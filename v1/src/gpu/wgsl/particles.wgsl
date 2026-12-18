// Droplets too small for the grid live as particles. Surface tension keeps a real small drop round however the liquid
// around it shears, and a grid this coarse can't resolve that, so these are rigid circles that ride the flow. They last
// until they touch their own liquid, which absorbs them, and the glass wall turns them back. Up to 256 per spray.
struct Part { pos: vec2f, r: f32, kind: f32, col: vec4f }          // kind: 0 oil droplet, 1 water bubble, -1 free; col.w: dissolve rate
struct Spray { a: vec4f, b: vec4f, c: vec4f, d: vec4f }             // a: xy, radius, count  b: dye, kind  c: seed, r min, r max (uv), take dye from oil  d: dissolve rate
struct PU { g: vec4f, sp: array<Spray, 8> }
// Below this radius a drop has dissolved into the film. Drops fade out on the way down rather than popping.
const RMIN: f32 = 0.0006;                         // g: dt, capacity, sprays, time
@group(0) @binding(0) var<uniform> Q: PU;
@group(0) @binding(1) var<storage, read_write> parts: array<Part>;
@group(0) @binding(2) var<storage, read_write> counter: array<atomic<u32>>;
@group(0) @binding(3) var vel: texture_2d<f32>;
@group(0) @binding(4) var sTex: texture_2d<f32>;
@group(0) @binding(5) var oTex: texture_2d<f32>;
@group(0) @binding(6) var samp: sampler;

@compute @workgroup_size(256)
fn spawn(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_index) li: u32) {
  if (w.x >= u32(Q.g.z)) { return; }
  let s = Q.sp[w.x]; if (f32(li) >= s.a.w) { return; }
  let h = hash2(vec2f(f32(li) * 1.37 + s.c.x, s.c.x * 3.1 + f32(li) * 0.173)); let h2 = hash2(h * 91.7 + 3.3);
  let ang = h.x * 2.0 * PI; let pos = s.a.xy + vec2f(cos(ang), sin(ang)) * sqrt(h.y) * s.a.z;
  if (isSolid(pos)) { return; }
  let ph = textureSampleLevel(sTex, samp, pos, 0.0).r; let kind = s.b.w;
  if ((kind < 0.5 && ph > 0.3) || (kind > 0.5 && ph < 0.7)) { return; }
  var col = s.b.rgb; if (s.c.w > 0.5) { col = textureSampleLevel(oTex, samp, pos, 0.0).rgb * (0.8 + 0.5 * h2.y); }
  let slot = atomicAdd(&counter[0], 1u) % u32(Q.g.y);
  // Each drop dissolves at its own pace around the spray's rate, so a cloud thins out instead of vanishing at once.
  let rate = s.d.x * mix(0.5, 1.6, hash1(h2 * 37.1 + 0.7));
  parts[slot] = Part(pos, mix(s.c.y, s.c.z, h2.x * h2.x * h2.x), kind, vec4f(col, rate));
}

@compute @workgroup_size(256)
fn advance(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(Q.g.y)) { return; }
  var p = parts[id.x]; if (p.kind < 0.0) { return; }
  let dt = Q.g.x; let v0 = textureSampleLevel(vel, samp, p.pos, 0.0).xy;
  p.pos += dt * textureSampleLevel(vel, samp, p.pos + 0.5 * dt * v0, 0.0).xy;
  let q = p.pos - 0.5; let lim = R - p.r - 0.002; if (length(q) > lim) { p.pos = 0.5 + q * lim / length(q); }
  // A drop merges the moment its rim touches its own liquid: look at the centre and four points on the rim.
  var hi = textureSampleLevel(sTex, samp, p.pos, 0.0).r; var lo = hi;
  for (var j = 0; j < 4; j++) {
    let a = f32(j) * 1.5708 + 0.785; let v = textureSampleLevel(sTex, samp, p.pos + (p.r + 0.0007) * vec2f(cos(a), sin(a)), 0.0).r;
    hi = max(hi, v); lo = min(lo, v);
  }
  if ((p.kind < 0.5 && hi > 0.5) || (p.kind > 0.5 && lo < 0.5)) { p.kind = -1.0; }
  p.r *= exp(-p.col.w * dt); if (p.r < RMIN) { p.kind = -1.0; }
  parts[id.x] = p;
}
