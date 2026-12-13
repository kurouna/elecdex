<script lang="ts">
import { counted, countText, formatBytes } from '@shared/diskmap/format'
import type { ActiveScan, DiskRoot, DiskView } from '@shared/diskmap/model'
import { percentOf } from './view.ts'

/**
 * The volume under the map (docs/diskmap.md §5.1): the top folders scanned, what the scan does
 * not see, and what is free; while this root is scanned, the count, where it reads, PAUSE and
 * STOP and a thin line of how far it is - a CSS width, changed with each report, never animated.
 */
interface Props {
  root: DiskRoot
  view: DiskView | null
  scan: ActiveScan | null
  compact: boolean
  onpause: () => void
  onresume: () => void
  onstop: () => void
}

const { root, view, scan, compact, onpause, onresume, onstop }: Props = $props()

const total = $derived(view?.volume?.total ?? root.total)
const free = $derived(view?.volume?.free ?? root.free)
const used = $derived(total === null || free === null ? null : total - free)
const scanned = $derived(view === null || view.live ? null : view.rootDisk)
const isDrive = $derived(root.kind === 'drive')

const segments = $derived.by(() => {
  if (total === null || total <= 0 || view === null || scanned === null) return null
  const top = view.rootTop.slice(0, 5)
  const topSum = top.reduce((s, t) => s + t.disk, 0)
  const parts = top.map((t) => ({ name: t.name, bytes: t.disk, kind: 'top' }))
  parts.push({ name: 'other', bytes: Math.max(0, scanned - topSum), kind: 'other' })
  // A folder root is part of its volume: the rest of the volume is not "unseen" but elsewhere.
  if (used !== null)
    parts.push({
      name: isDrive ? 'unseen' : 'elsewhere',
      bytes: Math.max(0, used - scanned),
      kind: 'unseen',
    })
  return parts.map((s) => ({ ...s, share: (s.bytes / total) * 100 }))
})
const unseen = $derived(
  used === null || scanned === null || !isDrive ? null : Math.max(0, used - scanned),
)
const percent = $derived(scan === null ? 0 : (percentOf(scan) ?? 0))
</script>

<div class="foot" data-testid="diskmap-volume">
  {#if scan !== null}
    <div class="scanline" data-testid="diskmap-scanline">
      <span>{scan.paused ? 'PAUSED' : 'SCANNING'}</span>
      <span>{countText(scan.files)} FILES · {formatBytes(scan.bytes)}</span>
      <span class="path">{scan.current === '' ? scan.label : scan.current}</span>
      {#if scan.paused}
        <button type="button" class="btn" onclick={onresume}>RESUME</button>
      {:else}
        <button type="button" class="btn" onclick={onpause}>PAUSE</button>
      {/if}
      <button type="button" class="btn" onclick={onstop}>STOP</button>
    </div>
    <div class="prog"><i style:width="{percent}%"></i></div>
  {/if}
  <div class="vol">
    {#if segments !== null}
      {#each segments as s (s.name + s.kind)}<i class={s.kind} style:width="{s.share}%"></i>{/each}
      <i class="free"></i>
    {:else if used !== null && total !== null}
      <i class="other" style:width="{(used / total) * 100}%"></i><i class="free"></i>
    {/if}
  </div>
  {#if !compact}
    <div class="key">
      {#if scanned !== null}<span>SCANNED <b>{formatBytes(scanned)}</b></span>{/if}
      {#if unseen !== null}<span>NOT SEEN BY THE SCAN <b>{formatBytes(unseen)}</b></span>{/if}
      {#if scanned === null && used !== null}<span>USED <b>{formatBytes(used)}</b></span>{/if}
      {#if free !== null && total !== null}<span>FREE <b>{formatBytes(free)}</b> OF {formatBytes(total)}</span>{/if}
      {#if view !== null && view.rootDenied > 0}<span>{counted(view.rootDenied, 'FOLDER')} DENIED</span>{/if}
    </div>
  {/if}
</div>

<style>
.foot {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  border-top: 1px solid var(--panel-rule);
  padding-top: 0.35rem;
  min-width: 0;
}
.vol {
  display: flex;
  height: 0.55rem;
  gap: 1px;
}
.vol i {
  display: block;
  height: 100%;
}
.vol .top {
  background: var(--accent-dim);
}
.vol .other {
  background: hsl(var(--accent-h) var(--accent-s) var(--accent-l) / 0.22);
}
.vol .unseen {
  background: var(--accent-faint);
}
.vol .free {
  flex: 1;
  outline: 1px solid var(--panel-rule);
  outline-offset: -1px;
}
.key {
  display: flex;
  gap: 0.3rem 1rem;
  flex-wrap: wrap;
  font-size: var(--step--2);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-muted);
}
.key b {
  color: var(--text);
  font-weight: 500;
  font-family: var(--font-mono);
  font-size: var(--step--1);
  letter-spacing: 0;
}
.scanline {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  font-family: var(--font-mono);
  font-size: var(--step--1);
  min-width: 0;
}
.path {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-muted);
  /* The end of the path is the part that says where: cut the start. */
  direction: rtl;
  text-align: left;
}
.prog {
  height: 2px;
  background: var(--accent-faint);
  position: relative;
  overflow: hidden;
}
.prog i {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: var(--accent);
}
.btn {
  background: transparent;
  color: inherit;
  border: 1px solid var(--panel-rule);
  padding: 0 0.45rem;
  cursor: pointer;
  font-family: var(--font-ui);
  font-size: var(--step--1);
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.btn:hover {
  border-color: var(--accent);
}
</style>
