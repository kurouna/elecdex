<script lang="ts">
import type { StartDirectory } from '@shared/api'
import {
  backgroundOffered,
  chordToAccelerator,
  loginItemPlace,
  type ShortcutState,
  signInName,
  trayName,
} from '@shared/background'
import type { DisplayList } from '@shared/display'
import { DEFAULT_ECHO_HOST, isEchoHost } from '@shared/echo-host'
import { ELEC16_SKINS, type Elec16SkinId } from '@shared/elec16-units'
import {
  availableOn,
  chordFromEvent,
  conflicts,
  effectiveBindings,
  formatChord,
  isGlobal,
  KEYBINDING_ACTIONS,
  type KeybindingAction,
  withBinding,
} from '@shared/keybindings'
import { INTENSITIES, intensityLabel, MAGNITUDES, resolveQuakeSource } from '@shared/quakes'
import {
  fieldNumber,
  READING_SCALE,
  type ReadingPane,
  readingFieldScale,
  type Settings,
  type SettingsPatch,
  stepFontSize,
  TERMINAL_FONT,
} from '@shared/settings'
import type { SteamLook } from '@shared/steam/types'
import type { UpdateStatus } from '@shared/updates'
import ConfirmButton from './ConfirmButton.svelte'
import { chordHint } from './lib/chord-hint.ts'
import { backdropShade, crtPower, dialogDelay } from './lib/crt-transitions.ts'
import { composing } from './lib/ime.ts'
import { keyLabels } from './lib/key-labels.svelte.ts'
import PluginSettings from './plugins/PluginSettings.svelte'
import { type SettingsSection, settingsSections } from './settings-sections.ts'
import { appearance } from './stores/appearance.svelte.ts'
import { background } from './stores/background.svelte.ts'
import { sfx } from './stores/sound.svelte.ts'
import { ui } from './stores/ui.svelte.ts'
import { updates } from './stores/updates.svelte.ts'
import AiSettings from './widgets/aichat/AiSettings.svelte'
import { CLOCK_FACES, clockFace, clockFaceName } from './widgets/clock/faces.ts'
import { homeShown } from './widgets/steam/steam-view.ts'

/**
 * Settings, in the app: appearance and sound, the terminal's start folder, the
 * launcher, running in the background (Windows), keyboard shortcuts, alerts,
 * the AI chat's providers, plugins and the update check. Everything here writes through settings.patch, so it
 * lands in settings.json and a hand edit to that file shows up here at once.
 * Launcher entries and themes stay in files; the dialog links to them.
 *
 *   Esc   close (or cancel recording a shortcut)
 */

type Section = SettingsSection
const platform = window.elecdex.system.platform
/** The reading panes' rows, named as their panes are titled. */
const READING_ROWS: ReadonlyArray<{ pane: ReadingPane; label: string }> = [
  { pane: 'aichat', label: 'ai chat' },
  { pane: 'elec', label: 'elec system' },
  { pane: 'translate', label: 'translate' },
  { pane: 'rss', label: 'rss article' },
]
/** What this machine can do in the background; main found it out (stores/background). */
const capabilities = $derived(background.capabilities)
const SECTIONS = settingsSections()

let section = $state<Section>('general')
let version = $state('')
/** Home, to show the Steam folder with ~ (docs/steam.md §4.4), and whether paths ignore case. */
let home = $state({ path: '', ignoreCase: false })
/** What main said of the last folder chosen for Steam, when it held none. */
let steamProblem = $state<string | null>(null)
let dialog = $state<HTMLDivElement | null>(null)
let returnFocus: HTMLElement | null = null

/** The action whose shortcut is being recorded, and why the last key was refused. */
let recording = $state<KeybindingAction | null>(null)
let refusal = $state<string | null>(null)
let checking = $state(false)
/** The web panes' data was deleted while the dialog was open. */
let webCleared = $state(false)

const settings = $derived(appearance.settings)
const bindings = $derived(effectiveBindings(settings.keybindings, platform))
/** The earthquake source in effect, as main resolves `auto` from the same time zone and locale. */
const magnitudeChoices = $derived(
  [...new Set<number>([...MAGNITUDES, settings.quakes.minMagnitude])].sort((a, b) => a - b),
)
const quakeSource = $derived(
  resolveQuakeSource(
    settings.quakes.source,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    navigator.language,
  ),
)
/**
 * Only the actions this platform has: a shortcut that does nothing here would only
 * confuse. The system-wide one is set beside its switch in the window section.
 */
const actions = KEYBINDING_ACTIONS.filter(
  (action) => availableOn(action.id, platform) && !isGlobal(action.id),
)

/** The sign-in entry and the system-wide shortcut, as main has them. */
const bgState = $derived(background.state)
/** Why the system-wide shortcut was just turned back off. */
let globalRefusal = $state<string | null>(null)

/**
 * While the shortcut is registered the OS takes its keys first, so an app action
 * with the same ones is the clash; the registered state, not the switch, decides
 * (keys another app holds are still elecdex's own).
 */
const globalActive = $derived(bgState?.shortcut.state === 'registered')
const clashes = $derived(conflicts(settings.keybindings, platform, { globalActive }))

$effect(() => {
  if (!ui.settingsOpen) return
  // What the dialog said last time is not about this opening: it stays mounted while closed.
  globalRefusal = null
  webCleared = false
  pingHostTyped = null
  // Read again on every opening: the user may have turned the sign-in entry off
  // in the platform's own settings since it was last asked.
  void background.refresh()
})

const SHORTCUT_PROBLEMS: Partial<Record<ShortcutState, string>> = {
  taken: 'in use by another app - choose other keys',
  invalid: 'use a letter, a digit or a function key',
}

/**
 * Applies a change to the system-wide shortcut - the switch or its keys - and
 * keeps the switch on only if the keys could be registered: on and doing
 * nothing would be worse than off with the reason.
 */
async function changeGlobalShortcut(change: SettingsPatch): Promise<void> {
  globalRefusal = null
  const saved = await appearance.patch(change)
  if (!saved.window.globalShortcut) return
  await background.refresh()
  const shortcut = background.state?.shortcut
  if (shortcut === undefined || shortcut.state === 'registered') return
  globalRefusal = SHORTCUT_PROBLEMS[shortcut.state] ?? 'could not be registered'
  await appearance.patch({ window: { globalShortcut: false } })
}

