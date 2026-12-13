# Drawing the machine

This file answers one question: how to draw the machine in drawing.mjs with the vendored isometric kit so it reads as one crafted object and passes the checks.

Read it at stage skeleton. The craft rules are condensed from anatomy (github.com/wheresryan22/anatomy, MIT, Copyright (c) 2026 Ryan; the notice is in `scripts/vendor/LICENSE-anatomy`). The kit is `scripts/vendor/iso-kit.mjs`; each build gets a copy in `runtime/iso-kit.mjs`.

## 1. The drawing module
`drawing.mjs` sits in the build folder and is optional. Without it, `build.mjs` draws a default machine from story.json: each part is built from its break-down pieces (a script or orchestrator is a stack of drawers or modules, one per piece; an agent is a desk with a tool rack, one canister per tool, and binders for its sections; a store is drums or shelf boxes), with a wire for each hand-off in step order. story.json `layout` picks the arrangement: `stations` (default: one station per part on a base plate) or `one-machine` (the parts stacked into towers, in step order, as one body). Start from the default and add to it:

```js
export default function draw(ctx) {
  const d = ctx.base();          // the default machine: { width, height, svg, cams, anchors, pieces, css, script }
  // add parts, replace stations, add pieces and motion here
  return d;
}
```
`ctx` holds: `k` (the kit), `story`, `facts` (id -> display), `fact(id)` (an SVG tspan that shows a fact), `text(s)` (escapes a string and fills its placeholders), `esc`, `plain`, `base()`.

The returned object:
| Field | Holds |
|---|---|
| `width`, `height`, `svg` | the viewBox size and the SVG body (required) |
| `cams` | `{ partId: [x, y, w, h] }` camera boxes in viewBox units; a missing one is fitted around the part |
| `anchors` | `{ partId: [x, y] }` where the workpiece card stops; default: near the part's top |
| `pieces` | `{ breakdownId: { pieceId: svg } }` drawings for break-down pieces |
| `css`, `script` | extra styles, and extra page script (motion hooks) |

Guards in `build.mjs` stop the build when a part has no `<g data-part="<id>">`, a placeholder names no fact, a step points at no "where" fact, a step has `micro` on a part with no break-down, or a `micro` piece is not drawn on the machine. On runtime 2 every piece of a break-down is drawn INSIDE its part as `<g class="pc" data-piece="<breakdown id>/<piece id>" data-spread="dx dy" data-pop="dx dy">`: `data-spread` is how far the piece moves when the part opens for its micro-process, `data-pop` how far it slides out while it acts. The default does this. A `drawing.mjs` that does not draw a break-down's pieces keeps its own bodies and positions: build.mjs adds a generated pieces layer inside that part (`<g class="pclayer">`), hidden while the part is assembled and shown, with its own close-up camera, while the part opens for its micro-process; `pieces` falls back to the generated drawings. A drawing that draws the pieces itself (copy the piece groups from `ctx.base().svg`, or draw them) gets no layer.
Part names (`text.part-name`, `text.part-kind`) keep at most 14 and 11 px on screen however close the camera goes, and in a close-up the names that would sit on the part's opened pieces are hidden; checked in micro-process-plays. Every part group needs `class="part"`, `tabindex="0"` and `role="button"` so a click or Enter opens its sidebar.

## 2. Craft rules
- **A real object.** The reader names the machine at a glance: a workshop line, a sorting office, a kitchen pass. Never abstract floating slabs.
- **Many small, precise parts.** Each station has 3 to 8 solids: a base, a body, a top part, a detail (a knob, a drum, a lamp). Density comes from structure (feet, rails, stops, knobs), not texture.
- **Volume.** Solids have real thickness, lighter tops and bevels. A soft halo sits under the base (`k.haloOf`).
- **Calm.** Thin lines, a monochrome palette, one lit accent: the part acting now. The runtime lights it with the `.on` class.
- **Truth.** Every value shown is a fact. Draw only parts that exist in the files.
- **Little text.** Only the part name and kind under each station. Everything else goes in the sidebar.

