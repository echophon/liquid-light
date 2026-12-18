// Draw the droplet particles into two layers at grid resolution: coverage (max) and dye (added, premultiplied).
struct Part { pos: vec2f, r: f32, kind: f32, col: vec4f }
@group(0) @binding(0) var<storage, read> parts: array<Part>;
@group(0) @binding(1) var<uniform> U: Dish;
struct VO { @builtin(position) pos: vec4f, @location(0) local: vec2f, @location(1) @interpolate(flat) r: f32, @location(2) @interpolate(flat) kind: f32, @location(3) @interpolate(flat) col: vec3f }
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  var o: VO; let p = parts[ii];
  if (p.kind < 0.0) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); return o; }
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let ext = p.r + 1.5 / U.g[0].y; let local = corners[vi] * ext; let w = p.pos + local;
  o.pos = vec4f(w.x * 2.0 - 1.0, 1.0 - w.y * 2.0, 0.0, 1.0); o.local = local; o.r = p.r; o.kind = p.kind; o.col = p.col.rgb;
  return o;
}
struct FO { @location(0) cover: vec4f, @location(1) dye: vec4f }
@fragment fn fs(i: VO) -> FO {
  let c = clamp((i.r - length(i.local)) * U.g[0].y + 0.5, 0.0, 1.0) * smoothstep(0.0006, 0.0014, i.r); var o: FO;   // fades as it dissolves
  if (i.kind < 0.5) { o.cover = vec4f(c, 0.0, 0.0, 0.0); o.dye = vec4f(i.col * c, c); } else { o.cover = vec4f(0.0, c, 0.0, 0.0); o.dye = vec4f(0.0); }
  return o;
}
