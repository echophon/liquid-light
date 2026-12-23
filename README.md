# Liquid light

A real-time liquid light show: clear water and mineral oil in a clock glass on a spinning platter, lit from below and
filmed from above, coloured a drop at a time with concentrated dye. No dependencies, no build step.

This is v2. The first version, with dyed oils, three dishes and tinted water from the start, is kept at
http://localhost:5173/v1/ (a copy in `v1/`; it saves its settings separately).

```sh
npm start          # then open http://localhost:5173
```

A copy with its engine in three.js TSL instead of hand-written WGSL is at http://localhost:5173/tsl/ (`tsl/`, see
`tsl/README.md`; run `npm install` once for three.js). It needs WebGPU.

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

**Slow machines.** Detail has six levels, Ultra to Lowest (`TIERS` in each engine): the size of the dish and of the
picture, and on the lower three fewer passes for the pressure. Automatic starts high and judges the frame time every
0.6 s or so, leaving out the worst frame so one hitch costs nothing. Far too slow, it drops several levels at once; if
that was too far it climbs back one at a time, never to a level that failed. A dish takes its memory only once it has
been on the lamp: with one dish at Ultra that is 271 MB of textures, against 665 MB for three. If the browser isn't
using the graphics card at all, the show says so, starts at Lowest and uses WebGL, which is the faster of the two there.

## How each dish is simulated, every frame (WebGPU)

1. **Forces** (`forces.wgsl`): self-advection, viscosity, surface tension, lamp-heat convection, tilt, the
   platter's inertia. Drag from the glass grows as 1/gap² and is higher in oil, which is thicker than water.
2. **Pressure** (`rhs`, `mg_*`, `project`): a Hele-Shaw (Darcy) solve, `div(c grad p) = div(A u*) - s`,
   with `c` the local mobility. Two multigrid V-cycles: red-black Gauss-Seidel smoothing, one-workgroup bottom
   solve in shared memory. Where mobility jumps (water pushing into oil when the glass lifts) the solve
   produces viscous fingering by itself.
3. **Transport**: oil fraction, alcohol, film and two dye sets on one Catmull-Rom lookup. Water dye also diffuses, slowly
   (about five texels in ten seconds at Ultra), and only between water cells, so it never leaks into oil.
   Drops of dye are added here too: see below.
4. **Sharpen**: conservative Allen-Cahn, two iterations fused in one dispatch over a shared-memory tile.
5. **Particles**: drops too small for the grid are rigid circles that ride the flow. A drop merges the moment its rim
   touches its own liquid, and each one slowly dissolves into the film: alcohol's beads within seconds, spatter over a
   minute or so. Below a minimum size it is gone.

Light is then traced back from the lens to the lamp, one dish at a time (`composite.wgsl`). With one dish, it is lit by
the lamp and seen by the camera in one pass. With more, the lower dish is lit
by the lamp. Then the middle dish is drawn over that picture, and the upper dish over that. Each pass bends its lookup
into the picture beneath it, so the dishes refract one another. Doing it in layers also keeps each pass within the 16
textures a shader may read. Dyes absorb (Beer-Lambert, scaled by the local gap), oil refracts with slight dispersion,
and steep surfaces throw light out of the lens. Curved glass makes the liquid thicker toward the rim, which acts as a
weak diverging lens: a deeper glass shows the dishes beneath it smaller.

The dishes are sized .87, .935 and 1. The middle one is partly out of focus, so it runs one detail level coarser,
which saves memory: a dish at Ultra holds about 230 MB of textures.

## Dye

The plate starts clear, under a white lamp. The colour comes from drops of concentrated, water-soluble dye (the Dye tool
is a dropper; Spatter flicks a spray of small drops) and from tinting the oil as it is poured. Dye is stored as absorbance and
shown by Beer-Lambert, so a thick dose looks nearly black (blue goes black, yellow deep red), a thinner one is
saturated, and a thin wash is pale. Overlapping dyes add their absorbance, so blue over yellow is green.

