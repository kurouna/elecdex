<script lang="ts">
import cities from '@shared/geo/cities.json'
import type { CityRow } from '@shared/weather-places'
import { untrack } from 'svelte'
import { afterBlink } from '../../lib/blink.ts'
import { crtPower } from '../../lib/crt-transitions.ts'
import { composing } from '../../lib/ime.ts'
import { findCities, type Observer, observerOf } from '../common/observer.ts'
import { clampCoordinate, OBSERVATORIES } from './observatories.ts'

/**
 * Where the sky is being looked at from.
 *
 * The same picker ORBIT has, in the same place and from the same list, because there is no
 * reason to learn two of them (docs/sky.md section 10.1). SKY adds the two things an
 * astronomer needs that a city list cannot give: the observatories, and coordinates typed
 * in by hand.
 *
 * **No location is ever asked for.** The default is the largest city in this machine's own
 * time zone, and nothing typed here goes anywhere.
 */
interface Props {
  observer: Observer
  onchoose: (observer: Observer) => void
  onclose: () => void
}

const { observer, onchoose, onclose }: Props = $props()
/** This picker's own prefix for the ids its labels point at. */
const uid = $props.id()

const CITY_ROWS = cities as CityRow[]
let query = $state('')
const found = $derived(findCities(CITY_ROWS, query, 8))
const observatories = $derived(
  query.trim() === ''
    ? OBSERVATORIES
    : OBSERVATORIES.filter((one) => one.name.toLowerCase().includes(query.trim().toLowerCase())),
)

// Where the fields start: the place in use when the picker opened. They are typed into
// after that, so they are not derived from it.
let lat = $state(untrack(() => observer.lat.toFixed(4)))
let lon = $state(untrack(() => observer.lon.toFixed(4)))
let height = $state(untrack(() => String(Math.round(observer.heightM ?? 0))))

/** A choice blinks three beats before it is acted on, as every chosen row in the app does. */
const choose = (next: Observer, el: EventTarget | null): void => {
  afterBlink(el instanceof HTMLElement ? el : null, () => {
    onchoose(next)
    onclose()
  })
}

/**
 * The coordinates typed in. Held inside what the sky allows and written back into the
 * fields, so that what is typed and what is used are never two different things: 90 degrees
 * is the one latitude where the azimuth means nothing at all.
 */
function setCoordinates(el: EventTarget | null): void {
  const nextLat = clampCoordinate('lat', Number.parseFloat(lat), observer.lat)
  const nextLon = clampCoordinate('lon', Number.parseFloat(lon), observer.lon)
  const nextHeight = clampCoordinate('height', Number.parseFloat(height), observer.heightM ?? 0)
  lat = nextLat.toFixed(4)
  lon = nextLon.toFixed(4)
  height = String(Math.round(nextHeight))
  choose(
    {
      name: `${nextLat.toFixed(2)}°, ${nextLon.toFixed(2)}°`,
      country: '',
      lat: nextLat,
      lon: nextLon,
      heightM: nextHeight,
      // The zone stays the one in use: SKY carries no map of the world's time zones, and
      // does not need one to draw a sky.
      timeZone: observer.timeZone,
    },
    el,
  )
}
</script>

<!--
  Escape closes it, and says so while it is open (lib/escape-owner.ts). "anywhere", not the
  plain mark: it is opened by a click on the OBSERVER button, so the keyboard can still be
  outside it, and the workspace's Escape would then put a forward pane back - or close a
  popped-up SKY - with the picker still open (docs/sky.md section 17.21).
-->
<div
  class="picker crt-on"
  data-owns-escape="anywhere"
  transition:crtPower
  data-testid="sky-picker"
  onkeydowncapture={(event) => {
    // A conversion's Escape is the IME's.
    if (composing(event) || event.key !== 'Escape') return
    onclose()
    event.stopPropagation()
    event.preventDefault()
  }}
>
  <input
    type="text"
    placeholder="city or observatory"
    spellcheck="false"
    {@attach (node: HTMLInputElement) => node.focus()}
    bind:value={query}
    data-testid="sky-picker-input"
  />

  <ul>
    {#each found as row (`${row[0]}|${row[1]}|${row[2]}`)}
      <li>
        <button
          type="button"
          data-testid="sky-picker-city"
          onclick={(event) => choose(observerOf(row), event.currentTarget)}
        >
          {row[0]}
          <span class="dim">{row[1]}, {row[2]}</span>
          <span class="coords">{row[3].toFixed(1)}° {row[4].toFixed(1)}°</span>
        </button>
      </li>
    {/each}
  </ul>

  {#if observatories.length > 0}
    <p class="head">OBSERVATORIES</p>
    <ul>
      {#each observatories as site (site.name)}
        <li>
          <button
            type="button"
            data-testid="sky-picker-observatory"
            onclick={(event) => choose(site, event.currentTarget)}
          >
            {site.name}
            <span class="coords">
              {site.lat.toFixed(1)}° {site.lon.toFixed(1)}° · {site.heightM} m
            </span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  <p class="head">COORDINATES</p>
  <div class="fields">
    <!-- The ids are this picker's own: two SKY panes on one page would else share them. -->
    <label for="{uid}-lat">LAT</label>
    <input id="{uid}-lat" bind:value={lat} inputmode="decimal" data-testid="sky-picker-lat" />
    <label for="{uid}-lon">LON</label>
    <input id="{uid}-lon" bind:value={lon} inputmode="decimal" data-testid="sky-picker-lon" />
    <label for="{uid}-alt">ALT</label>
    <input id="{uid}-alt" bind:value={height} inputmode="numeric" data-testid="sky-picker-alt" />
    <button
      type="button"
      data-testid="sky-picker-set"
      onclick={(event) => setCoordinates(event.currentTarget)}
    >
      SET
    </button>
  </div>
</div>

<style>
.picker {
  position: absolute;
  top: 0.3rem;
  right: 0.5rem;
  z-index: 3;
  width: 19rem;
  max-height: calc(100% - 0.6rem);
  overflow: auto;
  padding: 0.3rem;
  border: 1px solid var(--accent);
  background: var(--panel-bg-raised);
}

.picker > input {
  width: 100%;
}

input {
  padding: 0.1rem 0.35rem;
  border: 1px solid var(--panel-rule);
  background: transparent;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: var(--step--1);
}

ul {
  margin: 0.2rem 0 0;
  padding: 0;
  list-style: none;
}

li button {
  display: flex;
  gap: 0.35rem;
  align-items: baseline;
  width: 100%;
  padding: 0.05rem 0.3rem;
  border: none;
  background: transparent;
  color: var(--text);
  font-family: var(--font-ui);
  font-size: var(--step--1);
  text-align: left;
  cursor: pointer;
}

li button:hover {
  background: var(--accent-faint);
}

.dim,
.coords {
  color: var(--text-muted);
  font-size: var(--step--2);
}

.coords {
  margin-left: auto;
  font-family: var(--font-mono);
  white-space: nowrap;
}

.head {
  margin: 0.4rem 0 0.1rem;
  color: var(--text-muted);
  font-family: var(--font-display);
  font-size: var(--step--2);
  letter-spacing: 0.08em;
}

.fields {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  align-items: center;
}

.fields label {
  color: var(--text-muted);
  font-size: var(--step--2);
}

.fields input {
  width: 4.5rem;
}

.fields button {
  padding: 0.1rem 0.5rem;
  border: 1px solid var(--panel-rule);
  background: transparent;
  color: var(--accent);
  font-family: var(--font-ui);
  font-size: var(--step--2);
  cursor: pointer;
}
</style>