async function setLaunchAtLogin(on: boolean): Promise<void> {
  await background.setLaunchAtLogin(on)
}

const launchAtLogin = $derived(
  bgState?.loginItem.registered === true && !bgState.loginItem.disabledByOs,
)

$effect(() => {
  if (!ui.settingsOpen) return
  const asked = SECTIONS.find((s) => s.id === ui.settingsSection)
  if (asked) section = asked.id
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  updates.init()
  void window.elecdex.system.info().then((info) => {
    version = info.version
    home = { path: info.host.home, ignoreCase: info.platform === 'win32' }
  })
  queueMicrotask(() => dialog?.focus())
  return () => {
    stopRecording()
    returnFocus?.focus()
    returnFocus = null
  }
})

function patch(change: SettingsPatch): void {
  void appearance.patch(change)
}

/** Where new shells start under the setting, as main resolves it: the folder, or home when it is not one. */
let startDirectory = $state<StartDirectory | null>(null)

$effect(() => {
  const setting = settings.terminal.startDirectory
  if (!ui.settingsOpen) return
  let current = true
  void window.elecdex.settings.startDirectory().then((resolved) => {
    // A reply to an older setting must not overwrite the answer to the newer one.
    if (current && setting === settings.terminal.startDirectory) startDirectory = resolved
  })
  return () => {
    current = false
  }
})

/**
 * The displays elecdex can open on, asked of main each time the window section is shown: one may
 * have come or gone since. The choice takes effect at the next launch (shared/display.ts).
 */
let displayList = $state<DisplayList | null>(null)

$effect(() => {
  if (!ui.settingsOpen || section !== 'window') return
  let current = true
  void window.elecdex.system.displays().then((list) => {
    if (current) displayList = list
  })
  return () => {
    current = false
  }
})

function setDisplay(value: string): void {
  patch({ window: { display: value === '' ? null : Number(value) } })
}

/**
 * What was typed for the echo host when it is not one the echo can go to: said under the field
 * and left there to be put right, never stored (applySettingsPatch refuses it too).
 */
let pingHostTyped = $state<string | null>(null)
let pingHostField = $state<HTMLInputElement>()

// The note is about what was typed in the field as it is: the field is drawn again with the host
// kept when another section was shown, and changes with the file when settings.json is edited.
$effect(() => {
  void section
  void settings.network.pingHost
  pingHostTyped = null
})

function defaultPingHost(): void {
  pingHostTyped = null
  if (pingHostField) pingHostField.value = DEFAULT_ECHO_HOST
  if (settings.network.pingHost !== DEFAULT_ECHO_HOST)
    patch({ network: { pingHost: DEFAULT_ECHO_HOST } })
}

function setPingHost(field: HTMLInputElement): void {
  const typed = field.value.trim()
  const host = typed === '' ? DEFAULT_ECHO_HOST : typed
  if (!isEchoHost(host)) {
    pingHostTyped = typed
    return
  }
  pingHostTyped = null
  field.value = host
  if (host !== settings.network.pingHost) patch({ network: { pingHost: host } })
}

async function chooseStartDirectory(): Promise<void> {
  const chosen = await window.elecdex.settings.chooseStartDirectory()
  if (chosen !== null) patch({ terminal: { startDirectory: chosen } })
}

/**
 * The Steam folder is chosen in the OS's own dialog, which main opens and checks: the page never
 * sends main a path for it (docs/steam.md §4.4). The setting comes back as settings.changed.
 */
async function chooseSteamRoot(): Promise<void> {
  const answer = await window.elecdex.steam.pickRoot()
  steamProblem = answer !== null && 'problem' in answer ? answer.problem : null
}

function close(): void {
  ui.closeSettings()
}

function startRecording(action: KeybindingAction): void {
  recording = action
  refusal = null
  ui.recordingShortcut = true
  // Otherwise the OS would act on the system-wide keys instead of letting them
  // be recorded - it would put the window away mid-recording.
  if (capabilities.globalShortcut) window.elecdex.background.suspendShortcut(true)
}

function stopRecording(): void {
  recording = null
  refusal = null
  ui.recordingShortcut = false
  if (capabilities.globalShortcut) window.elecdex.background.suspendShortcut(false)
}

/**
 * Every default back, except the system-wide shortcut's keys: they are not in
 * this list but in the window section, and resetting them unseen could leave
 * the shortcut pointing at keys another app holds.
 */
function resetAppShortcuts(): void {
  const kept = Object.entries(settings.keybindings).filter(([action]) =>
    isGlobal(action as KeybindingAction),
  )
  patch({ keybindings: Object.fromEntries(kept) })
}

function setBinding(action: KeybindingAction, chord: string | null | undefined): void {
  const change = {
    keybindings: withBinding(settings.keybindings, action, chord) as Settings['keybindings'],
  }
  if (isGlobal(action)) void changeGlobalShortcut(change)
  else patch(change)
}

function onKeydown(event: KeyboardEvent): void {
  if (composing(event)) return
  if (!ui.settingsOpen) return
  if (recording !== null) {
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') {
      stopRecording()
      return
    }
    const chord = chordFromEvent(event)
    if (chord === null) {
      // A lone modifier is the start of a chord; anything else cannot be a shortcut.
      if (!['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) {
        refusal = 'use Ctrl, Alt or a function key - the shell needs the rest'
      }
      return
    }
    // Accelerators name keys by character, so punctuation would move with the layout.
    if (isGlobal(recording) && chordToAccelerator(chord) === null) {
      refusal = 'use a letter, a digit or a function key'
      return
    }
    setBinding(recording, chord)
    sfx.play('granted')
    stopRecording()
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close()
  }
}

async function checkNow(): Promise<void> {
  checking = true
  try {
    await updates.check()
  } finally {
    checking = false
  }
}

const labelOf = (action: KeybindingAction): string =>
  KEYBINDING_ACTIONS.find((a) => a.id === action)?.label ?? action

/** Why an action has no keys of its own: another action holds them, or the OS does. */
const clashNote = (clash: KeybindingAction): string =>
  isGlobal(clash) ? 'taken by the system-wide shortcut' : `in use by ${labelOf(clash)}`

