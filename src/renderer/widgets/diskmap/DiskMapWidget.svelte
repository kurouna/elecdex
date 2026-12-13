<script lang="ts">
import { formatBytes } from '@shared/diskmap/format'
import {
  type DiskMapBoard,
  type DiskRoot,
  type DiskView,
  MAX_VIEW_DEPTH,
} from '@shared/diskmap/model'
import { untrack } from 'svelte'
import { CopyFlag } from '../../lib/copied.svelte.ts'
import { onBoundary } from '../../lib/frame-loop.ts'
import { oneAtATime } from '../../lib/one-at-a-time.ts'
import { appearance } from '../../stores/appearance.svelte.ts'
import { paneMeta } from '../../stores/pane-meta.svelte.ts'
import { sfx } from '../../stores/sound.svelte.ts'
import { widgetState } from '../../stores/widget-state.svelte.ts'
import { seen } from '../../stores/window-state.svelte.ts'
import type { WidgetProps } from '../registry.ts'
import { type Palette, paletteFrom, sizeOf } from './colors.ts'
import DiskSide from './DiskSide.svelte'
import TreemapCanvas from './TreemapCanvas.svelte'
import VolumeStrip from './VolumeStrip.svelte'
import {
  type ColorMode,
  colorShown,
  type Does,
  findNode,
  growthReady,
  nodeLabel,
  readDiskMapPane,
  revealIn,
  type Shape,
  type SizeMode,
  shapeOf,
  smallSubtitle,
  statusOf,
} from './view.ts'

/**
 * DISK MAP (docs/diskmap.md): what takes the space on a drive or a folder. Main scans, only on a
 * press, in a process of its own, and keeps the last scan; the pane asks for the folder it shows
 * and draws it. A scan goes on while any pane of its root is open, seen or not; the pane follows
 * it only while seen.
 */
const { paneId, state: paneState, visible: inTab = true }: WidgetProps = $props()
const visible = $derived(seen(inTab))
const choices = $derived(readDiskMapPane(paneState))
const api = window.elecdex.diskmap

function patch(change: Record<string, unknown>): void {
  widgetState.patch(paneId, change)
}

/* ---- The root ---- */

let roots = $state.raw<DiskRoot[] | null>(null)
let rootsAsked = 0
async function loadRoots(): Promise<void> {
  const asked = ++rootsAsked
  const list = await api.roots()
  if (asked === rootsAsked) roots = list
}
$effect(() => {
  if (visible) void untrack(loadRoots)
})

const root = $derived.by((): DiskRoot | null => {
  if (roots === null) return null
  if (choices.rootId === null) return roots[0] ?? null
  return roots.find((r) => r.id === choices.rootId) ?? null
})
const rootId = $derived(root?.id ?? null)

// Open, seen or not: a scan of this root goes on until its last pane closes.
$effect(() => (rootId === null ? undefined : api.hold(rootId)))

let board = $state.raw<DiskMapBoard | null>(null)
$effect(() => {
  if (!visible || rootId === null) return
  return api.subscribe(rootId, (next) => {
    board = next
  })
})

const active = $derived(board?.active ?? null)
const mine = $derived(active !== null && active.rootId === rootId ? active : null)
// Any root's outcome, a FORGET or the volume read again: the view and the roots are asked again.
const boardRevision = $derived(board?.revision ?? 0)
const revision = $derived(rootId === null ? 0 : boardRevision)
// A scan ended or a root forgotten elsewhere: the roots' sizes, dates and list move with it.
$effect(() => {
  if (boardRevision > 0 && visible) void untrack(loadRoots)
})
const liveStep = $derived(mine === null || mine.at !== null ? -1 : mine.doneTop)

/* ---- The folder shown ---- */

let view = $state.raw<DiskView | null>(null)
let viewFor = ''
let selected = $state.raw<string[] | null>(null)
let flash = $state<string | null>(null)
let flashTimer: ReturnType<typeof setTimeout> | undefined
$effect(() => () => clearTimeout(flashTimer))

