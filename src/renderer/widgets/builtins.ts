import type { MetricSourceId } from '@shared/metrics'
import { WEB_PRESETS, webWidgetId } from '@shared/web'
import AgentsWidget from './agents/AgentsWidget.svelte'
import AiChatWidget from './aichat/AiChatWidget.svelte'
import MixerWidget from './audio/MixerWidget.svelte'
import SpectrumWidget from './audio/SpectrumWidget.svelte'
import AwsWidget from './aws/AwsWidget.svelte'
import BatteryWidget from './battery/BatteryWidget.svelte'
import CalcWidget from './calc/CalcWidget.svelte'
import CalendarWidget from './calendar/CalendarWidget.svelte'
import Chip8Widget from './chip8/Chip8Widget.svelte'
import ClipboardWidget from './clipboard/ClipboardWidget.svelte'
import ClockWidget from './clock/ClockWidget.svelte'
import ClusterWidget from './cluster/ClusterWidget.svelte'
import ConnectionsWidget from './connections/ConnectionsWidget.svelte'
import DiskMapWidget from './diskmap/DiskMapWidget.svelte'
import DockerWidget from './docker/DockerWidget.svelte'
import ElecWidget from './elec/ElecWidget.svelte'
import Elec16Widget from './elec16/Elec16Widget.svelte'
import EthernetWidget from './ethernet/EthernetWidget.svelte'
import FilesystemWidget from './filesystem/FilesystemWidget.svelte'
import GitWidget from './git/GitWidget.svelte'
import GithubWidget from './github/GithubWidget.svelte'
import GlobeWidget from './globe/GlobeWidget.svelte'
import LauncherWidget from './launcher/LauncherWidget.svelte'
import LogWatchWidget from './logwatch/LogWatchWidget.svelte'
import MarketsWidget from './markets/MarketsWidget.svelte'
import CpuWidget from './monitor/CpuWidget.svelte'
import DiskWidget from './monitor/DiskWidget.svelte'
import GpuWidget from './monitor/GpuWidget.svelte'
import MemoryWidget from './monitor/MemoryWidget.svelte'
import NetstatWidget from './monitor/NetstatWidget.svelte'
import SysinfoWidget from './monitor/SysinfoWidget.svelte'
import ThroughputWidget from './monitor/ThroughputWidget.svelte'
import ToplistWidget from './monitor/ToplistWidget.svelte'
import NotesWidget from './notes/NotesWidget.svelte'
import NowPlayingWidget from './nowplaying/NowPlayingWidget.svelte'
import OrbitWidget from './orbit/OrbitWidget.svelte'
import QuakesWidget from './quakes/QuakesWidget.svelte'
import { registerBuiltin } from './registry.ts'
import RssWidget from './rss/RssWidget.svelte'
import SkyWidget from './sky/SkyWidget.svelte'
import SteamWidget from './steam/SteamWidget.svelte'
import TerminalWidget from './terminal/TerminalWidget.svelte'
import TimerWidget from './timer/TimerWidget.svelte'
import TodoWidget from './todo/TodoWidget.svelte'
import TranslateWidget from './translate/TranslateWidget.svelte'
import UtilityWidget from './utility/UtilityWidget.svelte'
import WeatherWidget from './weather/WeatherWidget.svelte'
import WebWidget from './web/WebWidget.svelte'
import WifiWidget from './wifi/WifiWidget.svelte'

/**
 * Registers the built-in widgets.
 *
 * `zoom` says whether a widget is brought to the front of the workspace and how
 * big it is then (layout/pane-zoom.ts). It is left out for the system strip and
 * the network status on purpose: both are a handful of figures on one or two
 * rows, and a pane of nothing around them is worse than the pane they came from.
 *
 * Imported once for its side effect, before the layout is rendered. Each
 * monitoring widget declares the metric sources it reads; PaneHost subscribes to
 * those - all of them while it is visible, only `keepWhileHidden` while it is a
 * tab behind another - which is what lets the collector stop polling anything no
 * visible widget needs.
 */

const sources = (...ids: MetricSourceId[]): readonly MetricSourceId[] => ids