- **A drop on water** sinks and spreads across the bottom as a dense disc: a dark core, a saturated ring and a denser
  lobed front. Each frame the engine adds only the dye the front passed over since the last frame (a "bloom" in
  `LL.DROP` and `transport`), so every bit of dye is added once and the flow can carry it off meanwhile. The dye never
  crosses oil: a pixel gets nothing if oil lies between it and the drop's centre. The engines take 24 blooms a dish
  per frame; each bloom remembers the front it last painted, so one that has to wait (a held spatter throws thirty
  drops a second) paints everything it grew meanwhile when its turn comes. Fresh landings go first. Before this, a
  bloom that waited lost its middle and showed as a hollow ring.
- **A drop on oil** beads up. On its first frame, if the oil around the drop's centre is unbroken, the drop carves a
  round pool of dark, dyed water in the oil. It stays a bead until the oil lets it touch water. A drop that lands on
  oil near an edge carves its pool all the same, and the pool joins the water beside it. A bead is never smaller than
  8 texels across: the edge sharpener melts anything curved tighter than about 5, and a smaller bead would melt away
  with all its dye.

**The bottles** (`LL.DYES`). With Dye or Spatter they colour the water; with **Oil** picked, the same bottles tint the
oil you pour, and a clear one (the default) joins the end of the row. Each tool remembers its own bottle. Oil holds its
colour inside a crisp edge, where dye in water spreads and frays (`LL.OIL_DYE` sets how strongly it is tinted). Clear oil
shows only by its edges and where it pushes the dye aside. Some bottles do more than absorb:

- **Colour-shifters** need nothing special: a thick dose passes only the light it absorbs least, so rose runs from pink
  to red and honey from gold to red.
- **Neon green, pink, blue, orange and aqua** fluoresce. **Blacklight** (Light tab) turns the lamp down to a deep violet and the dye up.
  A little of the glow shows under the white lamp too. The camera's exposure is held still under it, so the dark stays dark.

How much of a dye glows is the fourth number of its ink, and rides in the alpha of the dye and oil textures, carried like
any colour. The tiniest oil droplets (the GPU particles) carry colour only.

**Newton's rings** (Light tab) show where the glasses nearly touch: press a rim, or play something with a loud kick. Each
ring marks one thickness of the gap.

The autopilot works
one patch of the dish at a time, a drop or a few, and keeps a rough tally of how much dye each dish holds so it doesn't
flood it. Kits (`LL.RECIPES`) are just the bottles it reaches for, and the
lamp. Blue hour, Stained glass, Blacklight and Day-Glo also tint the oil it pours (and New plate's); the last
two turn the blacklight on.

**A blank start.** The show opens on one dish of clear water, with the autopilot off: the first drop is yours. **New
plate** (N) pours a ready-made one, with pools and droplets of oil, and **Drain** (C) empties it. Changing the dyes leaves the plate
alone: the autopilot's next drop has the new colours. The plate itself isn't saved, but the number of dishes and the autopilot are, like the other controls. Saves from
before this go back to one dish and no autopilot once (`scene` marks the ones that have).

**Still until touched.** By default nothing moves the liquid on its own: the turntable is stopped, the lamp gives no
heat (0% heat now means none), and the dish only tilts when a hand presses its rim. A drop takes a few seconds to
spread and then barely diffuses; a stir or a squeeze is what sets the dye moving. The autopilot is slow too: a drop
every few seconds, and the occasional stir or press on the rim.

**Autopilot, dish by dish.** The Autopilot button (A) turns it on and off for the whole lamp (off to begin with); the Autopilot tab sets
what it does to the dish picked in the tray (`LL.AUTO_DISH`). Each dish runs its own clocks:

- **Pace**: how busy it is with that dish. 0 is Off, and the autopilot leaves the dish alone entirely (the hi-hats
  too). The upper dish starts at 30%, the others at 20%, so the top still gets the most attention.
- **Oil level**: how much of the dish it keeps covered in oil, 45% by default. It tops the oil up faster the further
  below that it is, holds back water while it's under, and gently drains big pools when it's over.
- **Dye, Water, Alcohol, Stir, Squeeze, Tilt**: how often it reaches for each, against its usual rate (1×); Never turns it off. Dye covers its
  drops and the spatter flicks; Squeeze is its hands on the rim. It has six touches (`LL.TOUCH`): quick down and
  slow up, a slow build let go suddenly, slow both ways, a wavering hold, kneading, and a tap. Each one's timing, depth
  and curve are drawn afresh, and the same touch never comes twice running.
- **Music**: how closely it follows its dish's band of the music (the same band the EQ gives that dish's speaker), 70%
  by default. With music playing:
  - **Pace follows the band.** The dish's Pace is multiplied by 0.35× to 2×, by how loud the band has been over the
    last second or two against its loudest in the last minute, and by how many hits it has a second. A breakdown
    calms the dish down; a full chorus keeps it busy.
  - **Moves land on hits.** A hit is the band jumping above where it just was: the kick, for the upper dish by default.
    That share of its moves waits for the next hit, 0.6 s at most, so drops, presses and stirs fall on the beat.
  - **Strong hits** may be a quick press on the rim, as often as Squeeze allows.
  - **A surge**, the band jumping up from a quieter stretch (the drop after a build), sets off a burst: a few drops on
    the next hits and both hands bearing down on the rim. At most one every 12 s, and not when the music starts.
  - At 0 the autopilot ignores the music, hi-hat flicks included; the speaker still shakes the dish.
  Constants: `LL.GROOVE`. Measured on a test track (quiet, then 16 s of kick, bass and snare, then quiet): the upper
  dish's moves went from about 1 a second to 2.6 a second and back, with about 80% of them on a kick.

