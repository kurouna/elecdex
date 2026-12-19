import { z } from 'zod'
import { isAgentSource } from './agents.js'
import { AI_LIMITS, AiProviderSchema } from './ai.js'
import { MAX_DISPLAY_NUMBER } from './display.js'
import { DEFAULT_ECHO_HOST, isEchoHost } from './echo-host.js'
import { defaultElecSettings, ElecSettingsSchema } from './elec.js'
import { ELEC16_SKINS } from './elec16-units.js'
import {
  DEFAULT_INITIAL_LINES,
  DEFAULT_KEEP_LINES,
  INITIAL_LINES,
  KEEP_LINES,
} from './logwatch/types.js'
import { PLUGIN_ID, type PluginSettings, PluginSettingsSchema } from './plugins.js'
import { INTENSITIES, MAGNITUDES } from './quakes.js'
import { SteamLookSchema, SteamSettingsSchema } from './steam/schemas.js'
import { DEFAULT_THEME_ID } from './theme.js'
import { TRANSLATE_DEFAULTS, TranslateSettingsSchema } from './translate/settings.js'

/**
 * User settings, kept in settings.json under userData.
 *
 * Every field has a default, so an empty or partial file is valid and a newer
 * build can add settings without a migration. The file may be edited by hand
 * while the app runs; main watches it and pushes the result.
 */

export const SETTINGS_VERSION = 1

/** A launcher entry the user adds by hand. */
export const LauncherItemSchema = z.object({
  name: z.string().min(1).max(80),
  /**
   * What to start: an http(s) URL, or a path to a program, document, folder or
   * shortcut. With `args`, the path is run as a program with those arguments.
   */
  target: z.string().min(1).max(2048),
  args: z.array(z.string().max(2048)).max(64).optional(),
})
export type LauncherItem = z.infer<typeof LauncherItemSchema>

/** LINK as a new install has it: on, the AI off, CART on. */
const LINK_DEFAULT = { on: true, ai: { on: false, provider: '' }, cart: { on: true } }

/**
 * LINK's settings from before its services each had a switch: the one `on` was the AI's. It
 * becomes the AI's own, and LINK as a whole comes on - so a user who had LINK on keeps the AI
 * on, and one who had it off has nothing new going out (docs/elec16-play.md section 1).
 */
export function linkSettings(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null) return raw
  const r = raw as { on?: unknown; ai?: unknown; cart?: unknown }
  const ai = typeof r.ai === 'object' && r.ai !== null ? (r.ai as Record<string, unknown>) : {}
  if (r.cart !== undefined || 'on' in ai) return raw
  return { ...r, on: true, ai: { ...ai, on: r.on === true } }
}

/** The shells' type size: where it starts, and how small and large it goes. */
export const TERMINAL_FONT = { base: 13, min: 8, max: 32 } as const

/**
 * The panes whose reading text Ctrl+Shift+= and Ctrl+Shift+- size, by widget id, as they do
 * the shells' type: what is read at length there - an answer, a council's ballots, a text
 * and its translation, an article's headline and summary. Their frames, labels and stages keep
 * the sizes they are designed at.
 */
export const READING_PANES = ['aichat', 'elec', 'translate', 'rss'] as const
export type ReadingPane = (typeof READING_PANES)[number]

/** How long snooze puts a task off, and how early a reminder may come, in minutes. */
export const SNOOZE_MINUTES = { min: 1, max: 1440 } as const
export const LEAD_MINUTES = { min: 0, max: 1440 } as const

/** A reading pane's scale, in percent of its designed size: where it starts, its range, its step. */
export const READING_SCALE = { base: 100, min: 80, max: 200, step: 10 } as const

const readingScale = z
  .number()
  .int()
  .min(READING_SCALE.min)
  .max(READING_SCALE.max)
  .catch(READING_SCALE.base)
  .default(READING_SCALE.base)

const READING_DEFAULT = {
  aichat: READING_SCALE.base,
  elec: READING_SCALE.base,
  translate: READING_SCALE.base,
  rss: READING_SCALE.base,
}

