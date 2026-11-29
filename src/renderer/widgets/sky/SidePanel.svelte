<script lang="ts">
import type { Snippet } from 'svelte'
import { hourMinute } from '../common/observer.ts'
import type { BodyName } from './ephemeris.ts'
import { drawMoonDisc } from './moon-disc.ts'
import type { PanelFacts } from './night.ts'
import type { Palette } from './palette.ts'

/**
 * SUN, MOON, PLANETS and EVENTS: the figures beside the chart that an observer reads before
 * going out (docs/sky.md section 9).
 *
 * It holds no astronomy of its own - everything comes in as `facts`, worked out once a day
 * for the place (night.ts) - and writes nothing: pressing a planet asks the chart to go to
 * it, which is the pane's business, not the panel's.
 */
interface Props {
  facts: PanelFacts
  zone: string
  palette: Palette | null
  /** The moment the chart is showing: what "soon" is measured from, not the wall clock. */
  now: Date
  /** The eclipses arrive after the first frame: the search for them is slow. */
  onpick: (name: BodyName) => void
  /**
   * How much room there is for it (docs/sky.md section 2.2): beside the chart, beside it in
   * a narrower column, or as a band under it that scrolls sideways and drops EVENTS.
   */
  room: 'wide' | 'medium' | 'band'
  /** ASK, at the foot of the panel and inside its scroll (docs/sky.md section 2). */
  children?: Snippet
}

const { facts, zone, palette, onpick, room, now, children }: Props = $props()

const clock = (at: Date | null): string => (at === null ? '—' : hourMinute(zone).format(at))
const deg = (value: number): string => `${value.toFixed(0)}°`

/**
 * The Moon's little disc, drawn by the one function the chart uses (docs/sky.md 5.5). An
 * attachment made fresh from the phase, so it is drawn again whenever the phase moves.
 */
function moon(canvas: HTMLCanvasElement, lit: number, phaseAngle: number): void {
  const ratio = window.devicePixelRatio || 1
  const size = 28
  canvas.width = Math.round(size * ratio)
  canvas.height = canvas.width
  const ctx = canvas.getContext('2d')
  if (ctx === null) return
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, size, size)
  drawMoonDisc(ctx, {
    x: size / 2,
    y: size / 2,
    r: size / 2 - 2,
    lit,
    // Lit on the right while waxing, as an almanac draws it: this is the diagram, not the
    // sky, and the chart's own Moon is the one that carries the real angle.
    tilt: phaseAngle < 180 ? 0 : Math.PI,
    bright: palette?.text ?? '#fff',
    dark: palette?.light === true ? 'rgba(0,0,0,0.12)' : 'rgba(90,100,120,0.45)',
  })
}

const DARK_NOTE: Record<string, string> = {
  dark: '',
  nautical: 'nautical only',
  none: 'no dark sky tonight',
}
</script>

<div
  class="panel"
  class:medium={room === 'medium'}
  class:band={room === 'band'}
  data-testid="sky-panel"
  data-room={room}
