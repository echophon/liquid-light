# Liquid light, on three.js TSL

A copy of the light show whose engine is written in three.js TSL (the Three Shading Language) instead of hand-written
WGSL. It runs the same simulation and the same light path, and it keeps the engine interface that `show.js` and `ui.js`
use, so those (and `paper.js`, `style.css`) are unchanged copies. It saves its settings and picture under its own keys.

```sh
npm install        # once: three.js 0.187, loaded by the page through an import map (still no build step)
npm start          # then open http://localhost:5173/tsl/
```

WebGPU only. The solver needs storage textures, workgroup memory and atomics, which three's WebGL 2 backend can't
offer, so there is no fallback here; the main version at `/` keeps its own WebGL 2 engine. If the GPU resets twice in a
minute, this copy sends you to that one.

| File | What it holds |
| --- | --- |
| `src/engine.js` | `WebGPURenderer`, the dishes, the per-frame dispatch lists, the composite chain, GPU sums, tiers |
| `src/kernels/common.js` | `common.wgsl`: noise, droplets, B-spline lookups, the glass, the speaker's drum modes, blooms |
| `src/kernels/sim.js` | seed, cone, coarse, forces, rhs, multigrid (smooth, restrict, prolong, bottom), project, transport, sharpen, particles |
| `src/kernels/optics.js` | compose, blur, lens, composite, bright, reduce, and the drop and finish materials |

## Checked against the WGSL engine

Both engines were seeded identically and stepped without the frame loop, then their textures were read back and
compared. From one seed, with every input at once (dye, oil, alcohol, water, mist, spatter, stir, press, a squeezed and
tipped glass, spin, a dye bloom and a particle spray), the phase, dye and velocity fields agree to float rounding:
about 1e-7 after a step and 1e-4 after 40 at Ultra. Over 600 steps of stirring or spinning they stay together (the
same oil level, edge bands within 0.03%). Rendered frames, with one dish, three, and a picture on the lamp, differ by
0.02 of 255 on average. Speed is the same: about 4.4 ms a frame at Ultra on an Apple M-series GPU, against 4.2 for the
WGSL engine; three adds about 0.2 ms of CPU a frame.

## How the WGSL maps to TSL

- **One node per kernel and size.** Each builder bakes a dish's grid sizes in as constants and returns a
  `Fn(...)().compute([groups x, groups y, 1], [8, 8, 1])` node. A quality change rebuilds them. A ping-ponged texture
  gets one node per direction (`transport[0]`, `transport[1]`), since a node is bound to its textures.
- **A frame is a list.** `E.step` appends every dispatch of every dish to one array and calls `renderer.compute(list)`
  once, which three records as a single compute pass, as the WGSL engine does.
- **Parameters live in storage buffers** (`StorageBufferAttribute` + `needsUpdate`): one upload per frame, shared by
  every kernel. The layouts are the WGSL structs', float for float, so `pack()` is unchanged.
- **`let` is `.toConst()`.** TSL builds expressions lazily. A value read from a variable that is later `.assign()`ed has to
  be pinned with `.toConst()`, or it would read the new value. Every WGSL `let` became one.
- **One base node per texture.** Each `texture(t)` call is its own binding. A kernel takes `tex(t)` once and samples it with
  `.sample(uv).level(0)` / `.load(ivec2)`, which share it; composite reads ten textures in sixteen places.
- **Constant loops unroll in JS.** The tension stencil's 16 + 9 taps, the sharpener's two tile passes, the tree
  reduction, the octaves of fbm: plain JS loops that emit straight-line code. Loops over runtime counts (pours, blooms,
  stirs, presses) are TSL `Loop`s with `Continue()`.
- **Pure maths are layout functions** (`Fn(fn, { p: 'vec3', return: 'float' })`), emitted once as WGSL functions.
  Helpers that sample a texture are plain JS functions that inline, as a layout `Fn` can't take a texture.
- **`select` swaps its arguments.** WGSL is `select(false, true, cond)`, TSL is `select(cond, true, false)`.
- **Drops are two draws** of one instanced quad, max-blended for coverage and add-blended for dye, into half-float
  render targets. The vertex node places each quad in clip space itself.
- **The canvas.** `outputColorSpace` is linear and tone mapping off, so the finish pass's own gamma goes straight
  through. Three configures the canvas on its first draw; the engine then reconfigures it as `display-p3`, as the WGSL
  engine does.
- **Workgroup arrays want node indices**: `acc.element(uint(0))`, not `acc.element(0)` (three 0.187).
