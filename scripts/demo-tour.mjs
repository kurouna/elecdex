/**
 * A tour of elecdex for an introduction video: what it is at a glance, what only it does, and
 * what looks best - in about two minutes.
 *
 *   boot        the boot sequence, welcoming a made-up user
 *   standard    the shells typed into
 *   network     through the layouts dialog: Wi-Fi over Ethernet, the globe over the connections;
 *               ETHERNET brought forward, the pointer on its LINK station for its card
 *   earth       ORBIT brought forward, the pointer resting on the ISS for its card, and put
 *               back; the quakes, the weather
 *   dev         coding agents at work, a container stopped (asked twice), a commit's card,
 *               LOG WATCH behind GIT's tab lighting ERROR BURST on a made-up log
 *   cloud       the cloud preset by its key on the stand-in CLIs: AWS STATUS's RESOURCES, a
 *               forgotten row's card read, then GITHUB STATUS from REPOS to its QUEUE
 *   media       the television and the timeline (stand-ins); KEYSTREAM's BOOT SEQUENCE playing,
 *               then FEVER CALL from the next button, the spectrum moving with what is heard;
 *               then RSS, the tab behind the timeline, its marked headlines and an article opened
 *   desk        copies landing in the clipboard history, a QR code typed
 *   keystream   the sample plugin: its menu previewing a track, then a track typed on time
 *   cockpit     the cockpit preset found in the action palette (Ctrl+Shift+P), typed: CLUSTER,
 *               the machine on one pane, its CPU lane,
 *               cores and spec line read card by card
 *   storage     DISK MAP over STEAM: a made-up C: scanned on a press, a file's card read,
 *               the map coloured by age; a made-up library, a tile's card, a game found by
 *               typing and started (the stand-in only notes it)
 *   retro       the retro preset: the ELEC-16 pocket computer, SINEWAVE loaded from its SOFT
 *               CARD and run, its skin changed in TUNE while the waves run (ALLOY, GLASS, MOCHI,
 *               back to CLASSIC); a PLAY-320 behind the next tab playing ELECLANCE, another
 *               behind the one after starting ELECAIRCOMBAT and flying its first sortie, brought forward; an
 *               SCI-128 behind the next answering sin(45)+1/2 as (1+√2)/2; then the
 *               CHIP-8 behind its tab, its library playing T8NKS by
 *               itself, loaded, then paused on MEM
 *   council     the ELEC system pane: a motion put, three units voting (a stand-in model)
 *   themes      every built-in theme in turn (Black among them), back to the take's own (Tron;
 *               `npm run demo:tour-black` takes the whole tour in Black)
 *
 * Everything shown is made up or a stand-in (demo-take.mjs): the home, the repository, the Claude
 * Code folder, the AWS account and GitHub (main's stand-in CLIs), the drives and the Steam library, the sockets, the Wi-Fi link,
 * the clipboard, the media session and its covers, the music (KEYSTREAM's own tracks, rendered
 * here and played by the spectrum's stand-in), the Docker engine, the web pages, and the council's answers, served from here with no model and no key;
 * KEYSTREAM is copied into the profile from examples/ and typed by the take. Only the orbital
 * elements, the weather, the markets and the earthquakes are real, fetched as the panes would.
 * Nothing of this machine is read, pressed or kept awake.
 *
 * Windows only, like the screenshots. Run `npm run build` first, then `npm run demo:tour`. The
 * window opens after the lead (`--lead`, 10 s: start the recorder on the region the --probe
 * run showed), plays the boot, and the tour follows; close the window to end, or pass `--exit`.
 * `--no-intro` skips the boot. The other options are demo-take.mjs's (`takeOptions`): 1600x900
 * unless told otherwise, `--pace` on every pause, `--shots=<dir>` to look the take over.
 */
import {
  beats,
  CAPTIONS,
  FIGHT_PANE,
  KEYSTREAM_VOLUME,
  OPENING,
  PLAY_PANE,
  playUnits,
  prepareMusic,
  SCI_PANE,
  startCouncil,
} from './demo-beats.mjs'
import { dropFolder, steamLibrary } from './demo-fixtures.mjs'
import { copyKeystream, keystreamPane, keystreamSettings } from './demo-keystream-kit.mjs'
import { history, live } from './demo-logfeed.mjs'
import { MAIN, openTake, prepareData, say, takeOptions, withDemoState } from './demo-take.mjs'
import { presetTrees, withState } from './preset-shots.mjs'

const options = takeOptions({ width: 1600, height: 900, lead: 10 })
const intro = !process.argv.includes('--no-intro')
const exit = process.argv.includes('--exit')

/** The presets the tour keeps as saved layouts, in the layouts dialog's order. */
const ORDER = ['standard', 'network', 'earth', 'dev', 'media', 'desk']
/** Every preset in the dialog's order, for its key: Ctrl+Shift+F1 .. F10 (shared/layout-presets.ts). */
const PRESET_KEYS = [
  'standard',
  'network',
  'earth',
  'dev',
  'media',
  'desk',
  'ai',
  'cockpit',
  'retro',
  'cloud',
]

