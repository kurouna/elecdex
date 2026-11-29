/**
 * A star's colour, worked out rather than picked by eye, and kept pure: the colour index
 * gives the surface temperature (Ballesteros 2012), and the temperature gives a black body's
 * colour on a screen (the Planckian locus, as Tanner Helland's approximation draws it).
 *
 * O and B come out blue-white, the Sun's class off-white, M giants orange - the progression a
 * Hertzsprung-Russell diagram is coloured by. Reading the theme and making the ink belongs to
 * the widget; what is here is the physics.
 */

export type Rgb = readonly [number, number, number]

/** Effective temperature in kelvin from the colour index B-V. */
export function temperatureOf(bv: number): number {
  // Outside this range the formula leaves the stars it was fitted to; the catalogue holds a
  // few such values, and clamping them is better than a pole in the middle of a colour ramp.
  const b = Math.min(2.0, Math.max(-0.4, bv))
  return 4600 * (1 / (0.92 * b + 1.7) + 1 / (0.92 * b + 0.62))
}

const clamp255 = (value: number): number => Math.min(255, Math.max(0, Math.round(value)))

/** A black body's colour at a temperature, as a screen shows it. */
export function blackBodyRgb(kelvin: number): Rgb {
  const t = Math.min(40000, Math.max(1000, kelvin)) / 100
  const red = t <= 66 ? 255 : clamp255(329.698727446 * (t - 60) ** -0.1332047592)
  const green =
    t <= 66
      ? clamp255(99.4708025861 * Math.log(t) - 161.1195681661)
      : clamp255(288.1221695283 * (t - 60) ** -0.0755148492)
  const blue =
    t >= 66 ? 255 : t <= 19 ? 0 : clamp255(138.5177312231 * Math.log(t - 10) - 305.0447927307)
  return [red, green, blue]
}

/**
 * How far a star's colour is washed towards white. Stars are seen at the eye's limit, where
 * colour is nearly gone; a chart painted in the black body's full colours looks like a paint
 * chart rather than the sky.
 */
const TOWARDS_WHITE = 0.45

/** The colour a star is drawn in on a dark sky. */
export function starRgb(bv: number): Rgb {
  const raw = blackBodyRgb(temperatureOf(bv))
  return [
    Math.round(raw[0] + (255 - raw[0]) * TOWARDS_WHITE),
    Math.round(raw[1] + (255 - raw[1]) * TOWARDS_WHITE),
    Math.round(raw[2] + (255 - raw[2]) * TOWARDS_WHITE),
  ]
}