/** The app action whose keys the system-wide shortcut takes while it is on. */
const globalShares = $derived.by(() => {
  const chord = bindings['window.toggle']
  if (!globalActive || chord === null) return null
  const shared = KEYBINDING_ACTIONS.find(
    (action) => !isGlobal(action.id) && bindings[action.id] === chord,
  )
  return shared?.id ?? null
})

const defaultChord = (action: KeybindingAction): string =>
  KEYBINDING_ACTIONS.find((a) => a.id === action)?.chord ?? ''

function describeUpdate(status: UpdateStatus): string {
  const when = 'checkedAt' in status ? new Date(status.checkedAt).toLocaleString('en-GB') : ''
  switch (status.state) {
    case 'idle':
      return 'not checked yet'
    case 'disabled':
      return 'daily check is off'
    case 'checking':
      return 'checking…'
    case 'current':
      return status.latest === null
        ? `no release published yet · checked ${when}`
        : `up to date (latest ${status.latest}) · checked ${when}`
    case 'available':
      return `${status.latest} is available · checked ${when}`
    case 'error':
      return `could not check: ${status.error} · ${when}`
  }
}
</script>

<svelte:window onkeydowncapture={onKeydown} />

{#if ui.settingsOpen}
  <!-- The backdrop closes on click; the keyboard path is Escape, handled above. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="backdrop" transition:backdropShade onpointerdown={(e) => e.target === e.currentTarget && close()}>
    <div
      class="dialog crt-on"
      style:--crt-delay={dialogDelay()}
      transition:crtPower
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      tabindex="-1"
      bind:this={dialog}
      data-testid="settings-dialog"
    >
      <header class="hud-label">
        <span>settings</span>
        <span>esc close · saved to settings.json as you go</span>
      </header>
      <div class="shell-frame body">
        <nav class="sections" aria-label="Sections">
          {#each SECTIONS as s (s.id)}
            <button
              type="button"
              class:active={section === s.id}
              aria-current={section === s.id ? 'page' : undefined}
              onclick={() => {
                stopRecording()
                section = s.id
              }}
              data-testid="settings-section"
              data-section={s.id}
            >
              {s.label}
            </button>
          {/each}
          <span class="spacer"></span>
          <button type="button" class="file" onclick={() => void window.elecdex.settings.openFile()} data-testid="settings-open-file">
            settings.json
          </button>
          <button type="button" class="close" onclick={close} data-testid="settings-close">close</button>
        </nav>

        <div class="content">
          {#if section === 'general'}
            <section>
              <h3>appearance</h3>
              <div class="row">
                <label for="settings-theme-field">theme</label>
                <select
                  id="settings-theme-field"
                  value={appearance.theme.id}
                  onchange={(e) => {
                    patch({ theme: e.currentTarget.value })
                    sfx.play('theme')
                  }}
                  data-testid="settings-theme"
                >
                  {#each appearance.catalog.themes as theme (theme.id)}
                    <option value={theme.id}>{theme.name}</option>
                  {/each}
                </select>
                <button
                  type="button"
                  class="link"
                  onclick={() => void window.elecdex.themes.reveal()}
                >
                  themes folder
                </button>
              </div>
              {#if appearance.catalog.problems.length > 0}
                <!-- A theme file that does not parse is simply left out of the list
                     above, which from the outside looks like the file being ignored
                     for no reason. This is where the reason is. -->
                <ul class="problems" data-testid="theme-problems">
                  {#each appearance.catalog.problems as problem (problem.file)}
                    <li>
                      <span class="file-name">{problem.file}</span>
                      <span class="why">{problem.message}</span>
                    </li>
                  {/each}
                </ul>
              {/if}
              <div class="row" role="radiogroup" aria-label="Motion">
                <span>motion</span>
                {#each ['system', 'full', 'reduced'] as const as motion (motion)}
                  <label class="choice">
                    <input
                      type="radio"
                      name="motion"
                      checked={settings.motion === motion}
                      onchange={() => patch({ motion })}
                      data-testid="settings-motion"
                      value={motion}
                    />
                    {motion}
                  </label>
                {/each}
              </div>
            </section>

            <section>
              <h3>clock</h3>
              <label class="row">
                <span>face</span>
                <select
                  value={clockFace(settings.clock.face).id}
                  onchange={(e) => patch({ clock: { face: e.currentTarget.value } })}
                  data-testid="settings-clock-face"
                >
                  {#each CLOCK_FACES as face (face.id)}
                    <option value={face.id}>{clockFaceName(face)}</option>
                  {/each}
                </select>
              </label>
              <p class="note" data-testid="settings-clock-summary">
                {clockFace(settings.clock.face).summary}
              </p>
              <p class="note">
                Every clock pane draws this face. One marked "uses more CPU" runs a simulation while
                it is on screen; it stops while the window is hidden.
              </p>
            </section>

            <section>
              <h3>sound</h3>
              <label class="row">
                <span>interface sounds</span>
                <input
                  type="checkbox"
                  checked={settings.sound.enabled}
                  onchange={(e) => patch({ sound: { enabled: e.currentTarget.checked } })}
                  data-testid="settings-sound"
                />
              </label>
              <label class="row">
                <span>volume</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={Math.round(settings.sound.volume * 100)}
                  disabled={!settings.sound.enabled}
                  onchange={(e) => {
                    patch({ sound: { volume: Number(e.currentTarget.value) / 100 } })
                    sfx.play('granted')
                  }}
                  data-testid="settings-volume"
                />
                <output>{Math.round(settings.sound.volume * 100)}%</output>
              </label>
            </section>

            <section>
              <h3>terminal</h3>
              <div class="row">
                <label for="settings-start-directory-field">start folder</label>
                <input
                  id="settings-start-directory-field"
                  type="text"
                  class="path"
                  spellcheck="false"
                  value={settings.terminal.startDirectory}
                  placeholder={startDirectory?.fellBack === false && settings.terminal.startDirectory === ''
                    ? `home (${startDirectory.path})`
                    : 'home'}
                  onchange={(e) => patch({ terminal: { startDirectory: e.currentTarget.value.trim() } })}
                  data-testid="settings-start-directory"
                />
                <button type="button" class="link" onclick={chooseStartDirectory} data-testid="settings-start-directory-browse">
                  browse…
                </button>
                <button
                  type="button"
                  class="link"
                  disabled={settings.terminal.startDirectory === ''}
                  onclick={() => patch({ terminal: { startDirectory: '' } })}
                  data-testid="settings-start-directory-home"
                >
                  home
                </button>
              </div>
              <p class="note" class:problem={startDirectory?.fellBack} data-testid="settings-start-directory-note">
                {#if startDirectory?.share}
                  A network share is never used: new shells start at home ({startDirectory.path}) instead.
                {:else if startDirectory?.fellBack}
                  Not a folder: new shells start at home ({startDirectory.path}) instead.
                {:else}
                  New shells start here; open shells stay where they are. "~" stands for your home folder.
                {/if}
              </p>
              <label class="row">
                <span>type size</span>
                <input
                  type="number"
                  min={TERMINAL_FONT.min}
                  max={TERMINAL_FONT.max}
                  value={settings.terminal.fontSize}
                  onchange={(e) => {
                    const kept = settings.terminal.fontSize
                    const size = fieldNumber(e.currentTarget.value, kept, (typed) => stepFontSize(typed, 0))
                    if (size !== kept) patch({ terminal: { fontSize: size } })
                    e.currentTarget.value = String(size)
                  }}
                  data-testid="settings-terminal-font"
                />
                <output>px · {chordHint('larger', 'shell.fontBigger')} · {chordHint('smaller', 'shell.fontSmaller')}</output>
              </label>
              <label class="row">
                <span>ask before pasting several lines</span>
                <input
                  type="checkbox"
                  checked={settings.terminal.confirmPaste}
                  onchange={(e) => patch({ terminal: { confirmPaste: e.currentTarget.checked } })}
                  data-testid="settings-terminal-confirm-paste"
                />
              </label>
              <label class="row">
                <span>bell</span>
                <select
                  value={settings.terminal.bell}
                  onchange={(e) => patch({ terminal: { bell: e.currentTarget.value as Settings['terminal']['bell'] } })}
                  data-testid="settings-terminal-bell"
                >
                  <option value="both">flash and sound</option>
                  <option value="flash">flash</option>
                  <option value="sound">sound</option>
                  <option value="off">off</option>
                </select>
              </label>
              {#if platform === 'win32'}
                <label class="row">
                  <span>send keys as Windows key events</span>
                  <input
                    type="checkbox"
                    checked={settings.terminal.win32InputMode}
                    onchange={(e) => patch({ terminal: { win32InputMode: e.currentTarget.checked } })}
                    data-testid="settings-terminal-win32-input"
                  />
                </label>
              {/if}
            </section>

            <!-- The panes read at length: their text, not their frames, at a scale per kind of
                 pane, stepped by the shells' keys while one of them has the keyboard. -->
            <section>
              <h3>reading type</h3>
              {#each READING_ROWS as row (row.pane)}
                <label class="row">
                  <span>{row.label}</span>
                  <input
                    type="number"
                    min={READING_SCALE.min}
                    max={READING_SCALE.max}
                    step={READING_SCALE.step}
                    value={settings.reading[row.pane]}
                    onchange={(e) => {
                      const kept = settings.reading[row.pane]
                      const scale = readingFieldScale(e.currentTarget.value, kept)
                      if (scale !== kept) patch({ reading: { [row.pane]: scale } })
                      // The field says the scale kept: typed 95 where 100 was kept, nothing
                      // changed to draw it again, and it went on saying 95 (found in review).
                      e.currentTarget.value = String(scale)
                    }}
                    data-testid={`settings-reading-${row.pane}`}
                  />
                  <output>% · {chordHint('larger', 'shell.fontBigger')} · {chordHint('smaller', 'shell.fontSmaller')}</output>
                </label>
              {/each}
              <p class="note">The keys size the pane that has the keyboard, and every pane of its kind.</p>
            </section>

            <!-- The internet echo of the network panes (issue #47): an IPv4 address, for where
                 1.1.1.1 does not answer. Stored on Enter or on leaving the field, never per key:
                 each change starts the echo over. -->
            <section>
              <h3>network</h3>
              <div class="row">
                <label for="settings-ping-host-field">echo host</label>
                <input
                  id="settings-ping-host-field"
                  type="text"
                  class="path"
                  spellcheck="false"
                  value={settings.network.pingHost}
                  placeholder={DEFAULT_ECHO_HOST}
                  onchange={(e) => setPingHost(e.currentTarget)}
                  bind:this={pingHostField}
                  data-testid="settings-ping-host"
                />
                <button
                  type="button"
                  class="link"
                  disabled={settings.network.pingHost === DEFAULT_ECHO_HOST && pingHostTyped === null}
                  onclick={defaultPingHost}
                  data-testid="settings-ping-host-default"
                >
                  default
                </button>
              </div>
              <p class="note" class:problem={pingHostTyped !== null} data-testid="settings-ping-host-note">
                {#if pingHostTyped !== null}
                  Not an IPv4 address the echo can go to: it still goes to {settings.network.pingHost}.
                {:else}
                  Network status, traffic, world view, CLUSTER, Wi-Fi and Ethernet echo
                  {settings.network.pingHost} to tell whether the internet answers. An IPv4 address only.
                {/if}
              </p>
            </section>

            <section>
              <h3>git</h3>
              <div class="row">
                <span>open files with</span>
                <code class="command" data-testid="settings-git-open"
                  >{settings.git.openCommand || "the system's own application"}</code
                >
                <button type="button" class="link" onclick={() => void window.elecdex.settings.openFile()}>
                  edit in settings.json…
                </button>
              </div>
              <!-- Set in the file only, as the launcher's entries are: a command the page could
                   change is a program the page could start. -->
              <p class="note">
                A double-clicked file opens with <code>git.openCommand</code>; {'{file}'} and {'{line}'} are
                filled in, as in <code>code -g "{'{file}'}:{'{line}'}"</code>. It runs as a program, never
                through a shell.
              </p>
            </section>

            <section>
              <h3>chip-8</h3>
              <label class="row">
                <span>show the core</span>
                <input
                  type="checkbox"
                  checked={settings.chip8.core}
                  onchange={(e) => patch({ chip8: { core: e.currentTarget.checked } })}
                  data-testid="settings-chip8-core"
                />
              </label>
              <label class="row">
                <span>buzzer volume</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={Math.round(settings.chip8.volume * 100)}
                  disabled={!settings.sound.enabled}
                  onchange={(e) => patch({ chip8: { volume: Number(e.currentTarget.value) / 100 } })}
                  data-testid="settings-chip8-volume"
                />
                <output>{Math.round(settings.chip8.volume * 100)}%</output>
              </label>
              <p class="note">
                The core is the machine's registers and the code it runs, beside the screen; a pane can
                still show or hide it. The buzzer is silent while interface sounds are off.
              </p>
            </section>

            <section>
              <h3>elec-16</h3>
              <label class="row">
                <span>buzzer volume</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={Math.round(settings.elec16.volume * 100)}
                  disabled={!settings.sound.enabled}
                  onchange={(e) => patch({ elec16: { volume: Number(e.currentTarget.value) / 100 } })}
                  data-testid="settings-elec16-volume"
                />
                <output>{Math.round(settings.elec16.volume * 100)}%</output>
              </label>
              <label class="row">
                <span>skin of a new pane</span>
                <select
                  value={settings.elec16.skin}
                  onchange={(e) => patch({ elec16: { skin: e.currentTarget.value as Elec16SkinId } })}
                  data-testid="settings-elec16-skin"
                >
                  {#each ELEC16_SKINS as id (id)}
                    <option value={id}>{id}</option>
                  {/each}
                </select>
              </label>
              <p class="note">BEEP is silent while interface sounds are off. A pane keeps the skin it was given.</p>
            </section>

            <section>
              <h3>layouts</h3>
              <label class="row">
                <span>ask before switching layout</span>
                <input
                  type="checkbox"
                  checked={settings.layout.confirmSwitch}
                  onchange={(e) => patch({ layout: { confirmSwitch: e.currentTarget.checked } })}
                  data-testid="settings-confirm-switch"
                />
              </label>
              <p class="note">
                Applying a saved layout replaces the workspace, which ends the shells of the panes
                it replaces. The question is only asked while shells are open.
              </p>
            </section>

            <section>
              <h3>launcher</h3>
              <label class="row">
                <span>list installed applications</span>
                <input
                  type="checkbox"
                  checked={settings.launcher.showSystem}
                  onchange={(e) => patch({ launcher: { showSystem: e.currentTarget.checked } })}
                  data-testid="settings-launcher-system"
                />
              </label>
              <p class="note">
                {settings.launcher.items.length} entries of your own. Add them under
                <code>launcher.items</code> in settings.json.
              </p>
            </section>

            <section data-testid="settings-steam">
              <h3>steam</h3>
              <div class="row">
                <span>steam folder</span>
                <code class="steam-root" data-testid="settings-steam-root">
                  {settings.steam.root === '' ? 'found by itself' : homeShown(settings.steam.root, home.path, home.ignoreCase)}
                </code>
                <button type="button" class="link" onclick={chooseSteamRoot} data-testid="settings-steam-choose">choose…</button>
                <button
                  type="button"
                  class="link"
                  disabled={settings.steam.root === ''}
                  onclick={() => {
                    steamProblem = null
                    void window.elecdex.steam.clearRoot()
                  }}
                  data-testid="settings-steam-clear"
                >
                  clear
                </button>
              </div>
              <p class="note" class:problem={steamProblem !== null} data-testid="settings-steam-note">
                {#if steamProblem !== null}
                  {steamProblem}: choose the folder Steam is installed in.
                {:else}
                  Only if the STEAM pane does not find Steam: it looks here first, then in Steam's usual places.
                {/if}
              </p>
              <label class="row">
                <span>pictures</span>
                <select
                  value={settings.steam.look}
                  onchange={(e) => patch({ steam: { look: e.currentTarget.value as SteamLook } })}
                  data-testid="settings-steam-look"
                >
                  <option value="icon">icon</option>
                  <option value="cover">cover</option>
                  <option value="logo">logo</option>
                </select>
              </label>
            </section>

            <section>
              <h3>web panes</h3>
              <label class="row">
                <span>tint pages in the theme's colour</span>
                <input
                  type="checkbox"
                  checked={settings.web.tint}
                  onchange={(e) => patch({ web: { tint: e.currentTarget.checked } })}
                  data-testid="settings-web-tint"
                />
              </label>
              <p class="note">
                The browser, YouTube and X panes. Off shows sites in their own colours, which is
                easier to read and watch; the Business themes never tint. Each pane has the same
                switch beside its address, and follows this one until it is used.
              </p>
              <div class="row">
                <span>the web panes share one sign-in for each site</span>
                <ConfirmButton
                  label="sign out of all sites"
                  action="sign out"
                  title="Delete the web panes' cookies, storage and cache"
                  testid="settings-web-clear"
                  onconfirm={() => void window.elecdex.web.clearData().then(() => (webCleared = true))}
                />
              </div>
              {#if webCleared}
                <p class="note" data-testid="settings-web-cleared">Signed out. Reload a pane to see it.</p>
              {/if}
            </section>
          {:else if section === 'window'}
            {@const toggleChord = bindings['window.toggle']}
            {@const toggleClash = clashes['window.toggle']}
            {@const shortcutProblem =
              settings.window.globalShortcut && bgState !== null ? SHORTCUT_PROBLEMS[bgState.shortcut.state] : undefined}
            {@const wantedDisplay = settings.window.display}
            {@const missingDisplay =
              displayList !== null && wantedDisplay !== null && wantedDisplay > displayList.displays.length}
            <section>
              <h3>display</h3>
              {#if displayList !== null && !displayList.placeable}
                <p class="note" data-testid="settings-display-note">
                  A Wayland session places every window itself, so elecdex opens where the desktop
                  puts it.
                </p>
              {:else if displayList !== null}
                <div class="row">
                  <label for="settings-display-field">open on</label>
                  <select
                    id="settings-display-field"
                    value={wantedDisplay === null ? '' : String(wantedDisplay)}
                    onchange={(e) => setDisplay(e.currentTarget.value)}
                    data-testid="settings-display"
                  >
                    <option value="">primary display</option>
                    {#each displayList.displays as d (d.number)}
                      <option value={String(d.number)}
                        >{d.number} · {d.label} · {d.width}×{d.height}{d.primary ? ' · primary' : ''}</option
                      >
                    {/each}
                    {#if missingDisplay}
                      <option value={String(wantedDisplay)}>{wantedDisplay} · not connected</option>
                    {/if}
                  </select>
                </div>
                {#if missingDisplay}
                  <p class="note problem" data-testid="settings-display-note">
                    Display {wantedDisplay} is not connected, so elecdex opens on the primary display
                    until it is. A change takes effect the next time elecdex starts.
                  </p>
                {:else}
                  <p class="note" data-testid="settings-display-note">
                    Takes effect the next time elecdex starts. Displays are counted from the left;
                    <code>--monitor=N</code> chooses one for a single launch.
                  </p>
                {/if}
              {/if}
            </section>
            {#if backgroundOffered(capabilities)}
            <section>
              <h3>window</h3>
              {#if capabilities.tray}
                <label class="row">
                  <span>show an icon in {trayName(platform)}</span>
                  <input
                    type="checkbox"
                    checked={settings.window.trayIcon}
                    onchange={(e) => patch({ window: { trayIcon: e.currentTarget.checked } })}
                    data-testid="settings-tray-icon"
                  />
                </label>
              {/if}
              {#if capabilities.minimizeToTray}
                <label class="row">
                  <span>minimize to {trayName(platform)}</span>
                  <input
                    type="checkbox"
                    checked={settings.window.minimizeToTray}
                    onchange={(e) => patch({ window: { minimizeToTray: e.currentTarget.checked } })}
                    data-testid="settings-minimize-to-tray"
                  />
                </label>
              {/if}
              {#if capabilities.closeToTray}
                <label class="row">
                  <span>keep running in {trayName(platform)} when the window is closed</span>
                  <input
                    type="checkbox"
                    checked={settings.window.closeToTray}
                    onchange={(e) => patch({ window: { closeToTray: e.currentTarget.checked } })}
                    data-testid="settings-close-to-tray"
                  />
                </label>
              {/if}
              {#if capabilities.staysWithoutWindow}
                <p class="note" data-testid="settings-stays-note">
                  Closing the window leaves elecdex running, as macOS apps do, and it comes back from
                  the Dock. The icon above is another way to reach it.
                </p>
              {:else if capabilities.tray}
                <p class="note">
                  Open or quit elecdex from its icon there.
                  {#if platform === 'win32'}Windows may keep a new icon under the ^ on the taskbar.{/if}
                  {#if platform === 'linux'}Some desktops need an extension before it appears; starting
                    elecdex again always brings the window back.{/if}
                </p>
              {:else}
                <p class="note" data-testid="settings-no-tray-note">
                  This desktop has nowhere to put an icon, so elecdex does not offer to put the window
                  where nothing could bring it back.
                </p>
              {/if}
              <div class="row">
                <label class="choice">
                  <input
                    type="checkbox"
                    checked={settings.window.globalShortcut}
                    disabled={toggleChord === null || !capabilities.globalShortcut}
                    onchange={(e) => void changeGlobalShortcut({ window: { globalShortcut: e.currentTarget.checked } })}
                    data-testid="settings-global-shortcut"
                  />
                  show or hide elecdex from any app with
                </label>
                <button
                  type="button"
                  class="chord"
                  class:recording={recording === 'window.toggle'}
                  class:custom={'window.toggle' in settings.keybindings}
                  onclick={() => (recording === 'window.toggle' ? stopRecording() : startRecording('window.toggle'))}
                  data-testid="settings-global-shortcut-chord"
                >
                  {recording === 'window.toggle' ? 'press keys…' : toggleChord === null ? 'none' : formatChord(toggleChord, keyLabels.map)}
                </button>
                <button
                  type="button"
                  class="link"
                  title={`Default: ${formatChord(defaultChord('window.toggle'), keyLabels.map)}`}
                  disabled={!('window.toggle' in settings.keybindings)}
                  onclick={() => setBinding('window.toggle', undefined)}
                  data-testid="settings-global-shortcut-reset"
                >
                  default
                </button>
                {#if recording === 'window.toggle' && refusal}
                  <span class="warn">{refusal}</span>
                {:else if globalRefusal ?? shortcutProblem}
                  <span class="warn" data-testid="settings-global-shortcut-problem">{globalRefusal ?? shortcutProblem}</span>
                {:else if toggleClash}
                  <span class="warn">{clashNote(toggleClash)}</span>
                {:else if globalShares !== null}
                  <span class="warn" data-testid="settings-global-shortcut-shared">
                    taken from {labelOf(globalShares)}
                  </span>
                {/if}
              </div>
              {#if capabilities.globalShortcut}
                <p class="note">
                  Off until you turn it on, since the keys then work in every app. elecdex in front is
                  put away; anywhere else, it comes to the front.
                </p>
              {:else}
                <p class="note problem" data-testid="settings-no-shortcut-note">
                  A Wayland session keeps system-wide shortcuts to itself, so this one would never
                  arrive. Set it in the desktop's own keyboard settings instead.
                </p>
              {/if}
            </section>
            {/if}

            {#if capabilities.launchAtLogin}
              <section>
                <h3>startup</h3>
                <label class="row">
                  <span>launch elecdex when {signInName(platform)}</span>
                  <input
                    type="checkbox"
                    checked={launchAtLogin}
                    disabled={bgState === null || !bgState.loginItem.available}
                    onchange={(e) => void setLaunchAtLogin(e.currentTarget.checked)}
                    data-testid="settings-launch-at-login"
                  />
                </label>
                {#if capabilities.launchHidden}
                  <label class="row">
                    <span>start in the background</span>
                    <input
                      type="checkbox"
                      checked={settings.window.startInBackground}
                      disabled={!launchAtLogin}
                      onchange={(e) => patch({ window: { startInBackground: e.currentTarget.checked } })}
                      data-testid="settings-start-in-background"
                    />
                  </label>
                {/if}
                {#if bgState !== null && !bgState.loginItem.available}
                  <p class="note" data-testid="settings-launch-note">Only in the installed app.</p>
                {:else if bgState?.loginItem.disabledByOs}
                  <p class="note problem" data-testid="settings-launch-note">
                    Turned off in {loginItemPlace(platform)}. Tick the box to turn it on again.
                  </p>
                {:else if capabilities.launchHidden}
                  <p class="note">
                    In the background, elecdex starts with only its icon in {trayName(platform)}.
                  </p>
                {:else}
                  <p class="note" data-testid="settings-launch-note">
                    macOS starts the app itself; it has no way to ask for a hidden window.
                  </p>
                {/if}
              </section>
            {/if}
          {:else if section === 'keyboard'}
            <section>
              <h3>shortcuts</h3>
              <p class="note">
                Click a shortcut and press the new keys. It needs Ctrl (Cmd), Alt or a function key, so
                the shell keeps every other key.
              </p>
              <table class="keys">
                <tbody>
                  {#each actions as action (action.id)}
                    {@const chord = bindings[action.id]}
                    {@const clash = clashes[action.id]}
                    <tr data-testid="keybinding" data-action={action.id}>
                      <th scope="row">{action.label}</th>
                      <td>
                        <button
                          type="button"
                          class="chord"
                          class:recording={recording === action.id}
                          class:custom={action.id in settings.keybindings}
                          onclick={() => (recording === action.id ? stopRecording() : startRecording(action.id))}
                          data-testid="keybinding-chord"
                        >
                          {recording === action.id ? 'press keys…' : chord === null ? 'none' : formatChord(chord, keyLabels.map)}
                        </button>
                      </td>
                      <td class="state">
                        {#if recording === action.id && refusal}
                          <span class="warn">{refusal}</span>
                        {:else if clash}
                          <span class="warn" data-testid="keybinding-conflict">{clashNote(clash)}</span>
                        {/if}
                      </td>
                      <td class="actions">
                        <button
                          type="button"
                          title="Remove this shortcut"
                          disabled={chord === null}
                          onclick={() => setBinding(action.id, null)}
                          data-testid="keybinding-clear">clear</button
                        >
                        <button
                          type="button"
                          title={`Default: ${formatChord(action.chord)}`}
                          disabled={!(action.id in settings.keybindings)}
                          onclick={() => setBinding(action.id, undefined)}
                          data-testid="keybinding-reset">default</button
                        >
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
              <div class="row end">
                <ConfirmButton
                  label="reset all shortcuts"
                  action="reset"
                  title="Restore every default shortcut in this list"
                  testid="keybindings-reset-all"
                  onconfirm={resetAppShortcuts}
                />
              </div>
            </section>
          {:else if section === 'alerts'}
            <section>
              <h3>earthquakes and tsunamis</h3>
              <label class="row">
                <span>source</span>
                <select
                  value={settings.quakes.source}
                  onchange={(e) =>
                    patch({ quakes: { source: e.currentTarget.value as Settings['quakes']['source'] } })}
                  data-testid="settings-quakes-source"
                >
                  <option value="auto">automatic ({quakeSource === 'jma' ? 'Japan' : 'world'}, from the time zone)</option>
                  <option value="jma">Japan · Japan Meteorological Agency</option>
                  <option value="usgs">world · USGS, tsunamis from NOAA</option>
                </select>
              </label>
              <p class="note" data-testid="settings-quakes-about">
                {quakeSource === 'jma'
                  ? "Earthquakes in and around Japan by maximum intensity (shindo), and JMA's tsunami warnings and advisories."
                  : "Earthquakes of magnitude 4.5 and up around the world from the USGS, and the tsunami warnings, watches and advisories of NOAA's Pacific and National Tsunami Warning Centers."}
                Checked every minute while alerts are on or a quakes pane is open. Reports come a minute or
                more after the shaking: this is not an earthquake early warning.
              </p>
              <label class="row">
                <span>alerts</span>
                <input
                  type="checkbox"
                  checked={settings.quakes.notify}
                  onchange={(e) => patch({ quakes: { notify: e.currentTarget.checked } })}
                  data-testid="settings-quakes-notify"
                />
              </label>
              {#if quakeSource === 'jma'}
                <label class="row">
                  <span>earthquakes at a maximum intensity of</span>
                  <select
                    value={settings.quakes.minIntensity}
                    disabled={!settings.quakes.notify}
                    onchange={(e) =>
                      patch({ quakes: { minIntensity: e.currentTarget.value as Settings['quakes']['minIntensity'] } })}
                    data-testid="settings-quakes-intensity"
                  >
                    {#each INTENSITIES as intensity (intensity)}
                      <option value={intensity}>{intensityLabel(intensity, 'en')} ({intensityLabel(intensity, 'ja')}) or stronger</option>
                    {/each}
                  </select>
                </label>
              {:else}
                <label class="row">
                  <span>earthquakes of magnitude</span>
                  <select
                    value={String(settings.quakes.minMagnitude)}
                    disabled={!settings.quakes.notify}
                    onchange={(e) =>
                      patch({ quakes: { minMagnitude: Number(e.currentTarget.value) } })}
                    data-testid="settings-quakes-magnitude"
                  >
                    <!-- A value set by hand in settings.json, off the offered steps, is shown as it is. -->
                    {#each magnitudeChoices as magnitude (magnitude)}
                      <option value={String(magnitude)}>M{magnitude.toFixed(1)} or greater</option>
                    {/each}
                  </select>
                </label>
              {/if}
              <label class="row">
                <span>tsunami warnings, watches and advisories</span>
                <input
                  type="checkbox"
                  checked={settings.quakes.tsunami}
                  disabled={!settings.quakes.notify}
                  onchange={(e) => patch({ quakes: { tsunami: e.currentTarget.checked } })}
                  data-testid="settings-quakes-tsunami"
                />
              </label>
              <label class="row">
                <span>system notification when elecdex is not in front</span>
                <input
                  type="checkbox"
                  checked={settings.quakes.system}
                  disabled={!settings.quakes.notify}
                  onchange={(e) => patch({ quakes: { system: e.currentTarget.checked } })}
                  data-testid="settings-quakes-system"
                />
              </label>
              <label class="row">
                <span>alert sound (with interface sounds on)</span>
                <input
                  type="checkbox"
                  checked={settings.quakes.sound}
                  disabled={!settings.quakes.notify}
                  onchange={(e) => patch({ quakes: { sound: e.currentTarget.checked } })}
                  data-testid="settings-quakes-sound"
                />
              </label>
            </section>
          {:else if section === 'ai'}
            <AiSettings />
          {:else if section === 'plugins'}
            <PluginSettings />
          {:else}
            <section>
              <h3>updates</h3>
              <p class="note">
                elecdex {version}. The check asks GitHub for the latest release, once a day; nothing is
                downloaded or installed.
              </p>
              <label class="row">
                <span>check for updates daily</span>
                <input
                  type="checkbox"
                  checked={settings.updates.check}
                  onchange={(e) => patch({ updates: { check: e.currentTarget.checked } })}
                  data-testid="settings-updates-check"
                />
              </label>
              <div class="row">
                <span class="status" data-testid="settings-updates-status" data-state={updates.status.state}>
                  {describeUpdate(updates.status)}
                </span>
                <button type="button" class="link" disabled={checking} onclick={() => void checkNow()} data-testid="settings-updates-now">
                  check now
                </button>
                {#if updates.status.state === 'available'}
                  {@const url = updates.status.url}
                  <button type="button" class="link" onclick={() => void window.elecdex.system.openExternal(url)}>
                    open release page
                  </button>
                {/if}
              </div>
            </section>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 900;
  display: grid;
  place-items: center;
  background: rgb(0 0 0 / 0.55);
}

.dialog {
  --crt-duration: 380ms;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  width: min(52rem, 92vw);
  height: min(36rem, 84vh);
  background: var(--app-bg);
  outline: none;
}

.body {
  display: grid;
  grid-template-columns: 9rem 1fr;
  gap: var(--space-4);
  min-height: 0;
  flex: 1;
  padding: var(--space-3);
}

.sections {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.sections .spacer {
  flex: 1;
}

.sections button {
  padding: var(--space-1) var(--space-2);
  border: 0;
  border-left: 2px solid transparent;
  background: transparent;
  color: var(--text-muted);
  font-family: var(--font-ui);
  font-size: var(--step-0);
  letter-spacing: var(--tracking-wide);
  text-align: left;
  text-transform: uppercase;
  cursor: pointer;
}

.sections button:hover,
.sections button.active {
  color: var(--accent);
}

.sections button.active {
  border-left-color: var(--accent);
  background: var(--accent-faint);
}

.sections .file,
.sections .close {
  font-size: var(--step--1);
}

.sections .file {
  text-transform: none;
}

.content {
  min-height: 0;
  overflow-y: auto;
  padding-right: var(--space-2);
  scrollbar-width: thin;
  scrollbar-color: var(--accent-dim) transparent;
}

section + section {
  margin-top: var(--space-4);
}

h3 {
  margin: 0 0 var(--space-2);
  padding-bottom: var(--space-1);
  border-bottom: 1px solid var(--panel-rule);
  font-family: var(--font-display);
  font-size: var(--step-0);
  font-weight: 400;
  letter-spacing: var(--tracking-wider);
  text-transform: uppercase;
  color: var(--accent-strong);
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  min-height: 1.9rem;
  font-family: var(--font-ui);
  font-size: var(--step--1);
  letter-spacing: var(--tracking-wide);
  text-transform: uppercase;
  color: var(--text);
}

.row > span:first-child,
.row > label:first-child {
  min-width: 11rem;
  color: var(--text-muted);
}

.row.end {
  justify-content: flex-end;
  margin-top: var(--space-2);
}

.choice {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  cursor: pointer;
}

input[type='checkbox'],
input[type='radio'],
input[type='range'] {
  margin: 0;
  accent-color: var(--accent);
}

select {
  background: var(--app-bg);
  color: var(--text);
  border: 1px solid var(--panel-border);
  font: inherit;
  text-transform: none;
  padding: 0 var(--space-1);
}

output {
  min-width: 3ch;
  color: var(--text-muted);
}

input.path {
  flex: 1;
  min-width: 12rem;
  padding: 0 var(--space-1);
  border: 1px solid var(--panel-border);
  background: var(--app-bg);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: var(--step--1);
  letter-spacing: 0;
  text-transform: none;
}

input.path:focus {
  border-color: var(--accent);
  outline: none;
}

.steam-root {
  min-width: 0;
  overflow-wrap: anywhere;
  text-transform: none;
}

.note.problem {
  color: var(--warn);
}

/* Theme files the themes folder holds but that could not be read. */
.problems {
  margin: 0 0 var(--space-2);
  padding: 0;
  list-style: none;
  color: var(--warn);
  font-family: var(--font-ui);
  font-size: var(--step--1);
  line-height: 1.5;
}

.problems .file-name {
  font-family: var(--font-mono);
}

.problems .why {
  color: var(--text-muted);
}

.note {
  margin: 0 0 var(--space-2);
  color: var(--text-muted);
  font-size: var(--step--1);
  line-height: 1.5;
}

code {
  font-family: var(--font-mono);
  color: var(--text);
}

.command {
  overflow: hidden;
  flex: 1;
  min-width: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

button.link,
.actions button {
  padding: 0 var(--space-2);
  border: 1px solid var(--panel-border);
  background: transparent;
  color: var(--text-muted);
  font-family: var(--font-ui);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide);
  text-transform: uppercase;
  cursor: pointer;
}

button.link:hover:not(:disabled),
.actions button:hover:not(:disabled) {
  color: var(--accent);
  border-color: var(--accent);
}

button:disabled {
  opacity: 0.4;
  cursor: default;
}

.keys {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--font-ui);
  font-size: var(--step--1);
}

/* Sized by the longest action name, so none runs into its shortcut. */
.keys th {
  width: 1%;
  white-space: nowrap;
  padding: var(--space-1) var(--space-3) var(--space-1) 0;
  font-weight: 400;
  text-align: left;
  text-transform: uppercase;
  letter-spacing: var(--tracking-wide);
  color: var(--text-muted);
}

.keys td {
  padding: var(--space-1) var(--space-2) var(--space-1) 0;
  border-top: 1px solid var(--panel-rule);
}

.keys th {
  border-top: 1px solid var(--panel-rule);
}

.chord {
  min-width: 9rem;
  padding: 0.1rem var(--space-2);
  border: 1px solid var(--panel-border);
  background: transparent;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: var(--step--1);
  text-align: left;
  cursor: pointer;
}

.chord.custom {
  border-color: var(--accent);
  color: var(--accent-strong);
}

.chord.recording {
  border-color: var(--accent);
  background: var(--accent-faint);
  color: var(--accent-strong);
  animation: blink 1s steps(2, start) infinite;
  animation-play-state: var(--ambient-play-state);
}

@keyframes blink {
  to {
    border-color: transparent;
  }
}

.state {
  width: 100%;
}

.warn {
  color: var(--warn);
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide);
  text-transform: uppercase;
}

.actions {
  white-space: nowrap;
}

.actions button + button {
  margin-left: var(--space-1);
}

.status {
  flex: 1;
  min-width: 0;
  color: var(--text);
  text-transform: none;
  letter-spacing: 0;
}
</style>
