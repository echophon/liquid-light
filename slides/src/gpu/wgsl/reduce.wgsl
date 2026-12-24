// Sums on the GPU, into fixed-point atomics. Mode 0: liquid inside the window, for one layer. Mode 1: picture
// brightness. Mode 2: the glass's temperature inside the window (summed into the slot, its hottest and how hard it boils
// at most into the two after). Mode 3 and 4: how hard one layer could boil (r) and condense (g), over the whole slide.
@group(0) @binding(0) var<uniform> P: vec4f;   // mode * 16 + slot, scale, window half size
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> sums: array<atomic<u32>>;
var<workgroup> acc: array<f32, 256>;
@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) li: u32) {
  let sz = textureDimensions(src); let mode = u32(P.x) / 16u; let slot = u32(P.x) % 16u; var v = 0.0;
  if (id.x < sz.x && id.y < sz.y) {
    let t = textureLoad(src, id.xy, 0); let q = abs((vec2f(id.xy) + 0.5) / vec2f(sz) - 0.5); let inside = q.x < P.z && q.y < P.w;
    if (mode == 0u) { if (inside) { v = clamp(1.0 - t.g, 0.0, 1.0); } }
    else if (mode == 1u) { v = max(t.r, max(t.g, t.b)); }
    else if (mode == 3u) { v = max(t.r, 0.0); }
    else if (mode == 4u) { v = max(t.g, 0.0); }
    else if (inside) { v = max(t.r, 0.0); atomicMax(&sums[slot + 1u], u32(clamp(t.r, 0.0, 4.0) * 1000.0)); atomicMax(&sums[slot + 2u], u32(clamp(t.g, 0.0, 1.0) * 1000.0)); }
  }
  acc[li] = v; workgroupBarrier();
  for (var s = 128u; s > 0u; s >>= 1u) { if (li < s) { acc[li] += acc[li + s]; } workgroupBarrier(); }
  if (li == 0u) { atomicAdd(&sums[slot], u32(acc[0] * P.y)); }
}