const council = await startCouncil()
const music = prepareMusic()
// The made-up log, written from now to the end: its pane in the dev preset shows it.
history()
live.start()

/* ---- The saved layouts: the six presets, storage, KEYSTREAM, retro, then the council ---- */

let nextId = 0
const pane = (widget) => ({ kind: 'pane', id: `t${nextId++}`, widget })
const split = (direction, children, sizes) => ({
  kind: 'split',
  id: `ts${nextId++}`,
  direction,
  children,
  sizes,
})
/** The ELEC pane in the middle, the system column and the world either side. */
const councilTree = {
  version: 1,
  root: split(
    'row',
    [
      split(
        'column',
        ['clock', 'sysinfo', 'cpu', 'memory', 'disk', 'toplist', 'netstat', 'throughput'].map(pane),
        [0.04, 0.125, 0.19, 0.12, 0.116, 0.189, 0.055, 0.165],
      ),
      pane('elec'),
      split(
        'column',
        ['globe', 'markets', 'weather', 'calendar'].map(pane),
        [0.3, 0.25, 0.22, 0.23],
      ),
    ],
    [0.18, 0.64, 0.18],
  ),
}

/** The system column as the council has it, and the game beside it. */
const keystreamTree = {
  version: 1,
  root: split('row', [councilTree.root.children[0], keystreamPane('tkeystream')], [0.18, 0.82]),
}

/** The system column again, DISK MAP over STEAM beside it. */
const storageTree = {
  version: 1,
  root: split(
    'row',
    [councilTree.root.children[0], split('column', [pane('diskmap'), pane('steam')], [0.68, 0.32])],
    [0.18, 0.82],
  ),
}

const { standIn } = await prepareData()
const steamRoot = steamLibrary(Math.floor(Date.now() / 1000) - 7200)
const trees = await presetTrees(MAIN)
const items = ORDER.map((id, i) => {
  const tree = trees.get(id)
  if (tree === undefined) throw new Error(`no preset ${id} in the built app`)
  const shown = withDemoState(tree, standIn)
  return {
    id: `tour${i}${id}`,
    name: id,
    preset: id,
    // The desk's utility pane opens on QR, ready for an address; network's panes on the minute,
    // where the seconds they have watched since the switch fill the timeline.
    tree:
      id === 'desk'
        ? withState(shown, { utility: { module: 'qr', qrKind: 'url' } })
        : id === 'network'
          ? withState(shown, { wifi: { window: '1m' }, ethernet: { window: '1m' } })
          : shown,
  }
})
items.push({ id: 'tourstorage', name: 'storage', tree: storageTree })
items.push({ id: 'tourkeystream', name: 'keystream', tree: keystreamTree })
// The retro preset as it ships: the ELEC-16 in front in the CLASSIC skin, its panel folded, its
// calculator and the CHIP-8 behind their tabs, the CHIP-8 open on T8NKS (chip8Archive, CC0), the
// spectrum under them; a PLAY-320 with ELECLANCE and one with ELECAIRCOMBAT go after the ELEC-16.
const retro = trees.get('retro')
if (retro === undefined) throw new Error('no preset retro in the built app')
items.push({
  id: 'tourretro',
  name: 'retro',
  preset: 'retro',
  tree: withState(withDemoState(retro, standIn), {
    elec16: { unit: 'u1', skin: 'classic', panel: false },
    chip8: { view: 'library', filter: 'action', program: 'archive/t8nks', panel: true },
  }),
})
withPlay(items.at(-1).tree.root)
// The tenth: no key, a row under retro in the layouts dialog.
items.push({ id: 'tourcouncil', name: 'council', tree: councilTree })

/**
 * The PLAY-320s' panes put after the pocket computer in the retro layout's tab strip, before the
 * preset's own calculator, which is given the take's SCI-128 unit (withState gave every ELEC-16
 * pane the pocket's state; the preset's asks for a new unit, `fresh`).
 */
function withPlay(node) {
  if (node.kind === 'split') return node.children.forEach(withPlay)
  if (node.kind !== 'tabs') return
  const sci = node.children.find((c) => c.widget === 'elec16' && c.state?.fresh === 'sci-128')
  if (sci !== undefined) sci.state = SCI_PANE
  const at = node.children.findIndex((c) => c.widget === 'elec16')
  if (at >= 0)
    node.children.splice(
      at + 1,
      0,
      { kind: 'pane', id: 'tplay', widget: 'elec16', state: PLAY_PANE },
      { kind: 'pane', id: 'tfight', widget: 'elec16', state: FIGHT_PANE },
    )
}

if (!options.probe) {
  say(`the window opens in ${options.lead} s - start the recorder`)
  await new Promise((resolve) => setTimeout(resolve, options.lead * 1000))
}
const { app, page, wait, settled, run, caption } = await openTake({
  items,
  options: { ...options, lead: 0 },
  standIn,
  intro,
  // What elecdex is, over the boot; the take's own captions go on from the presets.
  opening: OPENING,
  env: music.env,
  settings: {
    ...council.settings,
    steam: { root: steamRoot },
    plugins: keystreamSettings(KEYSTREAM_VOLUME),
  },
  prepare: (profile) => {
    copyKeystream(profile)
    playUnits(profile, { third: 'ELECAIRCOMBAT' })
  },
})

