---
paths:
  - "src/renderer/widgets/sky/**"
  - "src/shared/sky/**"
  - "src/main/ai/ask.ts"
  - "scripts/gen-sky.mjs"
  - "tests/unit/sky-*"
  - "tests/e2e/panes/sky.spec.ts"
  - "docs/sky.md"
  - "docs/sky-mock/**"
---

# The SKY pane: the star chart

A chart of the sky over one place, with every position computed in the page from a bundled
catalogue (architecture.md §5.28; docs/sky.md is the design, with the reasons and the measured
numbers, and §16 its phases). It shares the observer with ORBIT (widgets/common/observer.ts) and
ASK speaks to the AI chat's providers under ai-chat.md's rules.
The always-loaded rules in [CLAUDE.md](../../CLAUDE.md) apply as well; this file loads when one of
the files above is read or edited.

- **Read docs/sky.md before changing it**, in particular §4 (what is computed and how), §4.6 (the
  accuracy promised) and §5 (the drawing). Every decision there has its reason and its measured
  numbers beside it.
- **The data is bundled and never fetched** (`widgets/sky/data/`, written only by
  `npm run gen:sky`): HYG v4.4 under CC BY-SA 4.0 (`stars.bin`, `names.json`) and d3-celestial's
  under BSD-3-Clause (`lines.json`, `mw.json`, `dsos.json`), with their licences beside them and
  the credit drawn in the canvas (`credit`, draw.ts) - never only in the documents.
- **One door for the astronomy** (`frame.ts`): proper motion, then aberration in J2000, then the
  rotation to the equator and equinox of date, then the horizon, then refraction. Apparent
  sidereal time pairs with the nutating rotation; mixing them is 17″. The cheap path
  (`plan.ts`'s `altitudeAt`) sorts candidates and nothing else: anything PRINTED goes through the
  frame. tests/unit/sky-frame.test.ts holds the hot loop to it.
  - **Two things are never compared across frames.** The catalogue is J2000 and the ephemeris
    answers of date; a `separation`, an altitude curve or a reading that mixes them is 0.36° out
    in 2026 (§17.23). Carry one side with `frame.ofDate`, and read the pointer back through
    `skyReading` (pick.ts), which takes the air out as the picking does.
  - **A point taken to measure an ANGLE is not a point to draw**: `project(..., whole)`. Without
    it a step of a third of a degree can fall off the chart, `project` answers null and the angle
    silently becomes zero (the Moon's terminator, the dusk glow).
  - **Nothing is drawn under the horizon** (`HORIZON_FLOOR`), and a line that crosses it is
    cut AT it - not dropped, not left at the step before (§5.5, §17.28): the figures, the
    grids, the ecliptic, the galactic equator, the Milky Way, every name and the planet's
    track. The crossing comes from `between` and `crossing` (astro.ts), not from the
    nearest sample: a two-degree step is eight pixels on the whole sky and most of the
    canvas at three degrees.
  - **A LINE or a filled shape is clipped by the canvas, never cut short by it**: every point of
    one goes through `projectWide` (grids' `walk`, the figures, the Milky Way's outlines, a deep
    sky mark, a body's disc, the ring round what is chosen). At three degrees a two-degree step
    is most of the canvas, so dropping what lands outside leaves the line drawn between the two
    steps nearest the middle - or closes a filled outline with a chord across the picture
    (§17.27). What is a POINT (a star's sprite, any label) keeps `project`: dropping it is the
    cheap way to draw 8,920 stars.
  - What the pane keeps between frames is keyed by **everything it depends on** - the thing, the
    place, the height and REFRACTION (`curveKey`, `factsKey`, the frame's own key) - or a pinned
    card shows one observer's figures over another's picture.
- **A card carries all four frames, and no name that does not exist** (§8): `EQ (DATE)`,
  `EQ (J2000)`, `ECL (DATE)` and `GAL (l, b)`. The ecliptic is of DATE, like the line the
  chart draws - a J2000 longitude beside it is 0.37° from the line through the object. The
  heading is a proper name, a Bayer or Flamsteed letter, a HIP number, or `STAR`: fifty of the
  catalogue's stars carry no HIP number and the heading used to read `HIP 0`. The constellation
  comes with the name, so an unnamed star's is looked up from its place (`eph.constellation`,
  the same 1930 boundaries the `con` field holds), and the subtitle never repeats the heading.
- **The key a kept frame is found by is written once** (`frameKey`, frame.ts): it names every
  argument of `makeFrame`, and it is not spelled out again where it is used. Two copies of it
  lived in the page, and a frame reused across a moment, an observer or an atmosphere it was
  not built for puts the wrong figures beside the right picture.
- **A held card never follows the pointer** (SkyWidget's `anchor`): it hangs beside the thing
  it is about, and where that is not on the chart - turned away from, or under the horizon -
  it parks in the chart's corner and says so. The pointer is the anchor for a HOVERED card
  only (§17.26).
- **A drag never sends the sky home or spins the chart** (`dragTo`): the hand is held to the
  canvas, since a pointer that keeps its capture outside it used to answer with the view the
  drag STARTED from, and the turn is capped at the drag's own size scaled by 1/cos(SPIN_ALT) -
  below that altitude the sky stays under the finger to the pixel, above it the grabbed point
  slides rather than the chart spinning (§17.29).
- **The field changes by a ratio, not by degrees** (`ZOOM_STEP`, `zoomAt`): ten degrees is a
  fifteenth of the widest view and three times the narrowest. The wheel keeps the sky under
  the pointer where it is, as a drag keeps it under the finger, and 1°-180° is the range
  (`FOV_MIN`, `FOV_MAX`). ALL SKY stays fixed: no drag, no wheel (§2.1, a user decision).
- **Night vision is measured, not eyeballed** (night-vision.ts): red carries a fifth of what
  the eye reads as brightness, so the matrix and the line after it are numbers a unit test
  reads - the text above 4.5:1, the quiet text above 3:1, the sky still black (§17.26).
  Dimming it further is not "more night vision": unreadable red serves nobody.
- **No network and no IPC except ASK**. The pane's one channel is `ai:ask-sky`
  (shared/sky/ask.ts, main/ai/ask.ts), and only when the user presses SEND. The model is asked
  for one thing - the words as a search - and supplies no number; its reply is read as data from
  elsewhere (whitelisted keys, clamped values, an object with no known key refused), the first
  line of an answer always says how it was read, and what the search cannot express is named.
  The same search must stay possible from the fields with no provider at all.
- **Drawing**: one 2D canvas, no WebGL (the GPU budget is the shell's and the globe's). Stopped,
  the chart redraws only on `onBoundary(60_000)`; only while time is running does it join the
  shared 10 fps loop. The panel's dozen searches are worked out once per (observer, local day).
  The frame is memoised by (moment, place, refraction).
- **Themes**: `data-mode="light"` turns it into a printed chart (white paper, black stars); never
  invent hues where `--accent-s` is low. The one deliberate exception to the theme is the warm
  band at sunrise and sunset (docs/sky.md §5.2).
- **The width decides the layout** (§2.2), and it is read from the PANE, never the canvas:
  measuring the canvas makes the two layouts imply each other between about 630 and 890 px.
- **No location is ever asked for**: the observer is the pane's own choice from the bundled list,
  the observatories, or typed coordinates, as ORBIT does it.
- A visible change updates docs/sky.md and, for anything a user sees, docs/guide/panes-world.md
  in all three languages (and data-sources.* when ASK's one request changes).
