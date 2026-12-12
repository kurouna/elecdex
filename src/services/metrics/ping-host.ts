import { DEFAULT_ECHO_HOST, isEchoHost } from '@shared/echo-host'

const isLoopback = (value: string): boolean => {
  if (value === '::1') return true
  const octets = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value)
  return octets !== null && octets.slice(1).every((n) => Number(n) <= 255)
}

/**
 * The host the internet echo goes to: the one settings.json names (`network.pingHost`), or
 * 1.1.1.1 when it names none or one that is not usable - ignored rather than refused, so a stray
 * value never stops the collector.
 *
 * `testHost` is `ELECDEX_PING_HOST`, which the tests set to a loopback address (tests/e2e/support
 * STUB_ENV) so that nothing is echoed off the machine during a run. It is not a way to point the
 * app elsewhere: anything but loopback is ignored. While it is set, a setting is taken only if it
 * is loopback too, so a spec that writes settings.json still keeps every echo on the machine.
 */
export function pingHostFrom(testHost: string | undefined, setting?: unknown): string {
  const host = isEchoHost(setting) ? setting : DEFAULT_ECHO_HOST
  if (testHost === undefined || !isLoopback(testHost)) return host
  return isLoopback(host) ? host : testHost
}

/**
 * `echo` to the host there is now, and again to the new one if the host changed while the echo
 * was on its way: an answer from the old host is never the reading. Settings change by hand, so
 * this goes round once at most in practice.
 */
export async function echoFollowingHost<T>(
  current: () => string,
  echo: (host: string) => Promise<T>,
): Promise<{ host: string; result: T }> {
  for (;;) {
    const host = current()
    const result = await echo(host)
    if (current() === host) return { host, result }
  }
}