const beat = beats({ app, page, wait, settled, theme: options.theme, music })

/** A switch by a preset's own key, then the arrangement's power-on. */
async function toPreset(id) {
  say(`preset: ${id}`)
  await beat.letGo()
  // A preset the tour does not keep (cockpit, cloud) is added by its key, as a user's first press would.
  await page.keyboard.press(`Control+Shift+F${PRESET_KEYS.indexOf(id) + 1}`)
  await wait(300)
  await settled()
}

/** The layouts dialog: the shelf of presets, one step along to network, Enter. */
async function throughTheShelf() {
  say('dialog: the presets')
  await page.keyboard.press('Control+Shift+KeyG')
  await page.getByTestId('layouts-dialog').waitFor()
  await wait(900)
  await page.locator('[data-testid=layouts-preset][data-preset="standard"]').focus()
  await wait(500)
  await page.keyboard.press('ArrowRight')
  await wait(500)
  await page.keyboard.press('Enter')
  await wait(300)
  await settled()
  await beat.away()
  await wait(1200)
}

await run(async () => {
  const started = Date.now()
  // Each caption goes up as its beat begins and stays until the next: none of them waits.
  await wait(1200)
  await caption(CAPTIONS.presets)
  await throughTheShelf()
  await caption(CAPTIONS.network)
  await beat.forward('ethernet', 1200, { during: () => beat.etherCard(2200) })
  await caption(CAPTIONS.earth)
  await toPreset('earth')
  await wait(1500)
  // ORBIT brought forward, the ISS's card read on the map at its largest.
  await caption(CAPTIONS.orbit)
  await beat.forward('orbit', 1600, { during: () => beat.issCard(2400) })
  await wait(800)
  // The SKY tab behind it: the same place and the same night, from underneath.
  await caption(CAPTIONS.sky)
  await beat.skyChart(3000)
  await wait(600)
  await caption(CAPTIONS.dev)
  await toPreset('dev')
  await wait(2000)
  await caption(CAPTIONS.container)
  await beat.stopContainer()
  // Errors start coming while the commit's card is read: ERROR BURST is lit as LOG WATCH comes.
  live.burst(9000)
  await caption(CAPTIONS.commit)
  await beat.commitCard(2000)
  await caption(CAPTIONS.logwatch)
  await beat.logWatch(2600)
  await caption(CAPTIONS.cloud)
  await toPreset('cloud')
  await beat.cloud(1800, { queued: () => caption(CAPTIONS.queue) })
  await caption(CAPTIONS.media)
  await toPreset('media')
  await beat.musicPlays()
  await wait(3200)
  await beat.nextTrack(3600)
  await beat.musicStops()
  // RSS is the tab behind X: brought forward, an article opened.
  await caption(CAPTIONS.rss)
  await beat.rss(2600)
  await caption(CAPTIONS.desk)
  await toPreset('desk')
  await wait(1200)
  await beat.copies()
  await caption(CAPTIONS.qr)
  await beat.qrCode()
  await caption(CAPTIONS.keystream)
  await beat.keystream(() => beat.toLayout(8, 'keystream'), { play: 5_000 })
  // The cockpit preset found in the action palette, typed, rather than by its key.
  await caption(CAPTIONS.palette)
  await beat.palette('cockpit')
  await caption(CAPTIONS.cockpit)
  await beat.cluster(2000)
  await caption(CAPTIONS.diskmap)
  await beat.toLayout(7, 'storage')
  await wait(600)
  await beat.diskMap()
  await caption(CAPTIONS.steam)
  await beat.steam()
  await caption(CAPTIONS.retro)
  await beat.toLayout(9, 'retro')
  // While the waves run, the skins change: brushed metal, clear glass, the cute one, and back.
  await beat.elec16(4500, {
    during: async (pane) => {
      await caption(CAPTIONS.skins)
      await beat.elec16Skins(pane, ['alloy', 'glass', 'mochi', 'classic'], 1300)
    },
  })
  await caption(CAPTIONS.play)
  await beat.play(3000)
  await beat.aircombat(5000)
  await caption(CAPTIONS.sci)
  await beat.sci(2500)
  await caption(CAPTIONS.chip8)
  await beat.toTab('CHIP-8')
  await beat.chip8(1800)
  await caption(CAPTIONS.council)
  await beat.throughTheDialog('council')
  await wait(800)
  await beat.councilSits(3000)
  await caption(null)
  await toPreset('standard')
  // The switch ended the shells: the new one is given something to show while the themes change.
  await beat.shellTypes()
  await caption(CAPTIONS.themes)
  await beat.themes(1600)
  await caption(CAPTIONS.outro)
  await wait(2500)
  say(`tour: ${((Date.now() - started) / 1000).toFixed(0)} s after the boot`)
  if (exit) await app.close().catch(() => {})
})
// Closed here, not in the take: a take the window ended early would leave the stand-in
// listening, and Node running with nothing to do.
council.close()
live.stop()
dropFolder(steamRoot)