registerBuiltin({
  id: 'terminal',
  title: 'terminal',
  description: 'An interactive shell. Any number can be open.',
  chrome: 'shell',
  component: TerminalWidget,
  minSize: { w: 240, h: 120 },
  multiple: true,
  zoom: 'full',
})

registerBuiltin({
  id: 'clock',
  title: 'clock',
  description: 'The time, large.',
  headless: true,
  component: ClockWidget,
  minSize: { w: 120, h: 40 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'sysinfo',
  title: 'system',
  description: 'Date, uptime, OS, power and hardware.',
  headless: true,
  component: SysinfoWidget,
  metrics: sources('os.uptime', 'os.info', 'power.battery', 'hardware.system'),
  keepWhileHidden: sources('os.info', 'hardware.system'),
  minSize: { w: 160, h: 60 },
  popup: true,
})

registerBuiltin({
  id: 'cpu',
  // Like memory and disk: the pane shows usage, the title need not say so.
  title: 'cpu',
  description: 'Per-core load charts, speed and task count.',
  component: CpuWidget,
  metrics: sources('cpu.info', 'cpu.load', 'cpu.speed', 'cpu.temperature', 'proc.list'),
  keepWhileHidden: sources('cpu.info', 'cpu.load'),
  minSize: { w: 160, h: 100 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'memory',
  title: 'memory',
  description: 'Memory and swap in use over the last minute, and now.',
  component: MemoryWidget,
  metrics: sources('mem.usage', 'mem.swap'),
  // The swap line carries mem.swap forward on mem.usage's clock: both are charted.
  keepWhileHidden: sources('mem.usage', 'mem.swap'),
  minSize: { w: 160, h: 80 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'gpu',
  title: 'gpu',
  description: 'GPU load and video memory over the last minute, and now.',
  component: GpuWidget,
  metrics: sources('gpu.usage'),
  // Its load and VRAM lines are charted.
  keepWhileHidden: sources('gpu.usage'),
  minSize: { w: 160, h: 80 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'battery',
  title: 'battery',
  description: 'Battery charge over the last two weeks, its wear, runtime and power on battery.',
  component: BatteryWidget,
  metrics: sources('power.battery', 'power.report'),
  // The live tail and, on Linux and macOS, the whole charge line are charted from
  // power.battery. The report (powercfg) is read only while the pane is seen.
  keepWhileHidden: sources('power.battery'),
  minSize: { w: 200, h: 120 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'disk',
  title: 'disk',
  description: 'How full each volume is, and disk read, write and busy time.',
  component: DiskWidget,
  metrics: sources('disk.volumes', 'disk.io'),
  minSize: { w: 160, h: 80 },
  zoom: 'panel',
  popup: true,
})

registerBuiltin({
  id: 'toplist',
  title: 'top processes',
  description: 'The busiest processes.',
  component: ToplistWidget,
  metrics: sources('proc.list'),
  minSize: { w: 160, h: 80 },
  zoom: 'panel',
  popup: true,
})

registerBuiltin({
  id: 'netstat',
  title: 'network status',
  description: 'Connection state, address and ping.',
  component: NetstatWidget,
  metrics: sources('net.interface', 'net.ping'),
  minSize: { w: 160, h: 50 },
  popup: true,
})

registerBuiltin({
  id: 'connections',
  title: 'connections',
  description: 'Every socket this machine holds, by the program holding it.',
  component: ConnectionsWidget,
  metrics: sources('net.sockets'),
  // Not kept while hidden on purpose: nothing here is charted, so a gap costs
  // nothing, and reading the socket table for a pane nobody can see does not.
  minSize: { w: 200, h: 120 },
  zoom: 'full',
  multiple: true,
  popup: true,
})

registerBuiltin({
  id: 'wifi',
  title: 'wi-fi',
  pickerTitle: 'Wi-Fi status',
  description:
    'Where a wireless connection is failing: signal, retries, echoes to the gateway and the internet, a timeline and the drops the system logged.',
  component: WifiWidget,
  metrics: sources('net.wifi', 'net.wifi.events'),
  // Not kept while hidden, by the user's choice (2026-09-25): the pane pings every
  // second while seen, and a pane nobody sees pings nothing. Its timeline shows the
  // time away as a gap; the OS's log still has the drops.
  minSize: { w: 300, h: 220 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'ethernet',
  title: 'ethernet',
  pickerTitle: 'Ethernet status',
  description:
    'Where a wired connection is failing: link speed, CRC errors, drops, broadcast floods, echoes to the gateway and the internet, and a timeline.',
  component: EthernetWidget,
  metrics: sources('net.ethernet'),
  // Not kept while hidden, as the Wi-Fi pane: it echoes every second while seen,
  // and a pane nobody sees echoes nothing. Its timeline shows the time away as a gap.
  minSize: { w: 300, h: 220 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'throughput',
  title: 'network traffic',
  description: 'Upload and download traffic over time.',
  component: ThroughputWidget,
  metrics: sources('net.throughput', 'net.ping'),
  keepWhileHidden: sources('net.throughput'),
  minSize: { w: 160, h: 100 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'cluster',
  title: 'cluster',
  pickerTitle: 'cluster dashboard',
  description:
    'The machine on one pane, like a car’s instrument cluster: lamps, a minute of each reading, every core.',
  component: ClusterWidget,
  // Everything it reads comes from sources other panes read too (docs/cluster.md §3).
  metrics: sources(
    'cpu.load',
    'mem.usage',
    'net.throughput',
    'disk.io',
    'net.ping',
    'net.interface',
    'mem.swap',
    'disk.volumes',
    'net.connections',
    'proc.list',
    'power.battery',
    'os.uptime',
    'os.info',
    'hardware.system',
    'cpu.info',
    'gpu.usage',
  ),
  // The four its lanes chart each second (the GPU's lane and VRAM lamp too), and the three
  // collected once (free to hold, and a spec row blanked on every tab switch otherwise); the
  // rest are let go behind a tab.
  keepWhileHidden: sources(
    'cpu.load',
    'mem.usage',
    'gpu.usage',
    'net.throughput',
    'os.info',
    'hardware.system',
    'cpu.info',
  ),
  minSize: { w: 260, h: 200 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'filesystem',
  title: 'filesystem',
  description: "The followed terminal's directory; click to cd or insert a path.",
  component: FilesystemWidget,
  minSize: { w: 200, h: 100 },
  zoom: 'full',
})

registerBuiltin({
  id: 'weather',
  title: 'weather',
  description: 'JMA forecast for a chosen area (出典：気象庁ホームページ).',
  component: WeatherWidget,
  minSize: { w: 200, h: 120 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'globe',
  title: 'world view',
  description:
    'Where network connections go, on a globe. GeoIP is bundled; nothing is looked up online.',
  component: GlobeWidget,
  metrics: sources('net.connections', 'net.ping'),
  minSize: { w: 160, h: 160 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'launcher',
  title: 'launcher',
  description:
    'Start applications: the Start Menu (or /Applications, .desktop files) plus your own entries.',
  component: LauncherWidget,
  minSize: { w: 200, h: 120 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'steam',
  title: 'steam',
  description:
    'Installed Steam games, started with a click. Read from Steam’s own files on this computer; nothing goes online.',
  component: SteamWidget,
  minSize: { w: 200, h: 120 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'markets',
  title: 'markets',
  description:
    'Indices, currencies and more from Yahoo Finance, every minute, as sparklines or bars.',
  component: MarketsWidget,
  minSize: { w: 240, h: 160 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'aichat',
  title: 'ai chat',
  description:
    'Chat with a language model: a local server (Ollama, LM Studio, llama.cpp) or a service you have an API key for.',
  component: AiChatWidget,
  minSize: { w: 260, h: 200 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'elec',
  title: 'elec system',
  description:
    'A council of three models - logic, ethics, feeling - that votes on a motion you put, with the providers of the ai settings.',
  component: ElecWidget,
  minSize: { w: 300, h: 260 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'git',
  title: 'git',
  pickerTitle: 'git status',
  description:
    'A git repository, read only: the files changed, the diff of each, and the last commits, kept current as they change.',
  component: GitWidget,
  minSize: { w: 260, h: 160 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'logwatch',
  title: 'log watch',
  description:
    'A log file followed as it grows, read only where it grew: levels, stack traces folded, repeats counted, patterns never seen before marked, error bursts lit, and EXPLAIN for a line through the AI settings.',
  component: LogWatchWidget,
  minSize: { w: 300, h: 180 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

// DISK MAP (docs/diskmap.md): main scans on a press, in a process of its own; the pane draws.
registerBuiltin({
  id: 'diskmap',
  title: 'disk map',
  description:
    'What takes the space on a drive or folder: a treemap, the largest files, what grew since the last scan and what is usually safe to clear. Scans only when you press SCAN.',
  component: DiskMapWidget,
  minSize: { w: 200, h: 120 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

// TRANSLATE (docs/translate.md): main runs llama-server and fetches; the pane follows and draws.
registerBuiltin({
  id: 'translate',
  title: 'translate',
  description:
    'PLaMo 3 Translate on this PC through llama.cpp: 53 languages and Easy Japanese, paragraph by paragraph, with a glossary, context and the plain or polite form. Nothing you translate leaves this machine.',
  component: TranslateWidget,
  minSize: { w: 300, h: 220 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'agents',
  title: 'ai agent',
  description:
    'Experimental. AI coding agents at work on this machine, so far Claude Code sessions: what each is doing, how much it carries, and a diff of every file it changed. Read from Claude Code’s own undocumented local records, so a new version may change what can be shown.',
  component: AgentsWidget,
  minSize: { w: 280, h: 160 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'docker',
  title: 'docker',
  pickerTitle: 'docker containers',
  description:
    "The local Docker engine's containers by Compose project, with their ports, health and use; start, stop, restart, pause. Linked only while it shows.",
  component: DockerWidget,
  minSize: { w: 260, h: 140 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'aws',
  title: 'aws status',
  pickerTitle: 'aws status',
  description:
    "What needs someone in an AWS account, what runs and bills now, the month's cost and who changed what, read through your own AWS CLI. Free APIs only, Cost Explorer if you say so. Only while it shows.",
  component: AwsWidget,
  minSize: { w: 320, h: 180 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'github',
  title: 'github status',
  pickerTitle: 'github status',
  description:
    'What waits on you on GitHub, your inbox, what happened in your repositories and the repositories themselves, read through your own gh. Only while it shows.',
  component: GithubWidget,
  minSize: { w: 300, h: 160 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'orbit',
  title: 'orbit',
  description:
    'The ISS and Tiangong over a world map with the night side, time zones and world clocks; Starlink on request. Orbital elements from CelesTrak.',
  component: OrbitWidget,
  minSize: { w: 320, h: 200 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'sky',
  title: 'sky',
  description:
    'The sky over a place you choose, as a chart: every naked-eye star where it stands now, the constellations, the Milky Way and the deep sky. Worked out in the page from a bundled catalogue (HYG).',
  component: SkyWidget,
  minSize: { w: 320, h: 260 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'rss',
  title: 'rss',
  description:
    'Headlines from RSS and Atom feeds you list, newest first, checked every 15 minutes.',
  component: RssWidget,
  minSize: { w: 220, h: 120 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'quakes',
  title: 'quakes',
  description:
    'Recent earthquakes in and around Japan from JMA, checked every minute. Alerts are set in settings.',
  component: QuakesWidget,
  minSize: { w: 220, h: 120 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'calendar',
  title: 'calendar',
  description:
    'The month with today and weekends marked, and optionally Japanese holidays. Scroll to change month.',
  component: CalendarWidget,
  minSize: { w: 180, h: 140 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'spectrum',
  title: 'spectrum',
  description:
    "A spectrum analyser of the computer's sound, like a car stereo's display. Capture runs only while it shows.",
  component: SpectrumWidget,
  minSize: { w: 200, h: 120 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'mixer',
  title: 'mixer',
  description: 'The system volume and each app playing sound, with faders, mute and meters.',
  component: MixerWidget,
  minSize: { w: 160, h: 160 },
  zoom: 'panel',
  popup: true,
})

registerBuiltin({
  id: 'nowplaying',
  title: 'now playing',
  description:
    'What a player is playing - its art, title, artist and album - with previous, play/pause and next. Read only while it shows; Windows only for now.',
  component: NowPlayingWidget,
  minSize: { w: 220, h: 120 },
  zoom: 'panel',
  popup: true,
})

registerBuiltin({
  id: 'utility',
  title: 'utility',
  description:
    'Small tools behind a switch: AWAKE keeps the machine from sleeping, QR makes a code for a text, an address or a Wi-Fi network, CODEC encodes, hashes and reads times.',
  component: UtilityWidget,
  minSize: { w: 260, h: 220 },
  multiple: true,
  zoom: 'panel',
  popup: true,
})

registerBuiltin({
  id: 'chip8',
  title: 'chip-8',
  pickerTitle: 'chip-8',
  description:
    'Plays CHIP-8, SUPER-CHIP and XO-CHIP programs on a machine of its own, with its registers and code beside the screen. Paused while out of sight.',
  component: Chip8Widget,
  minSize: { w: 300, h: 200 },
  multiple: true,
  zoom: 'full',
})

registerBuiltin({
  id: 'elec16',
  title: 'elec-16',
  pickerTitle: 'elec-16',
  description:
    'A 16-bit pocket computer of its own: an LCD, a keyboard, BASIC and a machine-code monitor in ROM, a memory card, with its registers and memory beside it. Sleeps at its prompt; paused while out of sight.',
  component: Elec16Widget,
  minSize: { w: 300, h: 200 },
  multiple: true,
  zoom: 'full',
  // The scientific calculator model (docs/elec16-sci.md section 8.1): the same pane, on a new
  // unit of its own, so no one's BASIC is cleared to make a calculator of it.
  variants: [
    {
      key: 'sci',
      pickerTitle: 'elec-16 sci',
      description:
        'The ELEC-16 as a scientific calculator of its own: a 128 x 64 dot LCD and calculator keys, on a new unit.',
      state: { fresh: 'sci-128' },
    },
  ],
})

registerBuiltin({
  id: 'calc',
  title: 'calculator',
  description:
    'A calculator you type into: full-width digits, 3百万, units and constants, with a tape - and a tally for a column of numbers.',
  component: CalcWidget,
  minSize: { w: 200, h: 160 },
  multiple: true,
  zoom: 'panel',
  popup: true,
})

registerBuiltin({
  id: 'notes',
  title: 'notes',
  description:
    'Plain text that saves itself, kept in notes.json. Ctrl+= works out the sum under the caret.',
  component: NotesWidget,
  minSize: { w: 200, h: 140 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'todo',
  title: 'tasks',
  description:
    'A list with deadlines drawn as meters. Reminders are scheduled in the app, so they arrive with the pane closed.',
  component: TodoWidget,
  minSize: { w: 240, h: 180 },
  multiple: true,
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'clipboard',
  title: 'clipboard',
  pickerTitle: 'clipboard history',
  description:
    'What you copied while this pane was on screen, to put back on the clipboard. Kept in memory only; copies a password manager marks private are left out.',
  component: ClipboardWidget,
  minSize: { w: 220, h: 140 },
  zoom: 'full',
  popup: true,
})

registerBuiltin({
  id: 'timer',
  title: 'timer',
  description:
    'A stopwatch whose laps stack up like a spectrum, and a countdown that burns down a ladder.',
  component: TimerWidget,
  minSize: { w: 180, h: 140 },
  multiple: true,
  zoom: 'panel',
})

// A web pane per preset (shared/web.ts): the browser, and a pane per site.
for (const preset of WEB_PRESETS) {
  registerBuiltin({
    id: webWidgetId(preset),
    title: preset.title,
    description: preset.description,
    component: WebWidget,
    minSize: { w: 240, h: 160 },
    multiple: true,
    zoom: 'full',
    ...(preset.unlisted === true ? { unlisted: true } : {}),
  })
}
