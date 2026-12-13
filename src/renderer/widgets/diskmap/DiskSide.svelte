<script lang="ts">
import { ageText, countText, dayText, formatBytes, signedBytes } from '@shared/diskmap/format'
import { HINT_LABELS } from '@shared/diskmap/hints'
import type { DiskView, ViewNode } from '@shared/diskmap/model'
import { type Palette, sizeOf, typeColor } from './colors.ts'
import { isCloud, nodeLabel, relName, revealLabel, type SizeMode, typeRows } from './view.ts'

/**
 * The side (docs/diskmap.md §5.1): the card of what is selected (or the folder shown), then
 * LARGEST FILES, BY TYPE, GREW SINCE and USUALLY SAFE TO CLEAR. A row selects its node on the map.
 */
interface Props {
  view: DiskView
  /** The selected node's names from the folder shown; null for the folder itself. */
  selected: string[] | null
  node: ViewNode
  /** The selected node's folder, for its share; null for the folder shown. */
  parent: ViewNode | null
  rootLabel: string
  size: SizeMode
  now: number
  palette: Palette
  /** Rows a list shows: fewer when the side sits under the map. */
  rows: number
  /** No RESCAN HERE while a scan runs, and why. */
  rescanBlocked: string | null
  copied: boolean
  onreveal: (path: string[]) => void
  onopen: (path: string[]) => void
  onshow: (path: string[]) => void
  oncopy: (path: string[]) => void
  onrescan: (path: string[]) => void
}

const p: Props = $props()

const here = $derived(p.selected ?? [])
const atRoot = $derived(p.view.at.length === 0 && p.selected === null)
const share = $derived.by(() => {
  const own = sizeOf(p.node, p.size)
  if (atRoot) {
    const used = p.view.volume === null ? null : p.view.volume.total - p.view.volume.free
    return used === null || used <= 0 ? null : own / used
  }
  const of = p.parent === null ? null : sizeOf(p.parent, p.size)
  return of === null || of <= 0 ? null : own / of
})
const shareLabel = $derived(
  atRoot ? 'OF VOLUME USED' : `OF ${(p.parent?.name || p.rootLabel).toUpperCase()}`,
)
const since = $derived(p.view.previousAt === null ? null : dayText(p.view.previousAt))
const largest = $derived(
  [...p.view.largest]
    .sort((a, b) => (p.size === 'disk' ? b.disk - a.disk : b.app - a.app))
    .slice(0, p.rows),
)
const largestTop = $derived(
  Math.max(1, ...largest.map((r) => (p.size === 'disk' ? r.disk : r.app))),
)
const types = $derived(typeRows(p.view.types, p.size))
const grew = $derived(p.view.growth.slice(0, p.rows))
const grewTop = $derived(Math.max(1, ...grew.map((r) => r.grew)))
const hints = $derived(
  [...p.view.hints]
    .sort((a, b) => (p.size === 'disk' ? b.disk - a.disk : b.app - a.app))
    .slice(0, p.rows),
)
const hintTop = $derived(Math.max(1, ...hints.map((r) => (p.size === 'disk' ? r.disk : r.app))))
const scope = $derived(
  p.view.at.length === 0 ? p.rootLabel : `IN ${(p.view.at.at(-1) ?? '').toUpperCase()}`,
)
const fromView = (rootAt: readonly string[]): string[] => rootAt.slice(p.view.at.length)
</script>