function say(text: string): void {
  flash = text
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => {
    flash = null
  }, 4000)
}

/**
 * A folder the tree no longer has: back to its deepest ancestor still there (§5.3), unless the
 * pane has moved to another root or folder meanwhile.
 */
async function climb(id: string, at: string[], key: string): Promise<void> {
  for (let n = at.length - 1; n >= 0; n -= 1) {
    const answer = await api.view(id, at.slice(0, n), 1)
    if (viewFor !== key) return
    if (answer !== 'not-found') {
      say('FOLDER NO LONGER THERE')
      patch({ at: n === 0 ? undefined : at.slice(0, n) })
      return
    }
  }
}

// The names as one key: a pane-state patch (a colour, a size) makes a new array of the same names.
const atKey = $derived(choices.at.join('\u0000'))
$effect(() => {
  if (!visible || rootId === null) return
  const id = rootId
  void atKey
  const at = untrack(() => choices.at)
  void revision
  void liveStep
  const key = `${id}\u0000${at.join('\u0000')}`
  if (key !== viewFor) {
    viewFor = key
    view = null
    selected = null
  }
  let gone = false
  void api.view(id, at, MAX_VIEW_DEPTH).then((answer) => {
    if (gone) return
    if (answer === 'not-found') void climb(id, at, key)
    else view = answer
  })
  return () => {
    gone = true
  }
})

/* ---- The clock and the size ---- */

let now = $state(Date.now())
$effect(() => {
  if (!visible) return
  now = Date.now()
  return onBoundary(60_000, () => {
    now = Date.now()
  })
})

let paneEl = $state<HTMLElement | null>(null)
let shape = $state<Shape>('wide')
$effect(() => {
  if (paneEl === null) return
  const observer = new ResizeObserver((entries) => {
    const box = entries.at(-1)?.contentRect
    if (box === undefined) return
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    const next = shapeOf(box.width, box.height, rem)
    if (next !== shape) shape = next
  })
  observer.observe(paneEl)
  return () => observer.disconnect()
})

let palette = $state.raw<Palette>({ h: 183, s: 22, l: 74, warn: 45, light: false, mono: false })
$effect(() => {
  void appearance.revision
  if (paneEl === null) return
  const style = getComputedStyle(paneEl)
  palette = paletteFrom(
    (name) => style.getPropertyValue(name),
    document.documentElement.dataset.mode === 'light',
  )
})

/* ---- What it says ---- */

const status = $derived(statusOf({ root, view, board, now, loading: roots === null }))
const color = $derived(colorShown(choices.color, view))
const shown = $derived(view?.node ?? null)
const selectedNode = $derived(
  shown === null || selected === null ? null : findNode(shown, selected),
)
const selectedParent = $derived(
  shown === null || selected === null ? null : findNode(shown, selected.slice(0, -1)),
)
const rescanBlocked = $derived(
  active === null
    ? null
    : mine !== null
      ? 'A SCAN IS RUNNING'
      : `SCANNING ${active.label} IN ANOTHER PANE`,
)
const line = $derived(
  shape === 'small' ? smallSubtitle(status, root, view, board) : status.subtitle,
)
const subtitle = $derived(flash === null ? line : `${line} · ${flash}`)

$effect(() => {
  paneMeta.set(paneId, { subtitle })
})
$effect(() => () => paneMeta.clear(paneId))

/* ---- What it does ---- */

const copied = new CopyFlag()
$effect(() => () => copied.dispose())

const scan = oneAtATime(async (at: string[] | null): Promise<void> => {
  if (rootId === null) return
  const answer = await api.scan(rootId, at)
  if ('ok' in answer) {
    sfx.play('folder')
    return
  }
  sfx.play('glitch')
  if ('problem' in answer)
    say(answer.problem === 'not-found' ? 'FOLDER NO LONGER THERE' : 'CANNOT SCAN')
})

