/** The internet echo's host when settings.json names none. The same default eDEX-UI used. */
export const DEFAULT_ECHO_HOST = '1.1.1.1'

/** Four decimal numbers 0-255, none with a leading zero (ping and .NET read one as octal). */
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/

/**
 * A host the internet echo may go to (settings.json's `network.pingHost`, issue #47): an IPv4
 * address, written the one way, that a single host can answer from - not 0.0.0.0/8, not multicast
 * and nothing above it. Loopback and private addresses are taken: a local resolver or the router
 * is the point of the setting, and loopback is what the tests echo.
 *
 * Only IPv4: a name needs a lookup that fails apart from the line, and the Windows reader of the
 * route the echo leaves by (services/metrics/ethernet/windows.ts) reads IPv4 alone. The value is
 * written into the Windows sampler's script and into ping's arguments, so nothing but digits and
 * dots gets through.
 */
export function isEchoHost(value: unknown): value is string {
  if (typeof value !== 'string' || !IPV4.test(value)) return false
  const first = Number(value.slice(0, value.indexOf('.')))
  return first >= 1 && first <= 223
}
