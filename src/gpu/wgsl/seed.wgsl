// Fill a dish: marbled dye in both liquids, oil pools and colonies of droplets.
struct Seed { a: vec4f, w: array<vec4f, 3>, o: array<vec4f, 3> }   // a: seed, scale, oil amount
@group(0) @binding(0) var<uniform> P: Seed;
@group(0) @binding(1) var sOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var wOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var oOut: texture_storage_2d<rgba16float, write>;

fn pick(c: array<vec4f, 3>, t0: f32) -> vec4f {   // w: glow (+) or pearl (-)
  let t = clamp(t0, 0.0, 1.0) * 2.0;
  if (t < 1.0) { return mix(c[0], c[1], smoothstep(0.25, 0.75, t)); }
  return mix(c[1], c[2], smoothstep(1.25, 1.75, t));
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(sOut).x; if (id.x >= n || id.y >= n) { return; }
  let uv = (vec2f(id.xy) + 0.5) / f32(n); let sd = P.a.x; let sc = P.a.y;
  let p = vec3f((uv - 0.5) * sc, sd * 9.7);
  let w = vec2f(fbm(p + 3.1), fbm(p + vec3f(8.2, 1.3, 4.0)));
  let a = fbm(p * 0.9 + vec3f(w * 2.6, 0.0)); let b = fbm(p * 1.3 + vec3f(w.yx * 1.8, 5.0));
  var ph = smoothstep(-0.012, 0.012, b + (P.a.z - 0.5) * 0.42);
  let area = smoothstep(-0.1, 0.25, noise3(p * 1.7 + 40.0));
  ph = max(ph, droplets(uv * sc * 5.0 + w * 2.0, sd, 0.5)); ph = max(ph, area * droplets(uv * sc * 11.0 + w * 3.0, sd + 1.0, 0.7));
  ph = min(ph, 1.0 - droplets(uv * sc * 6.0 + w * 1.5, sd + 3.0, 0.4)); ph = min(ph, 1.0 - area * droplets(uv * sc * 13.0 + w * 2.0, sd + 5.0, 0.7));
  if (P.a.z <= 0.0) { ph = 0.0; }   // no oil at all: a blank plate, without the stray droplets
  textureStore(sOut, id.xy, vec4f(ph, 0.0, 1.0, 0.0));
  textureStore(wOut, id.xy, pick(P.w, 0.5 + a * 1.5) * clamp(0.95 + 3.2 * w.x, 0.2, 2.2));
  textureStore(oOut, id.xy, pick(P.o, 0.5 + noise3(p * 1.1 + 20.0) * 1.5) * clamp(1.0 + 2.4 * w.y, 0.35, 2.0));
}
