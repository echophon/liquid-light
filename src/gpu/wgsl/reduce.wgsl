// Sums on the GPU: oil inside a dish (mode 0) or picture brightness (mode 1), into fixed-point atomics.
@group(0) @binding(0) var<uniform> P: vec4f;   // mode, slot, scale
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> sums: array<atomic<u32>>;
var<workgroup> acc: array<f32, 256>;
@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) li: u32) {
  let sz = textureDimensions(src); var v = 0.0;
  if (id.x < sz.x && id.y < sz.y) {
    let t = textureLoad(src, id.xy, 0);
    if (P.x < 0.5) { if (!isSolid((vec2f(id.xy) + 0.5) / vec2f(sz))) { v = clamp(t.r, 0.0, 1.0); } } else { v = max(t.r, max(t.g, t.b)); }
  }
  acc[li] = v; workgroupBarrier();
  for (var s = 128u; s > 0u; s >>= 1u) { if (li < s) { acc[li] += acc[li + s]; } workgroupBarrier(); }
  if (li == 0u) { atomicAdd(&sums[u32(P.y)], u32(acc[0] * P.z)); }
}
