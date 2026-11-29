<script lang="ts">
import { crtPower } from '../../lib/crt-transitions.ts'
import { composing } from '../../lib/ime.ts'
import { hourMinute } from '../common/observer.ts'

/**
 * The strip along the bottom: where in time the chart is, and the pointer's reading.
 *
 * Moving the time is what turns "tonight's sky" into a thing you can ask questions of - the
 * observing night next month, the eclipse in three years, the way the sky turns round the
 * pole (docs/sky.md section 7). The offset is held by the pane, not written to disk: a pane
 * opened again shows now.
 */
interface Props {
  /** Minutes away from now, which the pane holds. */
  offset: number
  onoffset: (minutes: number) => void
  /** How fast time is running: 0 stopped, then x60, x600, a day a second. */
  speed: number
  onspeed: () => void
  /** The moment being drawn, and the observer's zone it is shown in. */
  at: Date
  zone: string
  /** Apparent local sidereal time in degrees, and the Julian day. */
  lst: number
  julian: number
  /** What the pointer is over, or null. */
  reading: { alt: number; az: number; ra: number; dec: number } | null
}

const { offset, onoffset, speed, onspeed, at, zone, lst, julian, reading }: Props = $props()

const SPEEDS = ['', '×60', '×600', '1 d/s']

let typing = $state(false)
let typed = $state('')

const hours = (value: number): string => {
  const h = Math.floor(Math.abs(value) / 15)
  const m = Math.round((Math.abs(value) / 15 - h) * 60)
  return `${String(h).padStart(2, '0')}h${String(m).padStart(2, '0')}m`
}

/** The date typed in, read in the observer's own zone rather than this machine's. */
function goToTyped(): void {
  const parsed = Date.parse(typed.trim().replace(' ', 'T'))
  if (!Number.isFinite(parsed)) {
    typing = false
    return
  }
  // What was typed is a local time where the observer is: the offset between that zone and
  // this one is taken out, so "2027-08-12 22:00" is ten at night there.
  const asUtc = new Date(parsed)
  const shown = new Date(asUtc.toLocaleString('en-US', { timeZone: zone }))
  const here = new Date(asUtc.toLocaleString('en-US'))
  const zoneShift = here.getTime() - shown.getTime()
  onoffset(Math.round((asUtc.getTime() + zoneShift - Date.now()) / 60_000))
  typing = false
}

const open = (): void => {
  typed = `${at.toLocaleDateString('en-CA', { timeZone: zone })} ${hourMinute(zone).format(at)}`
  typing = true
}
</script>

<div class="strip" data-testid="sky-time">
  <button
    type="button"
    class="now"
    class:off={offset === 0 && speed === 0}
    data-testid="sky-now"
    onclick={() => onoffset(0)}>NOW</button
  >
  <button type="button" data-testid="sky-play" onclick={onspeed}>
    {speed === 0 ? '▶' : SPEEDS[speed]}
  </button>
  {#each [['−1d', -1440], ['−1h', -60], ['−10m', -10], ['+10m', 10], ['+1h', 60], ['+1d', 1440]] as const as [label, step] (label)}
    <button type="button" onclick={() => onoffset(offset + step)}>{label}</button>
  {/each}
  <input
    type="range"
    min="-720"
    max="720"
    step="5"
    value={Math.max(-720, Math.min(720, offset))}
    data-testid="sky-offset"
    oninput={(event) => onoffset(Number(event.currentTarget.value))}
  />
  <button type="button" class="when" data-testid="sky-when" onclick={open}>
    {at.toLocaleDateString(undefined, { timeZone: zone, month: 'short', day: 'numeric' })}
    {hourMinute(zone).format(at)}
    {#if offset !== 0}<em>{offset > 0 ? '+' : ''}{offset}m</em>{/if}
  </button>

  <span class="read" data-testid="sky-pointer">
    {#if reading !== null}
      ALT {reading.alt.toFixed(1)}° AZ {reading.az.toFixed(1)}° · RA {(reading.ra / 15).toFixed(2)}h
      DEC {reading.dec.toFixed(1)}°
    {/if}
  </span>
  <span class="clocks">LST {hours(lst)} · JD {julian.toFixed(3)}</span>

  {#if typing}
    <!-- Any date at all: the observing night next month, or an eclipse years out. The field
         takes the observer's own local time (docs/sky.md section 7.1). -->
    <!-- Its own Escape closes it, so it says so while it is open (lib/escape-owner.ts). -->
    <div class="when-box crt-on" data-owns-escape transition:crtPower data-testid="sky-when-box">
      <input
        bind:value={typed}
        spellcheck="false"
        data-testid="sky-when-input"
        onkeydown={(event) => {
          // A conversion's Enter and Escape are the IME's, not the field's.
          if (composing(event)) return
          if (event.key === 'Enter') goToTyped()
          if (event.key === 'Escape') typing = false
        }}
      />
      <button type="button" onclick={goToTyped}>GO</button>
      {#each [['−30d', -43200], ['−7d', -10080], ['+7d', 10080], ['+30d', 43200]] as const as [label, step] (label)}
        <button type="button" onclick={() => onoffset(offset + step)}>{label}</button>
      {/each}
    </div>
  {/if}
</div>

<style>
.strip {
  position: relative;
  display: flex;
  gap: 0.25rem;
  align-items: center;
  font-size: var(--step--2);
}

button {
  flex: none;
  padding: 0.05rem 0.3rem;
  border: 1px solid var(--panel-rule);
  border-radius: 2px;
  background: transparent;
  color: var(--text-muted);
  font-family: var(--font-ui);
  font-size: var(--step--2);
  cursor: pointer;
}

.now {
  color: var(--accent);
}

.now.off {
  color: var(--text-muted);
  opacity: 0.6;
}

.when {
  font-family: var(--font-mono);
  color: var(--text);
}

em {
  color: var(--warn);
  font-style: normal;
}

input[type='range'] {
  width: 7rem;
  accent-color: var(--accent);
}

.read {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--text-muted);
  font-family: var(--font-mono);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.clocks {
  color: var(--text-muted);
  font-family: var(--font-mono);
  white-space: nowrap;
}

.when-box {
  position: absolute;
  right: 0;
  bottom: 1.6rem;
  z-index: 3;
  display: flex;
  gap: 0.25rem;
  align-items: center;
  padding: 0.25rem;
  border: 1px solid var(--accent);
  background: var(--panel-bg-raised);
}

.when-box input {
  width: 11rem;
  padding: 0.1rem 0.3rem;
  border: 1px solid var(--panel-rule);
  background: transparent;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: var(--step--1);
}
</style>