A save from before this gives its one Autopilot value to every dish, the lower two at two thirds of the top.

## Mist

The Mist tool is a spray bottle of clear water. Each puff (about seven a second while held) throws a cloud of drops,
denser toward the middle. A drop that lands on oil sinks in as a clear bead of water; the finest are particles
(WebGPU only) and dissolve within seconds, the larger ones are grid beads that stay until the oil lets them touch
water. A drop that lands on water is a spot of clear water in the dye, which the dye then closes over: plain on a dense
dose, clearer on a wash. Fresh water also dilutes any dissolved alcohol it lands on.

## Alcohol

Isopropyl alcohol lowers surface tension, and the oil-water tension with it. A drop acts on two time scales, held in
two channels of the phase texture:

- **On the surface** (`g`), for a second or so: it spreads outward fast and carries the liquid with it (Marangoni).
  That is the burst that opens a clear cell and frills the dye at its edge. It also shatters nearby oil into beads.
- **Dissolved in the water** (`a`), for tens of seconds: most of the surface alcohol ends up here (little goes into
  oil), spreads slowly and fades at `linger` (3% a second, faster with lamp heat). Clear water poured over it dilutes it.

Where either is present the oil-water tension drops, by up to 90%: edges there go slack, and the next stir or squeeze
pulls them into long ribbons and fine fingers instead of round lobes. Where the tension differs along an oil edge, the
edge is pulled along itself toward the side with more tension, so oil peels away from alcohol. Only the part of that
force along the edge is applied: in a Hele-Shaw cell a plain push would be cancelled by the pressure.

Alcohol does not make anything thinner. Alcohol and water together are more viscous than either alone (about 2.5 times
water at 40-50% alcohol), and alcohol barely mixes into mineral oil, so viscosity is left as it is.

**Surface tension and the comb.** Tension is a force on the velocity grid, applied explicitly. Measured with the
nearest neighbours it pushed the finest wiggle the grid can hold (one cell each way), so still edges slowly grew a
comb. The curvature now comes from a 1-2-1 blurred phase, which removes that wiggle and keeps drops round. Above 75%
the next mode goes unstable as well, so the slider stops adding there.

**Dishes on the lamp** (the list beside the dish buttons in the tray): one by default, the upper glass on its own, filling the view and lit by
the lamp directly. Two puts it on the lower dish, three adds the middle one. Dishes set aside keep their liquid and are
not simulated or drawn.

**Each dish its own liquids** (Controls → Dish): turntable, glass curve, lamp heat, surface tension, thickness, oil
thickness, dye strength and oil refraction belong to one dish, stored as the name plus the dish (`tensionTop`,
`lensBottom`; `LL.PER_DISH` lists them with their defaults). The tabs pick the dish, and are the same pick as the dish
buttons in the tray, so the rows always show the dish your tools reach. `S.physics(dish)` gives each dish its own
solver settings; dye strength and refraction scale that dish's factors in the light path. A save from before this
gives its one value to every dish.

