# Liquid slides

A fork of the liquid light show for the European style of prepared slides: drops sandwiched between flat glass, then
heated in a slide projector until they move and boil. It runs on WebGPU only for now; the WebGL port comes once the
look settles. Open `/slides/` on the same server as the main show (`npm start`, then http://localhost:5173/slides/).

## Making a slide

1. **Drops on the bare glass.** Water, rubbing alcohol or raw dye (food colouring), each from the bottles in the tray. A drop wets the
   glass and slumps into a low puddle over a few seconds. Drops from your hand land a little off where you aim, a little
   bigger or smaller, and now and then splash off a droplet beside them; hold still and each drop lands in the last, so
   the puddle grows. *Air* drops a clump of bubbles into the liquid, more the longer you hold. The autopilot drops a
   layer of raw dye and oil (which never mix), with a little alcohol and water, onto an empty top layer.
2. **A sheet over them (optional, up to two).** *Glass* sinks onto the liquid until it fills the gap to the slide's
   edges, or, short of liquid, until it has spread about 17 times. Air trapped between drops is squeezed to small
   bubbles. As the liquid spreads, its dye lags behind (each colour by its own amount). So drops keep dark cores and grow
   pale, shifted rims, and drops that meet leave pale seams. *Cellophane* is light: it flattens them only partway,
   and a glass laid on later presses through it. Each sheet starts a new layer on top, and the layers never mix.
   A sheet lies in long ridges that meander, fork and join, like a thumbprint, from the moment it goes on. The heat cooks it where
   the glass is hot: there its ridges deepen and bend out of line, a little more the longer it stays hot, and they
   stay that way when it cools. The layer under a ridge thins and the one over it thickens, so the two layers' colours show in alternating bands, dark where they overlap. Liquid runs
   along the channels, and bubbles are drawn into them. A sheet going down on liquid catches air in its channels
   here and there, as long sausages (so does the cover glass, over a layer on cellophane), and *Air* on a layer
   against cellophane runs into its channels the same way. Steam boils in the channels' deeps and condenses in the
   shallows, so on cellophane it gathers in the channels and grows along them, and a layer against cellophane boils
   less fiercely past boiling.
3. **Cover.** The cover glass flattens the top layer and anything still under cellophane.
4. **Project.** The lamp heats the glass, the dyed liquid most of all (dark dye absorbs more light). In the gate the
   slide turns slowly (*Turn*, 1 rpm by default) under a lamp whose hot spot sits off the middle (*Lamp off centre*), so
   every part of the slide takes its turn in the heat and its turn to cool. Cold liquid barely
   moves. It loosens as it warms, alcohol boils at about 78 °C, and water boils at 100 °C. The glass reaches a boil in
   about half a minute and goes on warming to about 130 °C over the next minute, and the hotter it runs, the harder
   the water on it boils. So the slide keeps getting livelier for a minute or two. Steam bubbles rise in the gate and
   condense where the glass is less hot.

While it's in the projector you can press the glass (the gap springs back and draws air in), and touch a hot or a
cold tip to it. A hot tip takes the glass to about 150 °C, where steam starts at many more specks and bubbles grow and
collapse several times as fast. A cold tip collapses the steam under it and stiffens the liquid. A drop added to a covered layer goes in through a fine needle.

## The liquids

| | On glass | Meeting water | Heat |
|---|---|---|---|
| Water | a low puddle | merges; dyes blend slowly at the seam | boils at 100 °C |
| Alcohol | a low puddle | mixes in, and its lower tension pulls edges back into tears and fingers; mixing shows as ripples of light (schlieren) | boils at 78 °C and boils away |
| Raw dye | a tiny dark puddle | adds its colour to the water and bleeds through it | as water |
| Oil | a low, clear or candle-dyed puddle | never mixes: its edges stay sharp however it is squeezed and stirred, so water and oil together make the floppy shapes; it floats up through water | thins a lot, never boils |

## Music

Play a track (Controls → Music → Track…, the M key, or drop an audio file on the slide), or the microphone. It works as in the liquid light show, cut down to one slide:

- **The speaker.** The slide sits on a speaker cone. The bass presses the middle of the glass in and lets it up, so the liquid breathes outward and back. The mids rock it side to side about a slowly turning axis. The glass presses in on the kick but lifts slowly: air drawn in fast behind a lifting glass fingers into the liquid, which would shred every edge. *Speaker* sets how hard, up to 200%; *Speaker delay* lines it up with what you hear.
- **The autopilot follows the groove** (Autopilot → *Follows music*). It builds and plays busier when the music is full and calmer in a breakdown. Its drops and hands wait for the next beat, hard beats bring a fingertip down on the glass, and a surge sets off a burst of hands. The slide is yours: the autopilot never starts a new one or lays a sheet. It drops liquid onto an empty top layer, projects the slide once you cover it, and plays it for as long as you leave it on.
- **Recordings take the sound**, held back by the same delay so it stays in step with the picture.

## How it works

The same Hele-Shaw solver as the main show (see `../README.md`), with:

- **A gap per layer.** It starts as a bead, 10 times the gap of a slide that is just full, slumps, and then eases
  down under a glass until the layer's measured fill reaches 95% (or the gap reaches 0.4). As the gap closes, liquid
  gets a divergence of −ḣ/h and gas +ḣ/h, so each drop spreads around where it sits and the air gives way. At the
  slide's edge a meniscus holds the liquid, and where liquid creeps over dry glass it snags on fixed spots, giving a
  ragged front.
- **No momentum.** In a gap a few hundredths of a millimetre wide, flow is Darcy flow: it moves as it is pushed and
  stops when the push stops. Drag is high and the forces are scaled to match. Buoyancy is at its real strength for
  the gap: a bubble rises about a seventh of the slide a second. Hot water is lighter too, and that convection
  (`LL.SLIDE.convect`, stronger than true to stand in for all the streaming a real slide gets) rises in the hot
  middle and sinks down the cooler sides, drawing the colours out into long arms.
- **Steam in balance.** Boiling swells bubbles and condensing shrinks them. Both act through the flow, so a bubble
  that shrinks draws back the liquid it pushed away. Steam is born only in steam (specks on the hot glass), never in
  air, and condenses only on glass below about 125 °C. Every frame the engine sums how hard each layer could boil and
  condense, and `show.js` sets the condensing so the two match. Where nothing is cool enough, the layer boils less
  instead, as the pressure in a sealed gap would make it. Glass past boiling speeds both halves together (`fire` in
  `common.wgsl`), so a hot slide churns faster. Steam is exempt from the edge sharpener's curvature flow, which would
  otherwise turn it to liquid where it stood, or eat the liquid round it.
- **The meniscus across the gap.** Each edge between fluids curves across the gap (about 2/h) far more than along
  the glass, so its pressure jump is about 2σ/h. Tension falls as liquid warms, so a temperature gradient across a
  bubble or a pool of oil pulls it toward the heat, and pushes the water, which wets the glass best, toward the cool rim.
  Half as hard on the air round a drop (`LL.SLIDE.arms`): air drawn into a drop's hot middle splits it into arms.
- **A heat field.** 128², shared by every layer, in `heat.wgsl`. It covers the lamp through the mount's window, dye
  absorption, conduction through the glass, the fan, and latent heat for both water and alcohol.
- **Cellophane ridges.** Each sheet's texture holds its ridges' phase and how cooked it is. The phase is phasor noise
  (`cello.wgsl`): oriented wave packets summed as complex numbers, keeping only the angle, so the ridges keep even
  contrast and fork where packets of different courses meet. `cook.wgsl` cooks it a
  little each frame where the glass is hot, deepening the ridges (up to 1.75 times) and turning their phase by a slow
  noise, so they bend for good. They creep when hot. The local gap sets drag (∝ 1/h²), the dye's thickness on screen, a capillary pull of bubbles into the deep
  channels, the squeeze as ridges deepen, and where steam boils and condenses (`steer` in `common.wgsl`: the bubble's
  2σ/h pressure is lower in the deep).
- **Fingering.** *Fingering* (Controls → Slide) sets how freely gas slips through the gap against water, both inside
  a bubble and along its edge. Equal to the water, a growing bubble pushes it back evenly and stays round; far
  thinner, the liquid it pushes runs ahead in fingers (Saffman–Taylor). Oil thickness does the same for oil.
- **The turn.** The sim stays in the slide's own frame: the picture, the lamp's hot spot and gravity's direction are
  turned instead (`E.spin`; `toSlide` and `toGate` in `composite.wgsl`), so nothing is resampled and nothing blurs.
- **The round field.** With no mount (the default), the projector's lens shows a soft-edged disc.
- **The phase texture.** Oil (r), gas (g), the share of air in the gas (b), and the share of alcohol in the water (a).
- **Explicit surface tension,** eased where the liquid moves freely (hot and thin), so edges stay smooth while it boils.

`src/show.js` holds the bench, the autopilot and the physics numbers. `src/gpu/` holds the engine and kernels.
