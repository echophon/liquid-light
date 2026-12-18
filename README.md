# Liquid light

A real-time liquid light show: dyed water, oil and isopropyl alcohol between three nested clock glasses on
spinning platters, lit from below and filmed from above. No dependencies, no build step.

```sh
npm start          # then open http://localhost:5173
```

It runs on WebGPU compute shaders where the browser has them (Chrome, Edge, Safari 26+), and falls back to
WebGL 2 elsewhere. Add `?gl` to the address to force the WebGL engine.

| File | What it holds |
| --- | --- |
| `serve.mjs` | The local server (Node, no packages) |
| `src/main.js` | Picks the engine |
| `src/gpu/engine.js` | WebGPU: resources, the per-dish step, rendering, GPU sums, quality tiers |
| `src/gpu/wgsl/*.wgsl` | The WebGPU kernels; each is compiled with `common.wgsl` in front |
| `src/gl/` | The WebGL 2 engine and its GLSL |
| `src/show.js` | Dyes, recipes, the glass, the speaker, autopilot, audio |
| `src/ui.js` | Tray, controls, pointers, keyboard, frame loop |

## How each dish is simulated, every frame (WebGPU)

1. **Forces** (`forces.wgsl`): self-advection, viscosity, surface tension, lamp-heat convection, tilt, the
   platter's inertia. Drag from the glass grows as 1/gap² and is higher in oil, which is thicker than water.
2. **Pressure** (`rhs`, `mg_*`, `project`): a Hele-Shaw (Darcy) solve, `div(c grad p) = div(A u*) - s`,
   with `c` the local mobility. Two multigrid V-cycles: red-black Gauss-Seidel smoothing, one-workgroup bottom
   solve in shared memory. Where mobility jumps (water pushing into oil when the glass lifts) the solve
   produces viscous fingering by itself.
3. **Transport**: oil fraction, alcohol, film and two dye sets on one Catmull-Rom lookup.
4. **Sharpen**: conservative Allen-Cahn, two iterations fused in one dispatch over a shared-memory tile.
5. **Particles**: drops too small for the grid are rigid circles that ride the flow. A drop merges the moment its rim
   touches its own liquid, and each one slowly dissolves into the film: alcohol's beads within seconds, spatter over a
   minute or so. Below a minimum size it is gone.

Light is then traced back from the lens to the lamp, one dish at a time (`composite.wgsl`). First the lower dish is lit
by the lamp. Then the middle dish is drawn over that picture, and the upper dish over that. Each pass bends its lookup
into the picture beneath it, so the dishes refract one another. Doing it in layers also keeps each pass within the 16
textures a shader may read. Dyes absorb (Beer-Lambert, scaled by the local gap), oil refracts with slight dispersion,
and steep surfaces throw light out of the lens. Curved glass makes the liquid thicker toward the rim, which acts as a
weak diverging lens: a deeper glass shows the dishes beneath it smaller.

The dishes are sized .87, .935 and 1. The middle one is partly out of focus, so it runs one detail level coarser,
which saves memory: a dish at Ultra holds about 230 MB of textures.

## The glass and the speaker

Each clock glass is a rigid curved lid on a squeeze film: gap `g(q) = h + curve·|q|² + a·q`, with `curve` set per glass
under **Glass curvature** (0 to 6; the default is 3). A glass rests in the liquid of the dish below, so pressing the
top one presses the middle and, less, the bottom. The squeeze tool is a hand on a glass's rim, as a performer squeezes. Press anywhere and the hand takes the nearest
point of the chosen glass's edge. Holding pushes that edge down: the glass tips, pivoting near the far edge, and the
pinch walks out from the middle toward your hand. The dish tips with it, and so does whatever rests on it, so its
liquids run downhill. Drag toward the middle to press harder, or outward to lift the edge. Move around the rim to roll
the glass; hold still and the turning dish feeds its rim under your hand. Two pointers on opposite edges squeeze
evenly. Closing the gap pushes liquid out everywhere at once (`s = -(ḣ + ȧ·q)/g`), fastest where the glasses are
closest. The film resists as its thinnest point does, so a press lands fast and the glass settles back slowly once
you let go. The autopilot makes the same moves: presses, rolls, the odd lift, and now and then both hands at once.
Constants: `LL.GLASS` in `src/show.js`.

The music drives a speaker under the platter, not a beat clock. The bass (low-passed, its level from the last 5 ms)
pushes the cone, and the cone shakes the glass in one of a drum's standing waves, `J_m(z·r/R)·cos(m(θ-ψ))`, with the
rim still. The bass note picks the shape: low notes pump the middle, higher ones rock the dish or ring it. That shape
joins the gap, so each kick moves the whole dish at once (`s` gains `-ȧ·shape/g`). The shape is fixed to the speaker,
so the turning dishes sweep across it. Loud bass also raises Faraday ripples, which bend the projected light. With no
music the speaker is silent and the dishes are left alone. The shape is drawn once a frame into a 128² texture per dish
(`cone.wgsl`), and everything else samples it. Constants: `LL.SPEAKER`.

Measured: the cone's fastest push lands about one frame after a kick in the music is heard. The analyser hears audio before the speakers play it, so what it hears is held back by the output latency.
**Delay** adds to that (for Bluetooth speakers, say).

## Things that look like tuning knobs but aren't

- **The phase field is stored in 32-bit floats** (`float32-filterable`). In half floats the sharpener's tiny
  moves round away near pure oil but not near pure water, and drops leak away.
- **No double-well term in the sharpener.** Added to that flux it is plain Allen-Cahn, which moves every edge
  by its curvature and dissolves small drops in seconds.
- **Curvature flow is limited to the edge band and to tight curvature** (radius under about five texels). Inside a
  drop every level set is a small circle, whatever the drop's size, so the band matters. Any looser and drops melt;
  any tighter and the teeth a sheared edge grows survive, as combs along the edges. To match, poured drops start at
  nine texels, and anything smaller is a particle.
- **Beyond the rim is a reservoir, not a wall.** Every cell is in the pressure solve (5× more mobile outside),
  so every multigrid level solves the same square problem, and squeezed liquid comes back when the glass lifts.
- In the sharpener, `.14` (flux) and `.09` (curvature) are a pair. Raise either and one-texel stripes return.