Everything you touch is in one column down the right, 292 px wide. The buttons are along its top. The tray sits just
under them, in the upper right corner: the EQ, a row for music, the picture and recording (Track…, Mic, Stop, Picture…, Remove, Record), the tools, the
dyes, then how many dishes are on the lamp, the dish picker (Upper / Middle / Lower, which the Dish and Autopilot controls follow) and its turntable. Controls opens
just below the tray: Show, Dish, Autopilot and Light under tabs, one at a time, then Detail. The dye kit, the bottles
the autopilot pours from, is at the top of Autopilot; your own drops use the bottles in the tray. It all fits without
scrolling in windows 800 px tall or more (in shorter ones the panel scrolls, or close Keys). On a phone the buttons go along the top and the tray along the bottom, with
the EQ on it while music plays. Controls and its list of keys start open; with Controls open, the tray stays in view
(H hides everything). Only failures pop up over the projection (a file that won't play, a graphics reset); the tools,
the dish and the autopilot say nothing when you change them.

**P** saves a print: the projection as it is now, as a PNG at the canvas's full size, without the controls. It is
taken in the same task as the frame is drawn, since once a frame has been shown the canvas is cleared (WebGL keeps no
copy, and a WebGPU canvas's texture is gone).

**R** (or **Record** in the tray) records a video; press it again to stop, and it saves as an MP4. It records the
light and the music (or the microphone), not the controls. While it records, the button shows the time, and a red dot with
the time sits in the top left corner (it isn't in the video either).
- **The picture.** Each frame is copied, in the same task as it is drawn, into a canvas of its own at the projection's
  size when recording began (rounded to even, as video needs), and sent as one video frame. The projection's own canvas
  changes size when automatic detail steps down; the video keeps its size and scales the light to fit.
- **The sound.** It's held back as long as the show holds back what the analyser hears (output latency plus Speaker
  delay), so the sound stays in step with the light that moves to it. Measured: the clicks of a test track and the
  motion peaks they cause land within a frame of each other in the file.
- **The file.** H.264 High with AAC, at about 0.15 bits per pixel per frame (8 to 40 Mbit/s, about 16 for 1280×720).
  That's roughly 120 MB a minute at 720p, kept in memory until it is saved. Browsers whose recorder can't make MP4
  save WebM instead and say so.

## A picture on the lamp

Picture… in the tray (or drop an image anywhere) lays a picture on the lamp, under the dishes: a sheet of paper lit from
behind, as on a real light box. `paper.js` bakes it once into what the sheet lets through, and the lamp is multiplied
by that, so every dish above bends and colours the view of it.

- **Paper** passes a little over half the light, slightly warm (cellulose takes some blue), and backlit it shows its
  formation: cloudy clumps of fibre a few millimetres across and single fibres as faint strands. Both are baked in
  as noise and short curved strokes, at the scale of a sheet about 21 cm across.
- **Ink** filters what the paper lets through, so the print's colours multiply the lamp light: white is glowing
  paper, colours are saturated, and dye in the dish above darkens them further.
- The sheet lies still while the turntables turn above it, a little out of the camera's focus. Picture size (under Light) sets
  its longer side, as a fraction of the upper dish; around it the bare lamp shows.
- It is kept between visits as a JPEG of at most 1600 px, if local storage has room. Remove takes it off.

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

**Oil drifts to where it has room.** Oil doesn't wet the glass, so a thin gap squeezes it, and it slides toward the wider
part: outward under a curved glass, and away from a pressed side. The push is surface tension times the slope of 1/gap
(`DRIFT` in `forces.wgsl` and `shaders.js`), so there is none under a flat glass, more with more curve or tension, and
less where there is alcohol. It fades toward the rim, where blobs gather in a loose ring instead of running off the
dish. The autopilot pours its oil nearer the middle the more the glass is curved, so the middle doesn't empty.

**Tilt** tips the whole dish. Hold any point and that side goes down, further from the middle for steeper; move round to
swing the liquid about, and let go to level it. Liquid can't pile up between two glasses, so only what is lighter or
heavier than the rest moves: oil climbs, and dye, heavier than its water, runs down in streams that curl at the front,
a strong drop faster than a faint wash. Clear water just makes way. Dishes resting on a tipped one tip with it, and the
glass slips a little downhill. Constants: `LL.TILT`.

The glass also moves as a body. Its tip has inertia, so a glass let go rocks back to level: a few swings, each about
half the last. The film damps the rocking as `1/g²` at its thinnest point, so a hard press stays cushioned and a glass
on a deeper film rocks freely. A fingertip on the rim damps it too. The damping is applied implicitly
(`v ← (v + push·dt)/(1 + damping·dt)`), so it stays stable however thin the film gets. Friction at the fingertip,
in proportion to how hard it presses, drags the rim along with the hand. A drag along the rim twists the dish, and
its turntable eases it back to speed. A shove across the rim slides the glass, which a soft spring centres again in
the dish below. A rocking curved glass rolls, so it also sways a little as it rocks. The liquid feels the slide's
acceleration as a sideways pull, the same input as tilt, so a jolt sloshes it.

All of this shows in the light. A tipped glass makes the liquid under it a wedge, a prism that shifts the view of
everything beneath, so the picture and the lower dishes slide as you press. The slide and tip also move the dish's
own picture: its liquid, rim and drops all move over what is underneath (`d.look`; `LL.GLASS.slide` and
`LL.GLASS.optics`).

The music drives a speaker under the platter, not a beat clock. Each dish hears its own band of it, set in the EQ in
the tray: the music's live spectrum, with a bell for each dish on the lamp. Drag a dish's handle sideways for the
band's frequency (25 Hz to 12 kHz) and up or down for its gain (0 to 200%); scroll over it to widen or narrow it
(0.3 to 4 octaves); double-click to reset it. With the EQ focused, the arrow keys do the same (Shift with up and down
sets the width), and T picks the dish. Picking a band picks its dish everywhere, as the tray and the Dish tabs do. The
defaults: the upper dish takes the kick (70 Hz), the middle the low mids (400 Hz), the lower the snap up top (2.5 kHz).
Each band is two band-passes in a row, and its level comes from the last 5 ms, against that band's own recent peak, so
a quiet band still moves its dish. **Speaker** under Show is the master for all three.
Each dish's level pushes its own cone, and the cone shakes the glass in one of a drum's standing waves,
`J_m(z·r/R)·cos(m(θ-ψ))`, with the rim still. Where the band's strongest note sits in the band picks the shape: low in
it pumps the middle, higher rocks the dish or rings it. That shape
joins the gap, so each kick moves the whole dish at once (`s` gains `-ȧ·shape/g`). The shape is fixed to the speaker,
so the turning dishes sweep across it. The band shaking hardest also raises Faraday ripples, which bend the projected light. With no
music the speaker is silent and the dishes are left alone. The shape is drawn once a frame into a 128² texture per dish
(`cone.wgsl`), and everything else samples it. Constants: `LL.SPEAKER`.

Measured: the cone's fastest push lands about one frame after a kick in the music is heard. The analyser hears audio before the speakers play it, so what it hears is held back by the output latency.
**Delay** adds to that (for Bluetooth speakers, say).

## Things that look like tuning knobs but aren't

- **The phase field is stored in 32-bit floats** (`float32-filterable`). In half floats the sharpener's tiny
  moves round away near pure oil but not near pure water, and drops leak away.
- **In WebGL, still oil used to shrink by half in 27 seconds.** Three causes, largest first: the pressure was solved once
  from coarse to fine and never corrected (now a V-cycle that starts from the last step's answer, with Jacobi passes at
  Chebyshev step sizes); a filter after the projection smoothed the velocity across its own direction, which put some
  inflow back (now each part is averaged along its own axis, as face fluxes would be); and half floats (now 32-bit, or
  rounded at random on the bits where the card can't filter 32-bit textures). A still blob now keeps its area for a minute.
- **No double-well term in the sharpener.** Added to that flux it is plain Allen-Cahn, which moves every edge
  by its curvature and dissolves small drops in seconds.
- **Curvature flow is limited to the edge band and to tight curvature** (radius under about five texels). Inside a
  drop every level set is a small circle, whatever the drop's size, so the band matters. Any looser and drops melt;
  any tighter and the teeth a sheared edge grows survive, as combs along the edges. To match, poured drops start at
  nine texels, and anything smaller is a particle.
- **Beyond the rim is a reservoir, not a wall.** Every cell is in the pressure solve (5× more mobile outside),
  so every multigrid level solves the same square problem, and squeezed liquid comes back when the glass lifts.
- In the sharpener, `.14` (flux) and `.09` (curvature) are a pair. Raise either and one-texel stripes return.