const pick = oneAtATime(async (): Promise<void> => {
  const answer = await api.pickFolder()
  if (answer === null) return
  if ('problem' in answer) {
    sfx.play('glitch')
    say('NOT A LOCAL FOLDER')
    return
  }
  await loadRoots()
  useRoot(answer.id)
})

function act(does: Does): void {
  if (does === 'pick') void pick()
  else void scan(null)
}

function useRoot(id: string): void {
  selected = null
  patch({ rootId: id, at: undefined })
}

async function forget(): Promise<void> {
  if (root === null || root.kind !== 'folder') return
  await api.forget(root.id)
  // Off the root before the list loses it, or NO ROOT would show for a moment.
  patch({ rootId: undefined, at: undefined })
  await loadRoots()
}

function open(path: string[]): void {
  selected = null
  sfx.play('folder')
  patch({ at: [...choices.at, ...path] })
}

function up(): void {
  if (choices.at.length === 0) return
  const from = choices.at.slice(-1)
  const at = choices.at.slice(0, -1)
  viewFor = `${rootId}\u0000${at.join('\u0000')}`
  patch({ at: at.length === 0 ? undefined : at })
  // Gone up, the folder it came from is the one selected.
  selected = from
}

function crumb(n: number): void {
  if (n === choices.at.length) return
  selected = null
  patch({ at: n === 0 ? undefined : choices.at.slice(0, n) })
}

function reveal(path: string[]): void {
  if (shown === null) return
  const to = revealIn(shown, choices.at, path)
  if (to.at.length !== choices.at.length) {
    viewFor = `${rootId}\u0000${to.at.join('\u0000')}`
    patch({ at: to.at.length === 0 ? undefined : to.at })
  }
  selected = to.selected
}

function full(path: string[]): string[] {
  return [...choices.at, ...path]
}

const setColor = (color: ColorMode) => patch({ color: color === 'type' ? undefined : color })
const setSize = (size: SizeMode) => patch({ size: size === 'disk' ? undefined : size })

const rootName = (r: DiskRoot): string =>
  r.kind === 'drive' ? r.label : (r.label.split(/[\\/]/).filter(Boolean).at(-1) ?? r.label)
const rows = $derived(shape === 'narrow' ? 3 : 5)
const smallKids = $derived(
  shown === null
    ? []
    : [...(shown.kids ?? [])]
        .filter((k) => k.k !== 'r' && k.k !== 's')
        .sort((a, b) => sizeOf(b, choices.size) - sizeOf(a, choices.size))
        .slice(0, 5),
)
const smallTop = $derived(Math.max(1, ...smallKids.map((k) => sizeOf(k, choices.size))))
</script>

<div
  class="diskmap {shape}"
  class:blocked={status.notice !== null}
  data-testid="diskmap"
  data-pane-id={paneId}
  data-shape={shape}
  bind:this={paneEl}