>
  <section>
    <h3>SUN</h3>
    <p><span>RISE</span>{clock(facts.sun.rise)}</p>
    <p><span>SET</span>{clock(facts.sun.set)}</p>
    <p><span>TRANSIT</span>{clock(facts.sun.transit.at)} · {deg(facts.sun.transit.alt)}</p>
    <p><span>CIVIL DUSK</span>{clock(facts.sun.civilEnd)}</p>
    <p data-testid="sky-dark">
      <span>DARK</span>
      {#if facts.sun.dark.kind === 'none'}
        <em>no dark sky tonight</em>
      {:else}
        {clock(facts.sun.dark.from)}–{clock(facts.sun.dark.to)}
        {#if facts.sun.dark.kind === 'nautical'}<em>{DARK_NOTE.nautical}</em>{/if}
      {/if}
    </p>
    <p><span>NOW</span>{facts.sun.alt.toFixed(1)}°</p>
  </section>

  <section>
    <h3>MOON</h3>
    <div class="moon">
      <canvas
        {@attach (node: HTMLCanvasElement) => moon(node, facts.moon.lit, facts.moon.phaseAngle)}
        width="28"
        height="28"
        data-testid="sky-moon-disc"
      ></canvas>
      <div>
        <p class="called">{facts.moon.called}</p>
        <p class="dim">
          {Math.round(facts.moon.lit * 100)}% lit · {facts.moon.age.toFixed(1)} d
        </p>
      </div>
    </div>
    <p><span>RISE</span>{clock(facts.moon.rise)}</p>
    <p><span>SET</span>{clock(facts.moon.set)}</p>
    <p><span>NOW</span>{facts.moon.alt.toFixed(1)}°</p>
  </section>

  <section>
    <h3>PLANETS</h3>
    <!-- The slider does not reach them: Neptune is magnitude 7.8 and the catalogue stops at
         6.5, so the planets are their own list and always all there (docs/sky.md 9). -->
    {#each facts.planets as planet (planet.name)}
      <button
        type="button"
        class="planet"
        class:down={planet.alt < 0}
        data-testid="sky-planet"
        onclick={() => onpick(planet.name as BodyName)}
      >
        <span>{planet.name}</span>
        <span class="num">{planet.alt.toFixed(0)}°</span>
        <span class="num dim">{planet.az.toFixed(0)}°</span>
        <span class="num">{planet.magnitude.toFixed(1)}</span>
      </button>
    {/each}
  </section>

  {#if room !== 'band'}
  <section>
    <h3>EVENTS</h3>
    {#each facts.events as event (event.at.getTime() + event.what)}
      <p class="event" class:soon={event.at.getTime() - now.getTime() < 3 * 86_400_000}>
        <span class="when">{event.at.toLocaleDateString(undefined, { timeZone: zone, month: 'short', day: 'numeric' })}</span>
        {event.what}
        {#if event.note !== ''}<em>{event.note}</em>{/if}
      </p>
    {/each}
    <!-- An eclipse can be years away, so it keeps a line of its own: among the quarters and
         the showers it would never come up (docs/sky.md 9). -->
    <!-- Half of the world's eclipses happen while the thing eclipsed is below the horizon
         here: the panel says which, rather than promising a sight (docs/sky.md 9.1). -->
    {#if facts.lunarEclipse !== null}
      <p class="event" data-testid="sky-lunar-eclipse">
        <span class="when">{facts.lunarEclipse.at.toLocaleDateString(undefined, { timeZone: zone, year: 'numeric', month: 'short', day: 'numeric' })}</span>
        {facts.lunarEclipse.kind} lunar eclipse
        {#if (facts.lunarEclipse.altitude ?? 1) <= 0}
          <em data-testid="sky-eclipse-unseen">Moon below the horizon here</em>
        {:else}
          <em>Moon {Math.round(facts.lunarEclipse.altitude ?? 0)}° up</em>
        {/if}
      </p>
    {/if}
    {#if facts.solarEclipse !== null}
      <p class="event" data-testid="sky-solar-eclipse">
        <span class="when">{facts.solarEclipse.at.toLocaleDateString(undefined, { timeZone: zone, year: 'numeric', month: 'short', day: 'numeric' })}</span>
        {facts.solarEclipse.kind} solar eclipse
        {#if (facts.solarEclipse.altitude ?? 1) <= 0}
          <em>Sun below the horizon here</em>
        {:else}
          <em>{Math.round(facts.solarEclipse.obscuration * 100)}% here</em>
        {/if}
      </p>
    {/if}
  </section>
  {/if}

  {@render children?.()}
</div>

<style>
.panel {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  width: 15.5rem;
  overflow-y: auto;
  padding-left: 0.4rem;
  border-left: 1px solid var(--panel-rule);
  font-size: var(--step--1);
}

/* Less room beside the chart: the same blocks in a narrower column (section 2.2). */
.medium {
  width: 13rem;
}

/* The azimuth is the column that goes: the rows would otherwise lose the magnitude off
   the right-hand edge, which is the figure a planet row is read for. */
.medium .num.dim {
  display: none;
}

/*
 * No room beside it at all: a band under the chart that scrolls sideways. EVENTS is the
 * block that goes - it is the one nobody reads at a glance - and the rest stay side by side.
 */
.band {
  flex-direction: row;
  gap: 1rem;
  width: auto;
  max-height: 11rem;
  padding: 0.3rem 0 0;
  overflow-x: auto;
  overflow-y: hidden;
  border-top: 1px solid var(--panel-rule);
  border-left: 0;
}

.band > :global(*) {
  flex: 0 0 auto;
  min-width: 11rem;
}

/* ASK is a column of its own in the band: wide enough for the composer, and it scrolls. */
.band > :global(.ask) {
  min-width: 17rem;
  max-height: 100%;
  overflow-y: auto;
}

h3 {
  margin: 0 0 0.1rem;
  color: var(--accent);
  font-family: var(--font-display);
  font-size: var(--step--2);
  letter-spacing: 0.1em;
}

p {
  display: flex;
  gap: 0.4rem;
  margin: 0;
  font-family: var(--font-mono);
  white-space: nowrap;
}

p span:first-child {
  min-width: 5.2rem;
  color: var(--text-muted);
}

em {
  color: var(--text-muted);
  font-style: normal;
  font-size: var(--step--2);
}

.moon {
  display: flex;
  gap: 0.4rem;
  align-items: center;
  margin-bottom: 0.15rem;
}

.called {
  font-family: var(--font-ui);
}

.dim {
  color: var(--text-muted);
  font-size: var(--step--2);
}

.planet {
  display: flex;
  gap: 0.3rem;
  width: 100%;
  padding: 0 0.15rem;
  border: none;
  background: transparent;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: var(--step--1);
  text-align: left;
  cursor: pointer;
}

.planet:hover {
  background: var(--accent-faint);
}

.planet.down {
  color: var(--text-muted);
  opacity: 0.6;
}

.planet span:first-child {
  min-width: 4.6rem;
  font-family: var(--font-ui);
}

.num {
  min-width: 2.6rem;
  text-align: right;
}

.event {
  display: block;
  white-space: normal;
}

.when {
  display: inline-block;
  min-width: 4rem;
  color: var(--text-muted);
}

/* Within three days: worth noticing before it has gone (docs/sky.md section 9). */
.soon {
  color: var(--accent);
}
</style>