## 3. Camera
- One projection for the whole machine: `k.fitProjection(points, width, height, { pad, headroom })`, with the plate's `k.boxCorners(...)` and the tallest points. The default is azimuth 45°, elevation 30°.
- The machine fills about 60% of the stage. Leave air around it.
- Per-step framing comes from `cams`. Keep camera boxes at the stage's aspect ratio or wider; the runtime fits them into the space the sidebar leaves free.

## 4. Solids and tones
- Boxes: `k.slabOf({ x, y, w, d, r }, z, height, P, steps, bevel)`. Round parts: `k.cylinder(cx, cy, radius, z, height, P, steps, bevel)`. Wrap each in `k.solidSvg(paths, { tone, lit, inner })`.
- Tones: base, feet and floor `lo`; structure, frame and case `mid`; the subject `hi`; the one part to watch `lit`; grooves and seams `faint`.
- Details: `k.sideSeam` (a seam round a box), `k.knurl` (a knurled knob), `k.dotGrid` + `k.dotsSvg` (vents, screws, pulsing lights), `k.topTicks` (a ruler).

## 5. Painter's order
- Draw the base first, then everything resting on it.
- Within a level, sort by `k.depthOf(centre, P)`, ascending: far before near. The default machine does this for its stations.
- A part that wraps another (a frame round a carriage) is drawn in two halves: back half, inner part, front half.
- A moving part is drawn at its slot in the order, inside a `<g>` that moves it.

## 6. Line ends (checked by line-ends-zero)
- Every line ends on something: a stroke, a dot or an outline. A wire runs from a part's edge to the next part's edge (`k.wireSvg(from, to, { flow: true })`).
- A seam runs edge to edge round the visible corners. Ticks hang from a ruler's edge.
- Never leave guide lines, leader lines or arrows in mid-air.
- The check runs `scripts/vendor/line-ends.mjs` on the stage through `scripts/vendor/drive.mjs` (which finds Chrome through `scripts/vendor/chrome-port.mjs`). It reports each floating end in card pixels.

## 7. Motion
- The Story owns time. A step's own motion is a GSAP tween on the master timeline, added through a hook:

```js
d.script = `window.CA_MOTION = {
  fetch: (tl, at, dur, api) => { tl.to("[data-part=fetch] .drum", { rotation: 90, svgOrigin: "0 0", duration: dur * 0.6, ease: "power2.inOut" }, at); }
};`;
```
- `at` is the step's start time, `dur` its length. Tweens stay inside the step. Scrubbing then shows every motion at every position.
- Calm, eased moves of 0.4 to 0.8 seconds. No snapping, no bounce on the main machine.
- Reduced motion: the runtime jumps from marker to marker, and the kit stops endless CSS animations (flow wires, pulsing dots). Add no endless animation of its own without a `prefers-reduced-motion` rule.

## 8. Break-down views and the micro-process
- Runtime 2: every eligible part gets a break-down (`scripts/pieces.mjs` decides which and proposes the pieces: functions of a script, tools and sections of an agent, keys, columns or tables of a store, steps of an orchestrator). Rename and describe the pieces; never drop one of an eligible part.
- The break-down view lifts the drawn pieces off the machine: the first pose is the assembled part, Take apart lays them out, Reassemble puts them back, and "Play this part" lights them in the order of a step's `micro` list with a moving token.
- On the machine, a step with `micro` opens its part (pieces move along `data-spread`), then lights each piece in order (`.mon`, done ones `.mdone`) while a token moves between them; it is a pure function of Story time, so scrubbing shows every moment, and reduced motion only changes the easing.
- A runtime 1 build keeps its hand-planned break-downs (plan.md `Break-down views:`) until it is upgraded (`new_build.mjs upgrade`).