>
  {#if shape !== 'small'}
    <div class="bar">
      <span class="seg" data-testid="diskmap-roots">
        {#each roots ?? [] as r (r.id)}
          <button
            type="button"
            class="btn"
            aria-pressed={r.id === rootId}
            data-testid="diskmap-root"
            onclick={() => useRoot(r.id)}>{rootName(r)}</button
          >
        {/each}
        <button type="button" class="btn" data-testid="diskmap-pick" onclick={() => void pick()}>FOLDER…</button>
      </span>
      {#if root?.kind === 'folder'}
        <button type="button" class="btn quiet" data-testid="diskmap-forget" onclick={() => void forget()}>FORGET</button>
      {/if}
      {#if root !== null}
        <span class="crumbs" data-testid="diskmap-crumbs">
          <button type="button" onclick={() => crumb(0)}>{root.label}</button>
          {#each choices.at as name, i (i)}<i>›</i><button type="button" onclick={() => crumb(i + 1)}>{name}</button>{/each}
        </span>
      {/if}
      <span class="spacer"></span>
      {#if shape === 'wide'}
        <span class="modes">
          <span class="label">COLOR</span>
          <span class="seg">
            {#each [['type', 'TYPE'], ['age', 'AGE'], ['growth', 'GROWTH']] as const as [v, l] (v)}
              <button
                type="button"
                class="btn"
                aria-pressed={color === v}
                disabled={v === 'growth' && !growthReady(view)}
                onclick={() => setColor(v)}>{l}</button
              >
            {/each}
          </span>
          <span class="seg">
            {#each [['disk', 'ON DISK'], ['apparent', 'APPARENT']] as const as [v, l] (v)}
              <button type="button" class="btn" aria-pressed={choices.size === v} onclick={() => setSize(v)}>{l}</button>
            {/each}
          </span>
        </span>
      {/if}
      <button
        type="button"
        class="btn primary"
        class:stale={status.stale}
        data-testid="diskmap-action"
        disabled={status.action.disabled}
        onclick={() => act(status.action.does)}>{status.action.label}</button
      >
    </div>
    {#if status.action.reason}<p class="reason">{status.action.reason}</p>{/if}
  {:else}
    <div class="smallhead">
      <span class="label">{root?.label ?? ''}{shown === null ? '' : ` · ${formatBytes(sizeOf(shown, choices.size))}`}</span>
      <button
        type="button"
        class="btn"
        data-testid="diskmap-action"
        disabled={status.action.disabled}
        onclick={() => act(status.action.does)}>{status.action.label}</button
      >
    </div>
  {/if}

  <div class="body">
    {#if status.notice !== null || shown === null}
      <div class="notice" data-testid="diskmap-notice">
        {#if status.notice !== null}
          <p><b>{status.notice.title}</b></p>
          {#if status.notice.line}<p>{status.notice.line}</p>{/if}
          {#if status.notice.button}
            {@const button = status.notice.button}
            <button type="button" class="btn big" data-testid="diskmap-notice-button" onclick={() => act(button.does)}>
              {button.label}
            </button>
          {/if}
        {:else}
          <p>…</p>
        {/if}
      </div>
    {:else if shape === 'small'}
      <div class="smalllist" data-testid="diskmap-smalllist">
        {#each smallKids as kid (kid.name)}
          <button type="button" class="it" onclick={() => (kid.k === 'd' ? open([kid.name]) : undefined)}>
            <span class="n">{nodeLabel(kid)}</span><span class="v">{formatBytes(sizeOf(kid, choices.size))}</span>
            <i class="barline" style:width="{(sizeOf(kid, choices.size) / smallTop) * 100}%"></i>
          </button>
        {/each}
      </div>
    {:else}
      <div class="mapbox">
        <TreemapCanvas
          node={shown}
          mode={color}
          size={choices.size}
          {now}
          {selected}
          onselect={(path) => {
            selected = path
          }}
          onopen={open}
          onup={up}
        />
      </div>
      {#if view !== null && root !== null}
        <DiskSide
          {view}
          {selected}
          node={selectedNode ?? shown}
          parent={selectedNode === null ? null : selectedParent}
          rootLabel={root.label}
          size={choices.size}
          {now}
          {palette}
          {rows}
          {rescanBlocked}
          copied={copied.key === 'path'}
          onreveal={reveal}
          onopen={(path) => open(path)}
          onshow={(path) => void api.reveal(root.id, full(path))}
          oncopy={(path) => void copied.through('path', () => api.copyPath(root.id, full(path)))}
          onrescan={(path) => void scan(full(path))}
        />
      {/if}
    {/if}
    {#if root !== null}
      <div class="foot">
        <VolumeStrip
          {root}
          {view}
          scan={mine}
          compact={shape === 'small'}
          onpause={() => api.pause(root.id)}
          onresume={() => api.resume(root.id)}
          onstop={() => api.stop(root.id)}
        />
      </div>
    {/if}
  </div>
</div>

<style>
.diskmap {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
  min-height: 0;
  container-type: size;
}
.bar {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.1rem 0.4rem 0.3rem;
  min-width: 0;
  flex-wrap: wrap;
}
.spacer {
  flex: 1;
}
.seg {
  display: inline-flex;
  flex-wrap: wrap;
}
.seg .btn + .btn {
  border-left: 0;
}
.modes {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}
.label {
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide, 0.12em);
  text-transform: uppercase;
  color: var(--text-muted);
}
.crumbs {
  display: flex;
  gap: 0.15rem;
  align-items: center;
  min-width: 0;
  overflow: hidden;
  font-family: var(--font-mono);
  font-size: var(--step--1);
}
.crumbs button {
  background: none;
  border: 0;
  padding: 0 0.1rem;
  cursor: pointer;
  color: var(--text-muted);
  font: inherit;
  white-space: nowrap;
}
.crumbs button:last-child {
  color: var(--text);
}
.crumbs button:hover {
  color: var(--accent-strong);
}
.crumbs i {
  color: var(--text-muted);
  font-style: normal;
  opacity: 0.6;
}
.btn {
  background: transparent;
  color: inherit;
  border: 1px solid var(--panel-rule);
  padding: 0.02rem 0.45rem;
  cursor: pointer;
  font-family: var(--font-ui);
  font-size: var(--step--1);
  letter-spacing: var(--tracking-wide, 0.12em);
  text-transform: uppercase;
  white-space: nowrap;
}
.btn:hover:not(:disabled) {
  border-color: var(--accent);
}
.btn[aria-pressed='true'] {
  background: var(--accent);
  color: var(--surface-1);
  border-color: var(--accent);
}
.btn.primary {
  border-color: var(--accent);
}
.btn.primary.stale {
  background: var(--accent-faint);
  color: var(--accent-strong);
}
.btn.quiet {
  border-color: transparent;
  color: var(--text-muted);
}
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.btn.big {
  margin-top: 0.5rem;
  padding: 0.15rem 0.8rem;
}
.reason {
  margin: 0 0.4rem 0.2rem;
  text-align: right;
  font-size: var(--step--1);
  color: var(--text-muted);
}
.body {
  flex: 1;
  min-height: 0;
  display: grid;
  gap: 0.5rem 0.9rem;
  padding: 0 0.4rem 0.4rem;
  grid-template-columns: 1fr 17rem;
  grid-template-rows: 1fr auto;
}
.narrow .body {
  grid-template-columns: 1fr;
  grid-template-rows: minmax(8rem, 1fr) minmax(0, auto) auto;
}
.small .body,
.blocked .body {
  grid-template-columns: 1fr;
  grid-template-rows: 1fr auto;
  gap: 0.25rem;
}
.mapbox {
  position: relative;
  min-height: 6rem;
  min-width: 0;
}
.foot {
  grid-column: 1 / -1;
  min-width: 0;
}
.notice {
  display: grid;
  place-content: center;
  justify-items: center;
  text-align: center;
  min-height: 0;
  overflow: hidden;
  font-size: var(--step--1);
  letter-spacing: var(--tracking-wide, 0.12em);
  text-transform: uppercase;
  color: var(--text-muted);
  line-height: 1.6;
}
.notice p {
  margin: 0;
}
.notice b {
  color: var(--text);
  font-weight: 500;
}
.small .notice .btn.big {
  margin-top: 0.25rem;
}
.smallhead {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.4rem;
  padding: 0 0.4rem 0.2rem;
}
.smallhead .label {
  /* The root and its size are read, not a label: the reading size. */
  font-size: var(--step--1);
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.smalllist {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  min-height: 0;
  overflow: hidden;
  font-family: var(--font-mono);
  font-size: var(--step--1);
}
.it {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.5rem;
  position: relative;
  padding: 0.02rem 0.2rem;
  background: none;
  border: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.it:hover {
  background: var(--accent-faint);
}
.n {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.barline {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 1px;
  background: var(--accent-dim);
}
</style>