/**
 * The CLOCK pane's face when none is chosen: the world's time zones beside the time (user
 * decision 2026-11-22, after WEEK on 2026-11-21).
 */
export const DEFAULT_CLOCK_FACE = 'longitude'

const NETWORK_DEFAULT = { pingHost: DEFAULT_ECHO_HOST }

const displayNumber = z.number().int().min(1).max(MAX_DISPLAY_NUMBER)

export const SettingsSchema = z.object({
  version: z.literal(SETTINGS_VERSION).default(SETTINGS_VERSION),
  /** Theme id; an id no theme has falls back to the default theme. */
  theme: z.string().max(40).default(DEFAULT_THEME_ID),
  sound: z
    .object({
      enabled: z.boolean().default(true),
      /** 0 to 1. */
      volume: z.number().min(0).max(1).default(0.5),
    })
    .default({ enabled: true, volume: 0.5 }),
  /** 'system' follows the OS reduced-motion setting. */
  motion: z.enum(['system', 'full', 'reduced']).default('system'),
  terminal: z
    .object({
      /**
       * The folder a new shell starts in. Empty for the home folder; "~" stands for
       * it at the start of a path. A folder that does not exist starts the shell at
       * home instead (main/pty/start-directory.ts).
       */
      startDirectory: z.string().max(1024).default(''),
      /** The shells' type size, in pixels: Ctrl+Shift+= and Ctrl+Shift+- step it. */
      fontSize: z
        .number()
        .int()
        .min(TERMINAL_FONT.min)
        .max(TERMINAL_FONT.max)
        .catch(TERMINAL_FONT.base)
        .default(TERMINAL_FONT.base),
      /** Ask before pasting text of more than one line: each line break would run a command. */
      confirmPaste: z.boolean().catch(true).default(true),
      /** What a bell (BEL) from the shell does: a flash of the pane, the sound, both or nothing. */
      bell: z.enum(['both', 'flash', 'sound', 'off']).catch('both').default('both'),
      /**
       * Windows: send keys as Windows key events when the console asks (win32-input-mode), so
       * Ctrl+Space, Ctrl+/ and the like reach console programs as the keys they are. Off sends
       * them as text, as before (widgets/terminal/win32-input.ts).
       */
      win32InputMode: z.boolean().catch(true).default(true),
    })
    .default({
      startDirectory: '',
      fontSize: TERMINAL_FONT.base,
      confirmPaste: true,
      bell: 'both',
      win32InputMode: true,
    }),
  /** Each reading pane's type scale, in percent: kept per kind of pane, as the shells' size is. */
  reading: z
    .object({
      aichat: readingScale,
      elec: readingScale,
      translate: readingScale,
      rss: readingScale,
    })
    .catch(READING_DEFAULT)
    .default(READING_DEFAULT),
  launcher: z
    .object({
      /** List the platform's own applications (Start Menu, /Applications, .desktop files). */
      showSystem: z.boolean().default(true),
      items: z.array(LauncherItemSchema).max(200).default([]),
    })
    .default({ showSystem: true, items: [] }),
  /**
   * The STEAM pane (docs/steam.md §4.4): `root`, Steam's folder looked in first (empty: only the
   * usual places), written by main alone from the OS's folder dialog; `look`, the tiles' pictures.
   */
  steam: SteamSettingsSchema,
  /**
   * Shortcut overrides by action id: a chord such as "Ctrl+Shift+KeyA", or null
   * for none. Actions not listed keep their default. An unusable chord, or an
   * action this build does not know (written by a newer one), is ignored rather
   * than failing the whole file.
   */
  keybindings: z
    .record(z.string().max(60), z.string().max(40).nullable())
    .refine((map) => Object.keys(map).length <= 64, 'too many shortcut overrides')
    .default({}),
  /**
   * Running in the background (shared/background.ts), as far as this machine can:
   * `backgroundCapabilities` decides what is offered, and main ignores an option
   * the machine cannot do. All off by default: each is the user's explicit
   * choice. Whether elecdex launches at sign-in is not kept here - the platform
   * holds it, and the user can turn it off there too.
   */
  window: z
    .object({
      /**
       * Show the icon outside the window (the notification area, the menu bar)
       * whether or not the window is ever put away there. On macOS, where
       * closing and minimising belong to the platform, this is the whole of what
       * the icon is for.
       */
      trayIcon: z.boolean().default(false),
      /** Minimising hides the window to the notification area. */
      minimizeToTray: z.boolean().default(false),
      /** Closing the window hides it to the notification area, and elecdex keeps running. */
      closeToTray: z.boolean().default(false),
      /** The window.toggle shortcut works from every app. */
      globalShortcut: z.boolean().default(false),
      /** Launched at sign-in, elecdex starts hidden in the notification area. */
      startInBackground: z.boolean().default(false),
      /**
       * The display elecdex opens on (issue #48), counted from the left from 1
       * (shared/display.ts), or null for the primary display. Read at launch only;
       * `--monitor=N` wins for one launch. Not usable reads as null, alone.
       */
      display: displayNumber.nullable().catch(null).default(null),
    })
    .default({
      trayIcon: false,
      minimizeToTray: false,
      closeToTray: false,
      globalShortcut: false,
      startInBackground: false,
      display: null,
    }),
  /** The workspace layout, and the saved arrangements (shared/layouts.ts). */
  layout: z
    .object({
      /**
       * Ask before applying a saved layout while shells are open. Applying one
       * replaces the workspace, which ends those shells, so the default is to
       * ask; the question carries the way to stop asking.
       */
      confirmSwitch: z.boolean().default(true),
    })
    .default({ confirmSwitch: true }),
  /** Web panes (browser, YouTube, X): docs/architecture.md section 5.4. */
  web: z
    .object({
      /**
       * Draw pages in the theme's accent, as the launcher's icons are, unless a pane
       * says otherwise with its own switch. Off by default: a tinted site is harder to
       * read and watch than the HUD around it. Themes that keep icons in their own
       * colours (Business) never tint.
       */
      tint: z.boolean().default(false),
    })
    .default({ tint: false }),
  /**
   * The network panes' internet echo (issue #47): its host, an IPv4 address (shared/echo-host.ts),
   * for where 1.1.1.1 does not answer. A host that is not usable reads as the default, and a
   * broken `network` costs only itself, never the rest of the file.
   */
  network: z
    .object({
      pingHost: z.string().refine(isEchoHost).catch(DEFAULT_ECHO_HOST).default(DEFAULT_ECHO_HOST),
    })
    .catch(NETWORK_DEFAULT)
    .default(NETWORK_DEFAULT),
  updates: z
    .object({
      /** Ask GitHub once a day whether a newer release exists. Nothing is downloaded. */
      check: z.boolean().default(true),
    })
    .default({ check: true }),
  /**
   * Earthquakes and tsunamis: where they are read from, and the alerts. Alerts are
   * off by default: while on, main checks the source every minute, whether or not
   * a quakes pane is open.
   */
  quakes: z
    .object({
      /** JMA for Japan, the USGS for the world, or auto: Japan when the system is set up for it. */
      source: z.enum(['auto', 'jma', 'usgs']).default('auto'),
      notify: z.boolean().default(false),
      /** Japan: the weakest maximum intensity (shindo) that is announced. */
      minIntensity: z.enum(INTENSITIES).default('5-'),
      /**
       * The world: the smallest magnitude that is announced. The dialog offers MAGNITUDES;
       * any value in range is kept, so a hand edit such as 6.2 does not invalidate the file.
       */
      minMagnitude: z.number().min(MAGNITUDES[0]).max(9).default(6),
      /** Tsunami warnings, watches and advisories, announced whatever the earthquake thresholds. */
      tsunami: z.boolean().default(true),
      /** Also a system notification, when the window is not in front. */
      system: z.boolean().default(true),
      /** An alert sound, when interface sounds are on. */
      sound: z.boolean().default(true),
    })
    .default({
      source: 'auto',
      notify: false,
      minIntensity: '5-',
      minMagnitude: 6,
      tsunami: true,
      system: true,
      sound: true,
    }),
  /**
   * AWS STATUS and GITHUB STATUS (docs/cloud-cli.md §12.5): a toast when the service's public
   * status shows an incident. On by default, unlike the quake alerts (user decision 2026-11-08):
   * the status is read only while one of the panes is shown, so placing the pane and looking at
   * it stands for the consent. No sound. Changed in the panes' ⚙, under "Every … pane".
   */
  aws: z
    .object({
      incidents: z
        .object({
          notify: z.boolean().default(true),
          /** Also a system notification, when the window is not in front. */
          system: z.boolean().default(true),
          minSeverity: z.enum(['info', 'warn', 'danger']).default('warn'),
        })
        .default({ notify: true, system: true, minSeverity: 'warn' }),
    })
    .default({ incidents: { notify: true, system: true, minSeverity: 'warn' } }),
  github: z
    .object({
      incidents: z
        .object({
          notify: z.boolean().default(true),
          system: z.boolean().default(true),
          /** GitHub's impacts: minor is warn, major and critical are danger. */
          minSeverity: z.enum(['info', 'warn', 'danger']).default('danger'),
          /** Components left out (Copilot by default: a third of the incidents are it alone). */
          skip: z.array(z.string().max(60)).max(30).default(['Copilot']),
        })
        .default({ notify: true, system: true, minSeverity: 'danger', skip: ['Copilot'] }),
    })
    .default({
      incidents: { notify: true, system: true, minSeverity: 'danger', skip: ['Copilot'] },
    }),
  /**
   * Task reminders (the tasks pane). Unlike the quake alerts these are on by default:
   * nothing is fetched for them, they only go off for deadlines the user typed in, and
   * a reminder that has to be switched on first is a reminder that is missed once.
   */
  reminders: z
    .object({
      notify: z.boolean().default(true),
      /** Also a system notification, when the window is not in front. */
      system: z.boolean().default(true),
      /** A sound, when interface sounds are on. */
      sound: z.boolean().default(true),
      /** How long "snooze" puts a task off for. */
      snoozeMinutes: z.number().int().min(SNOOZE_MINUTES.min).max(SNOOZE_MINUTES.max).default(10),
      /** Announce this many minutes before the deadline itself. */
      leadMinutes: z.number().int().min(LEAD_MINUTES.min).max(LEAD_MINUTES.max).default(0),
    })
    .default({ notify: true, system: true, sound: true, snoozeMinutes: 10, leadMinutes: 0 }),
  /**
   * The AI chat pane (shared/ai.ts): the providers the user listed, local servers and
   * hosted services alike. No key is kept here - main holds those, encrypted, in a
   * file of its own - so this file can still be copied to another machine.
   */
  ai: z
    .object({
      providers: z
        .array(AiProviderSchema)
        .max(AI_LIMITS.providers)
        .refine((list) => new Set(list.map((p) => p.id)).size === list.length, 'duplicate id')
        .default([]),
      /** Sent ahead of every conversation; empty for none. */
      systemPrompt: z.string().max(AI_LIMITS.systemPrompt).default(''),
      /**
       * When a conversation outgrows a provider's window, ask the model for a summary of
       * what stays behind. Off until the user says: it is a request they did not type.
       */
      compact: z.boolean().default(false),
    })
    .default({ providers: [], systemPrompt: '', compact: false }),
  /**
   * The AI AGENT pane (shared/agents.ts): whose records it reads. Only agents listed
   * here are read at all, and only while an AI AGENT pane is open.
   */
  agents: z
    .object({
      // An agent this build does not know (a newer build's) is left out, not a reason to
      // turn the whole list back to the default - which could switch on one turned off.
      sources: z
        .array(z.string())
        .max(8)
        .transform((ids) => [...new Set(ids.filter(isAgentSource))])
        .catch(['claude-code'])
        .default(['claude-code']),
    })
    .default({ sources: ['claude-code'] }),
  /** The git pane (shared/git.ts). */
  git: z
    .object({
      /**
       * How a double-clicked file is opened: a program and its arguments, with
       * `{file}`, `{line}` and `{dir}` filled in (`code -g "{file}:{line}"`). Run as a
       * program, never through a shell. Empty: the system's own application.
       */
      openCommand: z.string().max(1000).catch('').default(''),
    })
    .default({ openCommand: '' }),
  /** The LOG WATCH pane (docs/logwatch.md section 8): the same for every pane. */
  logWatch: z
    .object({
      /** Lines kept to scroll back through, the oldest going first. */
      keepLines: z
        .number()
        .refine((n) => (KEEP_LINES as readonly number[]).includes(n))
        .catch(DEFAULT_KEEP_LINES)
        .default(DEFAULT_KEEP_LINES),
      /** Lines read from the end when a pane opens a file, as tail -n. */
      initialLines: z
        .number()
        .refine((n) => (INITIAL_LINES as readonly number[]).includes(n))
        .catch(DEFAULT_INITIAL_LINES)
        .default(DEFAULT_INITIAL_LINES),
    })
    .default({ keepLines: DEFAULT_KEEP_LINES, initialLines: DEFAULT_INITIAL_LINES }),
  /**
   * The TRANSLATE pane (docs/translate.md section 8.2): what the engine runs with and how the pane
   * behaves. Where the engine comes from (a path, a server's address) and the licence consents are
   * not here but in main's translate/engine.json: a settings patch from the page must never make
   * main start a program or send text to a host.
   */
  translate: TranslateSettingsSchema.default(TRANSLATE_DEFAULTS),
  /**
   * The CLOCK pane: which face every clock pane draws. A face id the page does not know (one
   * removed later, or a hand edit) is drawn as the default face, and kept, so nothing is lost.
   */
  clock: z
    .object({
      face: z.string().min(1).max(40).catch(DEFAULT_CLOCK_FACE).default(DEFAULT_CLOCK_FACE),
    })
    .default({ face: DEFAULT_CLOCK_FACE }),
  /** The CHIP-8 pane (docs/architecture.md section 5.18). */
  chip8: z
    .object({
      /** Whether a new CHIP-8 pane shows its CORE view (registers and code) beside the screen. */
      core: z.boolean().catch(true).default(true),
      /** The buzzer and XO-CHIP's sound, 0 to 1: apart from the interface sounds' level. */
      volume: z.number().min(0).max(1).catch(0.5).default(0.5),
    })
    .default({ core: true, volume: 0.5 }),
  /** The ELEC-16 pane (docs/elec16.md section 8). */
  elec16: z
    .object({
      /** The buzzer (BEEP), 0 to 1: apart from the interface sounds' level. */
      volume: z.number().min(0).max(1).catch(0.5).default(0.5),
      /** The skin a new ELEC-16 pane is drawn in. */
      skin: z.enum(ELEC16_SKINS).catch('elec').default('elec'),
      /**
       * LINK (docs/elec16.md section 12, docs/elec16-play.md): on as a whole, and service by
       * service in the LINK panel - the AI off until the user turns it on (it is the one that
       * goes out, to the provider of the AI settings named here, with its key), CART on (it
       * stays in main). Settings from before had one switch, which was the AI's (`linkSettings`).
       */
      link: z.preprocess(
        linkSettings,
        z
          .object({
            on: z.boolean().catch(true).default(true),
            ai: z
              .object({
                on: z.boolean().catch(false).default(false),
                provider: z.string().max(64).catch('').default(''),
              })
              .catch({ on: false, provider: '' })
              .default({ on: false, provider: '' }),
            cart: z
              .object({ on: z.boolean().catch(true).default(true) })
              .catch({ on: true })
              .default({ on: true }),
          })
          .catch(LINK_DEFAULT)
          .default(LINK_DEFAULT),
      ),
    })
    .default({ volume: 0.5, skin: 'elec', link: LINK_DEFAULT }),
  /**
   * The ELEC system pane (shared/elec.ts): which provider and model sits in each of the
   * three seats, their standpoints, and how the council decides. The providers are the
   * AI section's; a slip in a hand edit here costs only this group.
   */
  elec: ElecSettingsSchema.catch(defaultElecSettings()).default(defaultElecSettings()),
  /**
   * Plugins by id: whether each is on, what the user agreed it may do, and its setting
   * values. A plugin never listed here is off (docs/plugins.md section 8).
   */
  plugins: z
    .record(z.string().regex(PLUGIN_ID), PluginSettingsSchema)
    .refine((map) => Object.keys(map).length <= 128, 'too many plugins')
    .default({}),
})
export type Settings = z.infer<typeof SettingsSchema>

