// Cellophane in the heat, one step: it cooks where the glass under it is hot, and what the heat does to it stays.
// w: how cooked it is here, 0 fresh to 1 done (the ridges are deepest: see sheetGap in common.wgsl). And as it cooks it
// warps: its ridges bend out of line, each patch by its own amount (a slow noise), so the channels wander further from
// their first course the longer the slide stays hot, and the hottest places wander most.
@group(0) @binding(0) var<uniform> P: vec4f;   // how fast it cooks at full heat (times dt), how far a ridge bends (radians, all cooked), seed
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var hTex: texture_2d<f32>;
@group(0) @binding(4) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = textureDimensions(dst).x; if (id.x >= n || id.y >= n) { return; }
  let uv = (vec2f(id.xy) + 0.5) / f32(n); let t = textureLoad(src, id.xy, 0);
  let T = textureSampleLevel(hTex, samp, uv, 0.0).r;
  let dw = P.x * smoothstep(0.55, 1.3, T) * (1.0 - t.w);
  // Which way, and how far, this patch bends: -1..1, slow across the sheet.
  let nb = 2.0 * fbm(vec3f(uv * 2.2, P.z + 11.3)) - 1.0;
  let a = P.y * dw * nb; let ca = cos(a); let sa = sin(a);
  textureStore(dst, id.xy, vec4f(t.x * ca + t.y * sa, t.y * ca - t.x * sa, t.z, min(1.0, t.w + dw)));
}
