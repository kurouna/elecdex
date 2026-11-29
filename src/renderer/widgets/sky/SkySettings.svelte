<script lang="ts">
import { crtPower } from '../../lib/crt-transitions.ts'

/**
 * The settings panel behind the sliders icon: the few things that are set once and then
 * left alone, and the pane's account of its own accuracy (docs/sky.md sections 10.2, 4.6
 * and 4.7).
 *
 * The account is here rather than only in the guide because it is the first thing a student
 * or a researcher checks, and a tool that does not say where it stops is not trusted. It is
 * the same text as the guide's, kept in step by hand.
 */
interface Props {
  refract: boolean
  onrefract: (on: boolean) => void
  onclose: () => void
}

const { refract, onrefract, onclose }: Props = $props()
</script>

<!--
  Escape closes it while it is open. "anywhere", not the plain mark: it is opened by a click
  on the sliders icon, so the keyboard is still out there on the button, and a mark that only
  counts under the pointer would let the workspace put a forward pane back - or close a
  popped-up SKY - with the panel still open (lib/escape-owner.ts).
-->
<div
  class="settings crt-on"
  data-testid="sky-settings"
  data-owns-escape="anywhere"
  transition:crtPower
>
  <label class="row">
    <input
      type="checkbox"
      checked={refract}
      data-testid="sky-refraction"
      onchange={(event) => onrefract(event.currentTarget.checked)}
    />
    REFRACTION
    <em>10 °C · 1010 hPa; off gives the geometric altitude</em>
  </label>

  <h4>ON ACCURACY</h4>
  <p>
    Positions come from an analytical ephemeris that runs here (astronomy-engine), good to
    about an arcminute; measured against JPL Horizons this pane is within 0.2′ in position,
    0.003° in altitude and under two minutes in rise and set. Proper motion, precession,
    nutation, aberration and the Moon's parallax are all applied.
  </p>
  <p>
    The largest error is the refraction model, not the positions: fixed at 10 °C and 1010 hPa,
    it is 0.03° at 10° altitude and more than 0.1° near the horizon, which moves rise and set
    times by a minute or two.
  </p>
  <p>
    It is not a substitute for astrometry, and it does not carry comets, asteroids, satellites
    (the ORBIT pane has those), Pluto or the dwarf planets. It knows nothing of light
    pollution, seeing or cloud: it says where things are and how bright they are, never
    whether you will see them.
  </p>

  <button type="button" class="done" data-testid="sky-settings-done" onclick={onclose}>DONE</button>
</div>

<style>
.settings {
  position: absolute;
  top: 1.5rem;
  right: 0.2rem;
  z-index: 3;
  width: min(22rem, calc(100% - 1rem));
  max-height: calc(100% - 2.5rem);
  overflow-y: auto;
  padding: 0.5rem 0.6rem 0.6rem;
  border: 1px solid var(--panel-border);
  background: var(--app-bg);
  box-shadow: 0 0.5rem 1.5rem rgb(0 0 0 / 0.35);
  font-size: var(--step--1);
}

.row {
  display: flex;
  gap: 0.35rem;
  align-items: baseline;
  font-family: var(--font-display);
  letter-spacing: var(--tracking-wide);
}

.row em {
  color: var(--text-muted);
  font-family: var(--font-ui);
  font-size: var(--step--2);
  font-style: normal;
  letter-spacing: 0;
}

h4 {
  margin: 0.6rem 0 0.2rem;
  color: var(--accent);
  font-family: var(--font-display);
  font-size: var(--step--2);
  letter-spacing: 0.1em;
}

p {
  margin: 0 0 0.35rem;
  color: var(--text);
  line-height: 1.45;
}

.done {
  padding: 0 0.4rem;
  border: 1px solid var(--panel-rule);
  background: transparent;
  color: var(--accent);
  font-family: var(--font-display);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide);
  cursor: pointer;
}
</style>