export const defaultSettings = (): Settings => SettingsSchema.parse({})

/** A change to settings: any subset, one level deep for nested groups. */
export interface SettingsPatch {
  theme?: string
  sound?: Partial<Settings['sound']>
  motion?: Settings['motion']
  launcher?: { showSystem?: boolean }
  /** Only the look: the root is main's to write (§4.4). */
  steam?: { look?: Settings['steam']['look'] }
  terminal?: Partial<Settings['terminal']>
  reading?: Partial<Settings['reading']>
  /** Replaces the whole override map. */
  keybindings?: Settings['keybindings']
  layout?: Partial<Settings['layout']>
  window?: Partial<Settings['window']>
  updates?: Partial<Settings['updates']>
  network?: Partial<Settings['network']>
  web?: Partial<Settings['web']>
  /** `sources` replaces the whole list. */
  agents?: Partial<Settings['agents']>
  quakes?: Partial<Settings['quakes']>
  reminders?: Partial<Settings['reminders']>
  /** `incidents` replaces the whole group. */
  aws?: Partial<Settings['aws']>
  github?: Partial<Settings['github']>
  /** `providers` replaces the whole list. */
  ai?: Partial<Settings['ai']>
  /** `seats` and `personas` replace the whole list. */
  elec?: Partial<Settings['elec']>
  clock?: Partial<Settings['clock']>
  chip8?: Partial<Settings['chip8']>
  logWatch?: Partial<Settings['logWatch']>
  translate?: Partial<Settings['translate']>
  elec16?: Partial<Settings['elec16']>
  /** Per plugin id: fields to change (values and granted are replaced whole), or null to forget it. */
  plugins?: Record<string, Partial<PluginSettings> | null>
}