<div class="side" data-testid="diskmap-side">
  <section class="card sel" data-testid="diskmap-selected">
    <div class="head">
      <span class="label">{p.selected === null ? 'THIS FOLDER' : 'SELECTED'}</span>
      <span class="label">{p.node.k === 'd' ? 'FOLDER' : p.node.k === 'f' ? 'FILE' : 'GROUP'}</span>
    </div>
    <div class="name">{p.selected === null && p.view.at.length === 0 ? p.rootLabel : nodeLabel(p.node)}</div>
    <div class="big num">{formatBytes(sizeOf(p.node, p.size))}</div>
    {#if share !== null}
      <div class="row"><span>{shareLabel}</span><span>{(share * 100).toFixed(1)}%</span></div>
    {/if}
    <div class="row">
      <span>{p.size === 'disk' ? 'APPARENT' : 'ON DISK'}</span>
      <span>{formatBytes(p.size === 'disk' ? p.node.app : p.node.disk)}</span>
    </div>
    {#if p.node.k === 'f'}
      <div class="row"><span>TYPE</span><span>{(p.node.type ?? 'other').toUpperCase()}</span></div>
    {:else}
      <div class="row"><span>FILES · FOLDERS</span><span>{countText(p.node.files)} · {countText(p.node.dirs)}</span></div>
    {/if}
    {#if p.node.mtime > 0}
      <div class="row"><span>LAST CHANGED</span><span>{ageText(p.now, p.node.mtime)}</span></div>
    {/if}
    {#if since !== null && p.node.grew !== null}
      <div class="row"><span>SINCE {since}</span><span class:up={p.node.grew > 0}>{signedBytes(p.node.grew)}</span></div>
    {/if}
    {#if isCloud(p.node)}
      <div class="row"><span>CLOUD</span><span>ONLINE-ONLY FILES TAKE NO DISK</span></div>
    {/if}
    {#if p.node.locked}
      <div class="row"><span>ACCESS</span><span>DENIED · NOT COUNTED</span></div>
    {/if}
    {#if p.node.pending}
      <div class="row"><span>NOT SCANNED YET</span><span>THE LAST SCAN’S SIZE</span></div>
    {/if}
    {#if p.node.links === 'within'}
      <div class="row"><span>HARD LINKS</span><span>COUNTED WITHIN THIS FOLDER</span></div>
    {/if}
    {#if p.node.k === 'd' || p.node.k === 'f'}
      <div class="acts">
        {#if p.node.k === 'd' && p.selected !== null}
          <button type="button" class="btn" onclick={() => p.onopen(here)}>OPEN ▸</button>
        {/if}
        <button type="button" class="btn" onclick={() => p.onshow(here)}>{revealLabel(window.elecdex.system.platform)}</button>
        <button type="button" class="btn" data-testid="diskmap-copy" onclick={() => p.oncopy(here)}>
          {p.copied ? 'COPIED' : 'COPY PATH'}
        </button>
        {#if p.node.k === 'd'}
          <button
            type="button"
            class="btn"
            data-testid="diskmap-rescan-here"
            disabled={p.rescanBlocked !== null}
            onclick={() => p.onrescan(here)}>RESCAN HERE</button
          >
        {/if}
      </div>
      {#if p.node.k === 'd' && p.rescanBlocked !== null}<p class="why">{p.rescanBlocked}</p>{/if}
    {/if}
  </section>

  {#if largest.length > 0}
    <section class="card" data-testid="diskmap-largest">
      <div class="head"><span class="label">LARGEST FILES</span><span class="label">{scope}</span></div>
      <div class="list">
        {#each largest as row (row.at.join('/'))}
          {@const bytes = p.size === 'disk' ? row.disk : row.app}
          <button type="button" class="it" onclick={() => p.onreveal(row.at)}>
            <span class="n">{row.at.at(-1)}</span><span class="v">{formatBytes(bytes)}</span>
            <i class="bar" style:width="{(bytes / largestTop) * 100}%"></i>
          </button>
        {/each}
      </div>
    </section>
  {/if}

  {#if types.length > 0}
    <section class="card" data-testid="diskmap-types">
      <div class="head"><span class="label">BY TYPE</span></div>
      <div class="typebar">
        {#each types as t (t.type)}<i style:width="{t.share * 100}%" style:background={typeColor(p.palette, t.type)}></i>{/each}
      </div>
      <div class="list">
        {#each types.slice(0, Math.max(3, p.rows - 1)) as t (t.type)}
          <div class="it static">
            <span class="n"><i class="swatch" style:background={typeColor(p.palette, t.type)}></i>{t.type.toUpperCase()}</span>
            <span class="v">{formatBytes(t.bytes)} · {(t.share * 100).toFixed(0)}%</span>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  {#if since !== null}
    <section class="card" data-testid="diskmap-grew">
      <div class="head"><span class="label">GREW SINCE</span><span class="label">{since}</span></div>
      <div class="list">
        {#each grew as row (row.at.join('/'))}
          <button type="button" class="it" onclick={() => p.onreveal(fromView(row.at))}>
            <span class="n">{relName(row.at, p.view.at)}</span><span class="v up">{signedBytes(row.grew)}</span>
            <i class="bar" style:width="{(row.grew / grewTop) * 100}%"></i>
          </button>
        {:else}
          <p class="none">NOTHING GREW PAST THE THRESHOLD</p>
        {/each}
      </div>
    </section>
  {/if}

  {#if hints.length > 0}
    <section class="card" data-testid="diskmap-hints">
      <div class="head"><span class="label">USUALLY SAFE TO CLEAR</span></div>
      <div class="list">
        {#each hints as row (row.at.join('/'))}
          {@const bytes = p.size === 'disk' ? row.disk : row.app}
          <button type="button" class="it hint" onclick={() => p.onreveal(row.at)}>
            <span class="n">{relName([...p.view.at, ...row.at], p.view.at)}</span><span class="v">{formatBytes(bytes)}</span>
            <span class="tag">{HINT_LABELS[row.kind]}</span>
            <i class="bar" style:width="{(bytes / hintTop) * 100}%"></i>
          </button>
        {/each}
      </div>
    </section>
  {/if}
</div>

<style>
.side {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--panel-rule) transparent;
  padding-right: 0.2rem;
}
:global(.diskmap.narrow) .side {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem 0.8rem;
}
:global(.diskmap.narrow) .sel {
  grid-column: 1 / -1;
}
.card {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.4rem;
}
.label {
  font-size: var(--step--2);
  letter-spacing: var(--tracking-wide, 0.12em);
  text-transform: uppercase;
  color: var(--text-muted);
}
.name {
  font-family: var(--font-mono);
  font-size: var(--step-0);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--accent-strong);
}
.big {
  font-family: var(--font-display);
  font-size: var(--step-2);
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.row {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  font-family: var(--font-mono);
  font-size: var(--step--1);
}
.row span:first-child {
  color: var(--text-muted);
}
.up {
  color: var(--warn);
}
.acts {
  display: flex;
  gap: 0.3rem;
  margin-top: 0.2rem;
  flex-wrap: wrap;
}
.why,
.none {
  margin: 0;
  font-size: var(--step--1);
  color: var(--text-muted);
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
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.list {
  display: flex;
  flex-direction: column;
  gap: 0.08rem;
  font-family: var(--font-mono);
  font-size: var(--step--1);
}
.it {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0 0.5rem;
  align-items: baseline;
  position: relative;
  padding: 0.02rem 0.2rem;
  background: none;
  border: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.it.static {
  cursor: default;
}
.it:not(.static):hover,
.it:focus-visible {
  background: var(--accent-faint);
}
.n {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.v {
  font-variant-numeric: tabular-nums;
}
.tag {
  grid-column: 1 / -1;
  font-size: var(--step--2);
  letter-spacing: 0.06em;
  color: var(--text-muted);
}
.bar {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 1px;
  background: var(--accent-dim);
}
.typebar {
  display: flex;
  height: 0.45rem;
  gap: 1px;
  margin: 0.15rem 0 0.1rem;
}
.typebar i {
  display: block;
  height: 100%;
}
.swatch {
  display: inline-block;
  width: 0.55rem;
  height: 0.55rem;
  margin-right: 0.35rem;
}
</style>
