// The slide's temperature, one step. The lamp lights the gate (the mount shades the rest), brightest in the middle; the
// glass takes a little of that light as heat, and dyed liquid much more. The glass carries heat sideways (it is far
// thicker than the liquid, so the liquid is as warm as the glass under it), and the projector's fan cools it all.
// Water that reaches its boiling point turns heat into steam instead of getting hotter. Kept in 32-bit floats: a
// frame's warming is smaller than a half float can add.
@group(0) @binding(0) var<uniform> Q: Heat;
@group(0) @binding(1) var hIn: texture_2d<f32>;
@group(0) @binding(2) var a0: texture_2d<f32>;
@group(0) @binding(3) var a1: texture_2d<f32>;
@group(0) @binding(4) var a2: texture_2d<f32>;
@group(0) @binding(5) var hOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(6) var hView: texture_storage_2d<rgba16float, write>;
fn T(i: vec2i) -> f32 { return textureLoad(hIn, clamp(i, vec2i(0), vec2i(i32(HN) - 1)), 0).r; }
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = i32(HN); let i = vec2i(id.xy); if (i.x >= n || i.y >= n) { return; }
  let uv = (vec2f(id.xy) + 0.5) / HN; let q = uv - 0.5; let c = T(i);
  let lap = (T(i + vec2i(1, 0)) + T(i - vec2i(1, 0)) + T(i + vec2i(0, 1)) + T(i - vec2i(0, 1)) - 4.0 * c) * HN * HN;
  let win = Q.b.zw; let edge = select(min(win.x - abs(q.x), win.y - abs(q.y)), win.x - length(q), Q.d.x > 0.5);
  let ql = q - Q.d.zw;   // the lamp's hot spot, off the middle (and, the slide turning, going round it)
  let lit = smoothstep(-0.008, 0.008, edge) * mix(1.0, 0.6 + 0.8 * exp(-dot(ql, ql) / 0.035), Q.c.z);
  var absorbed = Q.b.y; var water = 0.0; var alc = 0.0; let L = i32(Q.b.x);
  if (L > 0) { let A = textureLoad(a0, i, 0); absorbed += A.r; water = max(water, A.g); alc = max(alc, A.b); }
  if (L > 1) { let A = textureLoad(a1, i, 0); absorbed += A.r; water = max(water, A.g); alc = max(alc, A.b); }
  if (L > 2) { let A = textureLoad(a2, i, 0); absorbed += A.r; water = max(water, A.g); alc = max(alc, A.b); }
  // Boiling water turns heat into steam instead of getting hotter: a pull back toward 1 where there is water. The water
  // itself stays at 100 degrees, but the glass under it (far thicker, and soaking up the lamp) runs hotter the harder
  // it is heated, and the hotter it runs the harder the water on it boils (over d.y past it, all out). So a slide keeps
  // getting livelier for as long as the glass is still warming, a minute or two, and dark dye boils hardest.
  let wet = min(1.0, water * 1.5); let over = max(0.0, c - 1.0);
  // Alcohol does the same at its own, lower boiling point, for as long as it lasts: the glass waits at 78 degrees while
  // it boils off, then climbs on toward water's.
  let aw = min(1.0, alc * 2.5); let aover = max(0.0, c - Q.c.w);
  let boil = max(smoothstep(0.0, Q.d.y, over) * wet, smoothstep(0.0, 0.06, aover) * aw);
  var dT = Q.a.y * lit * absorbed - Q.a.z * c + Q.a.w * lap - Q.c.x * (over * wet + aover * aw);
  for (var k = 0; k < i32(Q.c.y); k++) { let t = Q.touch[k]; let z = uv - t.xy; dT += t.w * exp(-dot(z, z) / (t.z * t.z)); }
  let Tn = clamp(c + Q.a.x * dT, -0.6, 1.6);   // a hot tip held to it takes the glass to 150 degrees, no further
  // Steam condenses on liquid that isn't boiling: readily below 90 degrees, less on glass past boiling, and least (but
  // still) where it boils hard. So bubbles swell only where the glass is hottest and shrink where it is less hot: they
  // churn the colour rather than only swelling. On glass well past boiling none condenses at all (steam there is
  // hotter than water can be), and liquid well below boiling (a cold tip held to the glass) collapses them fast: up to
  // four times as fast as at 90 degrees.
  let cb = (1.0 - 0.3 * max(smoothstep(0.75, 1.0, Tn) * (0.5 + 0.5 * boil), boil)) * (1.0 - smoothstep(1.0, 1.3, Tn));
  let o = vec4f(Tn, boil, cb * (1.0 + 3.0 * smoothstep(0.75, 0.2, Tn)), dT);
  textureStore(hOut, i, o); textureStore(hView, i, o);
}