const merge = <T extends object>(current: T, value: unknown): T =>
  typeof value === 'object' && value !== null ? { ...current, ...value } : current

function mergePlugins(current: Settings['plugins'], value: unknown): Settings['plugins'] {
  if (typeof value !== 'object' || value === null) return current
  const next = { ...current }
  for (const [id, change] of Object.entries(value)) {
    if (change === null) delete next[id]
    else next[id] = merge(next[id] ?? PluginSettingsSchema.parse({}), change)
  }
  return next
}

const patchedHostUsable = (network: unknown): boolean =>
  typeof network !== 'object' ||
  network === null ||
  !('pingHost' in network) ||
  isEchoHost((network as { pingHost: unknown }).pingHost)

const patchedDisplayUsable = (window: unknown): boolean =>
  typeof window !== 'object' ||
  window === null ||
  !('display' in window) ||
  (window as { display: unknown }).display === null ||
  displayNumber.safeParse((window as { display: unknown }).display).success

function patchedSteamLook(current: Settings['steam'], value: unknown): Settings['steam'] {
  if (typeof value !== 'object' || value === null || !('look' in value)) return current
  const look = SteamLookSchema.safeParse((value as { look: unknown }).look)
  return look.success ? { ...current, look: look.data } : current
}

/** Applies a patch and validates the result; null if the result is invalid. */
export function applySettingsPatch(current: Settings, patch: unknown): Settings | null {
  if (typeof patch !== 'object' || patch === null) return null
  const p = patch as Record<string, unknown>
  // What was just typed is refused, not read as the default the file would fall back to.
  if (!patchedHostUsable(p.network)) return null
  if (!patchedDisplayUsable(p.window)) return null
  const merged = {
    ...current,
    ...(p.theme !== undefined ? { theme: p.theme } : {}),
    ...(p.motion !== undefined ? { motion: p.motion } : {}),
    ...(p.keybindings !== undefined ? { keybindings: p.keybindings } : {}),
    sound: merge(current.sound, p.sound),
    window: merge(current.window, p.window),
    updates: merge(current.updates, p.updates),
    network: merge(current.network, p.network),
    web: merge(current.web, p.web),
    agents: merge(current.agents, p.agents),
    layout: merge(current.layout, p.layout),
    quakes: merge(current.quakes, p.quakes),
    reminders: merge(current.reminders, p.reminders),
    aws: merge(current.aws, p.aws),
    github: merge(current.github, p.github),
    ai: merge(current.ai, p.ai),
    elec: merge(current.elec, p.elec),
    clock: merge(current.clock, p.clock),
    chip8: merge(current.chip8, p.chip8),
    logWatch: merge(current.logWatch, p.logWatch),
    // The schema keeps its six keys and drops any other: nothing of the engine's source gets in.
    translate: merge(current.translate, p.translate),
    elec16: merge(current.elec16, p.elec16),
    terminal: merge(current.terminal, p.terminal),
    reading: merge(current.reading, p.reading),
    plugins: mergePlugins(current.plugins, p.plugins),
    // Only showSystem: the launcher's own entries are edited in settings.json.
    launcher:
      typeof p.launcher === 'object' && p.launcher !== null && 'showSystem' in p.launcher
        ? { ...current.launcher, showSystem: (p.launcher as { showSystem: unknown }).showSystem }
        : current.launcher,
    // Only the look. The root names a folder main reads, so the page never sets it: it is chosen
    // in the OS's own dialog (steam.pickRoot), as the launcher's entries are kept to settings.json.
    steam: patchedSteamLook(current.steam, p.steam),
  }
  const parsed = SettingsSchema.safeParse(merged)
  return parsed.success ? parsed.data : null
}

/** The shells' type size a step larger or smaller, within its range. */
export const stepFontSize = (size: number, step: number): number =>
  Math.min(TERMINAL_FONT.max, Math.max(TERMINAL_FONT.min, Math.round(size) + step))

/**
 * A reading pane's scale a step larger (1) or smaller (-1), on the step's grid and within its
 * range: a value written by hand off the grid goes to the next mark the way it is stepped.
 */
export function stepReadingScale(scale: number, step: number): number {
  const { min, max, step: by } = READING_SCALE
  const marks = scale / by
  const next = (step > 0 ? Math.floor(marks) + 1 : Math.ceil(marks) - 1) * by
  return Math.min(max, Math.max(min, next))
}

/** A reading scale typed in, on the nearest mark of the step's grid and within its range. */
export const snapReadingScale = (scale: number): number =>
  Math.min(
    READING_SCALE.max,
    Math.max(READING_SCALE.min, Math.round(scale / READING_SCALE.step) * READING_SCALE.step),
  )

/**
 * What a number field of the settings asks for: what was typed, fitted to what the setting
 * takes, or the value kept when the field is empty or no number - Number('') is 0, and an
 * emptied field became the smallest value (found in review: the reading scales, the shells'
 * type size, the reminders' minutes). The field is then given the value back, since one fitted
 * to the value kept changes nothing that would draw it again.
 */
export function fieldNumber(
  text: string,
  current: number,
  fitTo: (typed: number) => number,
): number {
  const typed = text.trim() === '' ? Number.NaN : Number(text)
  return Number.isFinite(typed) ? fitTo(typed) : current
}

/** The scale a reading type field asks for (`fieldNumber`, snapped to the grid). */
export const readingFieldScale = (text: string, current: number): number =>
  fieldNumber(text, current, snapReadingScale)

/** A whole number of minutes within a range, for the reminders' fields. */
export const minutesWithin =
  (range: { min: number; max: number }) =>
  (typed: number): number =>
    Math.min(range.max, Math.max(range.min, Math.round(typed)))

/** The widget id as a reading pane, or null for any other pane. */
export const readingPaneOf = (widget: string | undefined): ReadingPane | null =>
  (READING_PANES as readonly string[]).includes(widget ?? '') ? (widget as ReadingPane) : null
