import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import type { NetEthernet } from '@shared/ethernet'
import type {
  Battery,
  DiskIo,
  DiskVolumes,
  GpuInfo,
  GpuUsage,
  MemSwap,
  NetInterface,
  NetPing,
  NetThroughput,
  ProcessEntry,
  ProcessList,
} from '@shared/metrics'
import { lostAfter } from '@shared/metrics'
import type { NetWifi, NetWifiEvents } from '@shared/wifi'
import { type RawDrive, windowsDiskIo, windowsVolumes } from './disks.js'
import {
  ETHER_INFO_ENV,
  ETHER_INFO_SCRIPT,
  ETHER_SCRIPT,
  ETHER_SCRIPT_ENV,
  ETHER_SOURCE,
  ETHER_SOURCE_ENV,
  ETHER_WATCH_ENV,
  ETHER_WATCH_SOURCE,
  etherScript,
  parseEtherLine,
  type RawEtherLine,
  toNetEthernet,
} from './ethernet/windows.js'
import {
  GPU_SOURCE,
  GPU_SOURCE_ENV,
  GPU_STEP,
  parseGpuRows,
  type RawGpu,
  windowsGpuInfo,
  windowsGpuUsage,
} from './gpu/windows.js'
import { SAMPLER_KINDS, SamplerDemand, type SamplerKind } from './sampler-demand.js'
import {
  parseWifiLine,
  probeStep,
  type RawProbe,
  type RawWlan,
  type RawWlanEvent,
  toNetWifi,
  toWifiEvents,
  WLAN_SCRIPT,
} from './wifi/windows.js'

/**
 * Frequent metrics on Windows, without spawning a process per reading.
 *
 * systeminformation implements most of its Windows readings by starting a fresh
 * PowerShell (or wmic, or ping.exe) for every call. PowerShell's cold start costs
 * several hundred milliseconds across multiple cores. Measured system-wide on an
 * i5-1335U, the default layout's monitoring cost ~144% of one core that way.
 * systeminformation's "persistent PowerShell" mode would avoid the cold start,
 * but on the same machine every call after the first hung indefinitely.
 *
 * Instead we keep ONE PowerShell alive, running a loop that reads through .NET
 * APIs - IP Helper for interfaces, the process table, ICMP for ping,
 * SystemInformation for power - and writes a JSON line per reading. Only the
 * page file needs WMI, and that is read every 30 seconds. It reads only the
 * kinds the collector has asked for lately (sampler-demand.ts), told on its
 * standard input: with the window put away and only the charts sampling, no
 * process table, socket table or ping is taken.
 *
 * Rates are computed here, in Node, from successive raw counters, in pure
 * functions that are unit-tested.
 */

// ---------------------------------------------------------------------------
// Raw readings, as emitted by the sampler script
// ---------------------------------------------------------------------------

export interface RawAdapter {
  /** Adapter name, e.g. "Wi-Fi". */
  n: string
  up: boolean
  /** Cumulative bytes. */
  rx: number
  tx: number
}

export interface RawProcess {
  id: number
  /** Image name without extension. */
  n: string
  /** Cumulative CPU time in milliseconds; null where access is denied. */
  c: number | null
  /** Working set, bytes. */
  m: number
}

export interface RawIface {
  n: string
  ip4: string | null
  mac: string | null
  /** Has an IPv4 default gateway - i.e. carries the default route. */
  gw: boolean
}

export interface RawPower {
  /** 0-1, or 2.55 (255%) when Windows does not know. */
  pct: number
  /** PowerLineStatus: 'Online' | 'Offline' | 'Unknown'. */
  line: string
  /** BatteryChargeStatus flags: 8 = charging, 128 = no system battery, 255 = unknown. */
  status: number
  /** BatteryLifeRemaining: seconds left on battery, -1 on AC or while Windows does not know. */
  left: number
}

export interface RawSwap {
  totalMb: number
  usedMb: number
}

export interface Reading<T> {
  /** Epoch milliseconds when the line was received. */
  at: number
  data: T[]
}

/**
 * A listening process's executable and command line (`p`, `e`, `c`), read
 * once per process by the sampler. Empty for a process that is not ours to open.
 */
export interface RawListener {
  p: number
  e: string
  c: string
}

export type SamplerLine =
  | { kind: 'net'; data: RawAdapter[] }
  | { kind: 'proc'; data: RawProcess[] }
  | { kind: 'iface'; data: RawIface[] }
  | { kind: 'ping'; ms: number | null }
  | { kind: 'tcp'; rows: string[] }
  | { kind: 'lsnr'; data: RawListener[] }
  | { kind: 'power'; data: RawPower }
  | { kind: 'swap'; data: RawSwap }
  | { kind: 'drives'; data: RawDrive[] }
  | { kind: 'dio'; data: { r: number; w: number; idle: number | null } }
  | { kind: 'wlan'; data: RawWlan[] }
  | { kind: 'probe'; data: RawProbe }
  | { kind: 'wlanlog'; data: RawWlanEvent[] }
  | { kind: 'gpu'; data: RawGpu[] }
  | { kind: 'ether'; data: RawEtherLine }

// ---------------------------------------------------------------------------
// Pure computations
// ---------------------------------------------------------------------------

/** Adapters that never carry real traffic. */
const IGNORED_ADAPTER = /loopback|pseudo-interface|isatap|teredo/i

/**
 * Picks the adapter to report. `preferred` - the adapter holding the default
 * route - wins when it is present and up; otherwise the busiest real adapter,
 * which is the same one in practice.
 */
export function pickAdapter(
  adapters: readonly RawAdapter[],
  preferred: string | null = null,
): RawAdapter | null {
  if (preferred !== null) {
    const match = adapters.find((a) => a.n === preferred && a.up)
    if (match) return match
  }
  let best: RawAdapter | null = null
  for (const a of adapters) {
    if (!a.up || IGNORED_ADAPTER.test(a.n)) continue
    if (best === null || a.rx + a.tx > best.rx + best.tx) best = a
  }
  return best
}

/** Bytes per second between two readings of the same adapter. */
export function computeThroughput(
  previous: Reading<RawAdapter> | null,
  current: Reading<RawAdapter>,
  preferred: string | null = null,
): NetThroughput {
  const adapter = pickAdapter(current.data, preferred)
  if (adapter === null) return { iface: null, rxSec: 0, txSec: 0, rxTotal: 0, txTotal: 0 }

  const before = previous?.data.find((a) => a.n === adapter.n)
  const seconds = previous ? (current.at - previous.at) / 1000 : 0

  // A counter that went backwards means the adapter was reset: report zero for
  // this interval rather than a huge negative (or wrapped) rate.
  const rate = (now: number, then: number | undefined): number =>
    then === undefined || seconds <= 0 || now < then ? 0 : (now - then) / seconds

  return {
    iface: adapter.n,
    rxSec: rate(adapter.rx, before?.rx),
    txSec: rate(adapter.tx, before?.tx),
    rxTotal: adapter.rx,
    txTotal: adapter.tx,
  }
}

/** pid 0 is the Idle pseudo-process, whose "CPU time" is idle time. */
const isPseudoProcess = (p: RawProcess): boolean => p.id === 0 || p.n === '' || p.n === 'Idle'

/** CPU milliseconds spent since the baseline; zero when either side is unknown. */
function cpuDelta(p: RawProcess, before: number | undefined): number {
  if (p.c === null || before === undefined || p.c < before) return 0
  return p.c - before
}

/**
 * CPU and memory per program between two process-table readings.
 *
 * CPU is the share of all cores (0-100), which is what systeminformation reports
 * elsewhere, grouped by program name as eDEX-UI's excludeThreadsFromToplist did.
 * A process first seen in `current` has no baseline and counts as zero for this
 * interval; a pid that was reused by a different program is not confused with
 * the old one, because baselines are matched on pid AND name.
 */
export function computeTopProcesses(
  previous: Reading<RawProcess> | null,
  current: Reading<RawProcess>,
  options: { cores: number; totalMemory: number; limit: number },
): ProcessList {
  const baseline = new Map<string, number>()
  for (const p of previous?.data ?? []) {
    if (p.c !== null) baseline.set(`${p.id}:${p.n}`, p.c)
  }

  const elapsedMs = previous ? current.at - previous.at : 0
  const capacityMs = elapsedMs * Math.max(1, options.cores)

  const byName = new Map<string, ProcessEntry>()
  for (const p of current.data) {
    if (isPseudoProcess(p)) continue

    const cpuMs = cpuDelta(p, baseline.get(`${p.id}:${p.n}`))
    const cpu = capacityMs > 0 ? (cpuMs / capacityMs) * 100 : 0
    const mem = options.totalMemory > 0 ? (p.m / options.totalMemory) * 100 : 0

    const existing = byName.get(p.n)
    if (existing) {
      existing.cpu += cpu
      existing.mem += mem
    } else {
      byName.set(p.n, { pid: p.id, name: p.n, cpu, mem })
    }
  }

  const top = [...byName.values()]
    .sort((a, b) => b.cpu - a.cpu || b.mem - a.mem)
    .slice(0, options.limit)
  return { all: current.data.length, top }
}

/**
 * The peers of the established rows, which is all the globe wants.
 *
 * MIB_TCP_STATE numbers ESTABLISHED 5, and .NET's TcpState enum happens to use
 * the same numbering, so the fallback table reads the same way.
 */
export function establishedRemotes(rows: readonly string[]): string[] {
  const remotes: string[] = []
  for (const row of rows) {
    const fields = row.split('|')
    if (fields[1] !== '5') continue
    const remote = fields[4] ?? ''
    if (remote !== '') remotes.push(remote)
  }
  return remotes
}

/** The interface holding the default route, as NetInterface. */
export function toNetInterface(ifaces: readonly RawIface[]): NetInterface {
  // With no default route (offline), fall back to any real adapter with an
  // address - but never loopback, which always has one.
  const chosen =
    ifaces.find((i) => i.gw) ??
    ifaces.find((i) => i.ip4 !== null && !IGNORED_ADAPTER.test(i.n)) ??
    null
  if (chosen === null) return { iface: null, ip4: null, mac: null, state: 'down' }
  return { iface: chosen.n, ip4: chosen.ip4, mac: chosen.mac, state: chosen.gw ? 'up' : 'down' }
}

const CHARGING = 8
const NO_BATTERY = 128
const UNKNOWN = 255

/** SystemInformation.PowerStatus as Battery. */
export function toBattery(power: RawPower): Battery {
  const hasBattery = (power.status & NO_BATTERY) === 0 && power.status !== UNKNOWN
  const percent = hasBattery && power.pct >= 0 && power.pct <= 1 ? power.pct * 100 : null
  return {
    hasBattery,
    percent,
    isCharging: hasBattery && (power.status & CHARGING) !== 0,
    acConnected: power.line === 'Online',
    remainingSeconds: hasBattery && power.left > 0 ? power.left : null,
  }
}

const MIB = 1024 * 1024

/** Win32_PageFileUsage as the swap part of MemSwap. */
export function toSwap(swap: RawSwap, freeMemory: number): MemSwap {
  // Windows has no separate reclaimable-cache figure here, so "available" is
  // simply free memory and the memory panel shows no cached tier.
  return {
    total: swap.totalMb * MIB,
    used: swap.usedMb * MIB,
    available: freeMemory,
    active: 0,
  }
}

/**
 * The socket table's rows, which are packed strings rather than objects: a
 * machine can hold thousands of sockets, and `family|state|local|port|remote|
 * port|pid` is a third of the JSON the same row would take as an object.
 */
function packedRows(data: unknown): string[] {
  const list = Array.isArray(data) ? data : data == null ? [] : [data]
  return list.filter((row): row is string => typeof row === 'string')
}

/** Parses one sampler line. Returns null for anything that is not a reading. */
export function parseSamplerLine(line: string): SamplerLine | null {
  let message: unknown
  try {
    message = JSON.parse(line)
  } catch {
    return null
  }
  if (!isRecord(message)) return null
  const { t, data } = message
  // ConvertTo-Json collapses a one-element array into a bare object.
  const rows = (Array.isArray(data) ? data : data == null ? [] : [data]).filter(isRecord)

  switch (t) {
    case 'net':
      return {
        kind: 'net',
        data: rows.map((r) => ({
          n: str(r.n),
          up: r.up === true,
          rx: finite(r.rx),
          tx: finite(r.tx),
        })),
      }
    case 'proc':
      return {
        kind: 'proc',
        data: rows.map((r) => ({
          id: finite(r.id),
          n: str(r.n),
          c: finiteOrNull(r.c),
          m: finite(r.m),
        })),
      }
    case 'tcp':
      return { kind: 'tcp', rows: packedRows(data) }
    case 'lsnr':
      return {
        kind: 'lsnr',
        data: rows.map((r) => ({ p: finite(r.p), e: str(r.e), c: str(r.c).slice(0, 4096) })),
      }
    case 'iface':
      return {
        kind: 'iface',
        data: rows.map((r) => ({
          n: str(r.n),
          ip4: str(r.ip4) || null,
          mac: str(r.mac) || null,
          gw: r.gw === true,
        })),
      }
    case 'ping':
      return { kind: 'ping', ms: isRecord(data) ? finiteOrNull(data.ms) : null }
    case 'power':
      return isRecord(data)
        ? {
            kind: 'power',
            data: {
              pct: finite(data.pct),
              line: str(data.line),
              status: finite(data.status),
              left: finite(data.left),
            },
          }
        : null
    case 'swap':
      return isRecord(data)
        ? { kind: 'swap', data: { totalMb: finite(data.totalMb), usedMb: finite(data.usedMb) } }
        : null
    case 'drives':
      return {
        kind: 'drives',
        data: rows.map((r) => ({
          n: str(r.n),
          label: str(r.label),
          fs: str(r.fs),
          type: str(r.type),
          total: finite(r.total),
          free: finite(r.free),
        })),
      }
    case 'dio':
      return isRecord(data)
        ? {
            kind: 'dio',
            data: { r: finite(data.r), w: finite(data.w), idle: finiteOrNull(data.idle) },
          }
        : null
    case 'gpu':
      return { kind: 'gpu', data: parseGpuRows(data) }
    case 'ether':
      return { kind: 'ether', data: parseEtherLine(data) }
    default:
      return parseWifiLine(t, data) ?? null
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const finite = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const finiteOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null
const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))

// ---------------------------------------------------------------------------
// The long-lived sampler process
// ---------------------------------------------------------------------------

/**
 * The loop PowerShell runs, one tick per second:
 *   every tick       interface byte counters; Wi-Fi and its echoes (wifi/windows.ts);
 *                    the wired adapters, while wanted (ethernet/windows.ts)
 *   every 5 ticks    process table, interface addresses, TCP sockets, ping, the WLAN log
 *   every 2 ticks    disk read/write rates and busy time (performance counters)
 *   every tick       GPU engine loads and memory (gpu/windows.ts), while wanted
 *   every 30 ticks   power status, page file (the only WMI read), drives
 *
 * The socket table comes from iphlpapi's GetExtendedTcpTable, because it is the
 * only source that says which process holds a socket: .NET leaves the owner out
 * and `netstat -ano` would be a process per reading. Compiling the P/Invoke
 * costs a second, so it happens once, with the performance counters, after the
 * first round of readings is out; a machine that cannot compile it falls back to
 * .NET's own table, which is the same rows without their owners.
 *
 * It must never outlive us. Windows does not take child processes down with
 * their parent, and the collector is ended with a hard kill, so an unguarded
 * loop would run forever as an orphan. The script therefore exits as soon as
 * its parent is gone, or as soon as a write to the pipe fails.
 */
/**
 * The C# the sampler compiles once, to read the socket table with its owners.
 *
 * GetExtendedTcpTable with TCP_TABLE_OWNER_PID_ALL returns every socket -
 * listening ones included - each with the pid of the process holding it. The
 * ports in MIB_TCPROW_OWNER_PID are in network byte order in the low half of a
 * DWORD, hence the swap; a listening row's remote address is zero, which the
 * reader drops when it sees the state.
 *
 * Kept in its own constant rather than inline, so the PowerShell around it stays
 * readable. It goes into a single-quoted here-string, so nothing in it is
 * expanded: it must contain no line beginning with the here-string terminator.
 */
const TCP_TABLE_SOURCE = `
using System;
using System.Collections.Generic;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;

public class ElecdexTcpTable {
  [DllImport("iphlpapi.dll", SetLastError = true)]
  static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool order, int af, int cls, int reserved);

  [StructLayout(LayoutKind.Sequential)]
  struct Row4 {
    public uint state;
    public uint localAddr;
    public uint localPort;
    public uint remoteAddr;
    public uint remotePort;
    public uint pid;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct Row6 {
    [MarshalAs(UnmanagedType.ByValArray, SizeConst = 16)] public byte[] localAddr;
    public uint localScope;
    public uint localPort;
    [MarshalAs(UnmanagedType.ByValArray, SizeConst = 16)] public byte[] remoteAddr;
    public uint remoteScope;
    public uint remotePort;
    public uint state;
    public uint pid;
  }

  [DllImport("ntdll.dll")]
  static extern int NtQueryInformationProcess(IntPtr process, int cls, IntPtr info, int length, out int returned);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr OpenProcess(int access, bool inherit, int pid);

  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr handle);

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
  static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);

  const int AF_INET = 2;
  const int AF_INET6 = 23;
  const int OWNER_PID_ALL = 5;
  // A pane draws a few hundred rows at most; this only bounds what crosses the pipe.
  const int MAX_ROWS = 2000;

  const int PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
  const int PROCESS_COMMAND_LINE_INFORMATION = 60;

  // A listening process's executable and command line. The limited right is
  // enough for the user's own processes, the only ones worth naming; a service's
  // is refused without elevation and comes back empty, which is fine.
  public static string[] Owner(int pid) {
    IntPtr process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
    if (process == IntPtr.Zero) return new string[] { "", "" };
    try {
      StringBuilder name = new StringBuilder(1024);
      int size = name.Capacity;
      string exe = QueryFullProcessImageName(process, 0, name, ref size) ? name.ToString() : "";
      return new string[] { exe, CommandLine(process) };
    } finally {
      CloseHandle(process);
    }
  }

  // The answer is a UNICODE_STRING (two lengths, then a pointer at the next
  // pointer-aligned offset) followed by the text it points at.
  static string CommandLine(IntPtr process) {
    int length;
    NtQueryInformationProcess(process, PROCESS_COMMAND_LINE_INFORMATION, IntPtr.Zero, 0, out length);
    if (length <= 0 || length > 65536) return "";
    IntPtr buffer = Marshal.AllocHGlobal(length);
    try {
      if (NtQueryInformationProcess(process, PROCESS_COMMAND_LINE_INFORMATION, buffer, length, out length) != 0) return "";
      int bytes = Marshal.ReadInt16(buffer) & 0xFFFF;
      return Marshal.PtrToStringUni(Marshal.ReadIntPtr(buffer, IntPtr.Size), bytes / 2);
    } finally {
      Marshal.FreeHGlobal(buffer);
    }
  }

  static int Port(uint value) {
    return (int)(((value & 0xFF) << 8) | ((value >> 8) & 0xFF));
  }

  public static string[] Rows() {
    List<string> rows = new List<string>();
    Collect(rows, AF_INET);
    Collect(rows, AF_INET6);
    return rows.ToArray();
  }

  static void Collect(List<string> rows, int af) {
    int size = 0;
    GetExtendedTcpTable(IntPtr.Zero, ref size, false, af, OWNER_PID_ALL, 0);
    if (size <= 0) return;
    IntPtr buffer = Marshal.AllocHGlobal(size);
    try {
      if (GetExtendedTcpTable(buffer, ref size, false, af, OWNER_PID_ALL, 0) != 0) return;
      int count = Marshal.ReadInt32(buffer);
      IntPtr at = (IntPtr)((long)buffer + 4);
      int stride = Marshal.SizeOf(af == AF_INET ? typeof(Row4) : typeof(Row6));
      for (int i = 0; i < count && rows.Count < MAX_ROWS; i++) {
        rows.Add(af == AF_INET ? Format4(at) : Format6(at));
        at = (IntPtr)((long)at + stride);
      }
    } finally {
      Marshal.FreeHGlobal(buffer);
    }
  }

  static string Format4(IntPtr at) {
    Row4 row = (Row4)Marshal.PtrToStructure(at, typeof(Row4));
    return string.Format("4|{0}|{1}|{2}|{3}|{4}|{5}", row.state, new IPAddress((long)row.localAddr),
      Port(row.localPort), new IPAddress((long)row.remoteAddr), Port(row.remotePort), row.pid);
  }

  static string Format6(IntPtr at) {
    Row6 row = (Row6)Marshal.PtrToStructure(at, typeof(Row6));
    return string.Format("6|{0}|{1}|{2}|{3}|{4}|{5}", row.state, new IPAddress(row.localAddr),
      Port(row.localPort), new IPAddress(row.remoteAddr), Port(row.remotePort), row.pid);
  }
}
`

const script = (parentPid: number, pingHost: string): string => `
$ErrorActionPreference = 'SilentlyContinue'
# UTF-8 out, as the collector reads it. Left to the console's code page (Shift-JIS on a
# Japanese Windows), a name or a reason in the system's language came out mangled, and a
# trail byte of 0x5C - a backslash, the second byte of katakana SO - escaped the quote
# after it, so the whole line failed to parse and the reading was lost.
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Windows.Forms
$parent = ${parentPid}
$tcpSource = @'${TCP_TABLE_SOURCE}'@
$gpuSource = $env:${GPU_SOURCE_ENV}
$gpuMode = 'unset'
$pinger = New-Object System.Net.NetworkInformation.Ping
${WLAN_SCRIPT}
${etherScript(pingHost)}
$tick = 0
$tcpMode = 'unset'
$diskRead = $null
$diskReady = -1
$procAgain = -1

# What the collector wants read, one line of kinds on standard input whenever it
# changes (sampler-demand.ts). Read without waiting: the read is a task looked at
# once a tick. A kind newly wanted is read on the tick it arrives (the fresh set).
$in = [Console]::OpenStandardInput()
$inBuf = New-Object byte[] 4096
$inText = ''
$pending = $in.ReadAsync($inBuf, 0, $inBuf.Length)
$want = @{}
$fresh = @{}
function ReadWanted {
  while ($null -ne $script:pending -and $script:pending.IsCompleted) {
    $n = 0
    try { $n = $script:pending.Result } catch { $n = 0 }
    if ($n -le 0) { $script:pending = $null; break }
    $script:inText += [System.Text.Encoding]::UTF8.GetString($script:inBuf, 0, $n)
    while ($script:inText.Contains("\`n")) {
      $i = $script:inText.IndexOf("\`n")
      $line = $script:inText.Substring(0, $i).Trim()
      $script:inText = $script:inText.Substring($i + 1)
      $next = @{}
      foreach ($k in $line.Split(',')) { if ($k) { $next[$k] = $true } }
      foreach ($k in $next.Keys) { if (-not $script:want.ContainsKey($k)) { $script:fresh[$k] = $true } }
      $script:want = $next
    }
    $script:pending = $script:in.ReadAsync($script:inBuf, 0, $script:inBuf.Length)
  }
}
function Due($k, $every) {
  return $script:want.ContainsKey($k) -and ($script:fresh.ContainsKey($k) -or $script:tick % $every -eq 0)
}

function TcpRows {
  if ($tcpMode -eq 'pinvoke') { return [ElecdexTcpTable]::Rows() }
  # Without the P/Invoke: the same rows, with 0 for every owner. .NET numbers
  # TcpState exactly as MIB_TCP_STATE does, so the state needs no translation.
  $out = New-Object System.Collections.ArrayList
  foreach ($c in [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpConnections()) {
    $l = $c.LocalEndPoint
    $r = $c.RemoteEndPoint
    $fam = 4
    if ($r.AddressFamily -eq 'InterNetworkV6') { $fam = 6 }
    [void]$out.Add(('{0}|{1}|{2}|{3}|{4}|{5}|0' -f $fam, [int]$c.State, $l.Address, $l.Port, $r.Address, $r.Port))
  }
  return $out.ToArray()
}
# The owners of the listening sockets, read once per process and forgotten when
# it stops listening, so a pid Windows hands to a new process is read afresh.
$owners = @{}
function ListenOwners($rows) {
  if ($tcpMode -ne 'pinvoke') { return @() }
  $seen = @{}
  foreach ($r in $rows) {
    $f = $r.Split('|')
    if ($f[1] -ne '2') { continue }
    $id = [int]$f[6]
    if ($id -le 4 -or $seen.ContainsKey($id)) { continue }
    $seen[$id] = $true
    if (-not $owners.ContainsKey($id)) {
      $o = [ElecdexTcpTable]::Owner($id)
      # Cut here as well as in the collector: the line crosses the pipe every five seconds.
      $c = if ($o[1].Length -gt 4096) { $o[1].Substring(0, 4096) } else { $o[1] }
      $owners[$id] = @{ p = $id; e = $o[0]; c = $c }
    }
  }
  foreach ($k in @($owners.Keys)) { if (-not $seen.ContainsKey($k)) { $owners.Remove($k) } }
  return @($owners.Values)
}
function EmitTcp {
  # The P/Invoke table is compiled the first time sockets are wanted: about a second, once.
  if ($script:tcpMode -eq 'unset') {
    try {
      Add-Type -TypeDefinition $script:tcpSource
      $null = [ElecdexTcpTable]::Rows()
      $script:tcpMode = 'pinvoke'
    } catch { $script:tcpMode = 'managed' }
  }
  $rows = @(TcpRows)
  # The owners before the table: whoever waits on the table finds its owners already there.
  Emit 'lsnr' @(ListenOwners $rows)
  Emit 'tcp' $rows
}
function Emit($t, $data) {
  try {
    [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 8 -InputObject @{ t = $t; data = $data }))
  } catch { exit 0 }
}
while ($true) {
  $alive = $false
  try { $null = [System.Diagnostics.Process]::GetProcessById($parent); $alive = $true } catch {}
  if (-not $alive) { exit 0 }
  ReadWanted

  if ($want.ContainsKey('net') -or (Due 'iface' 5)) {
    $adapters = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()
  }
  if ($want.ContainsKey('net')) {
    $net = foreach ($a in $adapters) {
      $s = $a.GetIPStatistics()
      @{ n = $a.Name; up = ($a.OperationalStatus -eq 'Up'); rx = $s.BytesReceived; tx = $s.BytesSent }
    }
    Emit 'net' @($net)
  }

  # The CPU share needs two readings: one newly wanted is read again on the next tick.
  if ((Due 'proc' 5) -or ($want.ContainsKey('proc') -and $tick -eq $procAgain)) {
    if ($fresh.ContainsKey('proc')) { $procAgain = $tick + 1 }
    $procs = foreach ($p in [System.Diagnostics.Process]::GetProcesses()) {
      $c = $null
      try { $c = $p.TotalProcessorTime.TotalMilliseconds } catch {}
      @{ id = $p.Id; n = $p.ProcessName; c = $c; m = $p.WorkingSet64 }
    }
    Emit 'proc' @($procs)
  }

  if (Due 'iface' 5) {
    $ifaces = foreach ($a in $adapters) {
      if ($a.OperationalStatus -ne 'Up') { continue }
      $props = $a.GetIPProperties()
      $v4 = $props.UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' } | Select-Object -First 1
      $gw = $props.GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' } | Select-Object -First 1
      $mac = ($a.GetPhysicalAddress().ToString() -replace '(..)(?!$)', '$1:').ToLower()
      @{ n = $a.Name; ip4 = if ($v4) { $v4.Address.ToString() } else { $null }; mac = $mac; gw = [bool]$gw }
    }
    Emit 'iface' @($ifaces)
  }

  if (Due 'tcp' 5) { EmitTcp }

${probeStep(pingHost)}

  if (Due 'power' 30) {
    $ps = [System.Windows.Forms.SystemInformation]::PowerStatus
    Emit 'power' @{ pct = $ps.BatteryLifePercent; line = $ps.PowerLineStatus.ToString(); status = [int]$ps.BatteryChargeStatus; left = $ps.BatteryLifeRemaining }
  }

  if (Due 'swap' 30) {
    $pf = Get-CimInstance Win32_PageFileUsage
    Emit 'swap' @{ totalMb = [int](($pf | Measure-Object AllocatedBaseSize -Sum).Sum); usedMb = [int](($pf | Measure-Object CurrentUsage -Sum).Sum) }
  }

  if (Due 'drives' 30) {
    # Network drives are left out: an unreachable share can block IsReady for seconds.
    $drives = foreach ($d in [System.IO.DriveInfo]::GetDrives()) {
      if (($d.DriveType -ne 'Fixed' -and $d.DriveType -ne 'Removable') -or -not $d.IsReady) { continue }
      @{ n = $d.Name; label = $d.VolumeLabel; fs = $d.DriveFormat; type = $d.DriveType.ToString(); total = $d.TotalSize; free = $d.AvailableFreeSpace }
    }
    Emit 'drives' @($drives)
  }

  # Performance counters by their English names, which Windows accepts in every
  # display language. Creating them takes about a second, so it happens the first
  # time disk activity is wanted; their first values are empty, so the first
  # reading goes out a tick later, and each read then takes ~2ms.
  if ($want.ContainsKey('dio')) {
    if ($diskReady -lt 0) {
      try {
        $diskRead = New-Object System.Diagnostics.PerformanceCounter('PhysicalDisk', 'Disk Read Bytes/sec', '_Total')
        $diskWrite = New-Object System.Diagnostics.PerformanceCounter('PhysicalDisk', 'Disk Write Bytes/sec', '_Total')
        $diskIdle = New-Object System.Diagnostics.PerformanceCounter('PhysicalDisk', '% Idle Time', '_Total')
        $null = $diskRead.NextValue(); $null = $diskWrite.NextValue(); $null = $diskIdle.NextValue()
      } catch { $diskRead = $null }
      $diskReady = $tick + 1
    } elseif ($fresh.ContainsKey('dio')) {
      # Wanted again after a gap: a counter's next value is its average since the last one, so
      # that one is thrown away and the reading goes out a tick later, as at first.
      if ($diskRead) { $null = $diskRead.NextValue(); $null = $diskWrite.NextValue(); $null = $diskIdle.NextValue() }
      $diskReady = $tick + 1
    } elseif ($tick -ge $diskReady -and ($tick -eq $diskReady -or $tick % 2 -eq 0)) {
      if ($diskRead) {
        Emit 'dio' @{ r = $diskRead.NextValue(); w = $diskWrite.NextValue(); idle = $diskIdle.NextValue() }
      } else {
        Emit 'dio' @{ r = 0; w = 0; idle = $null }
      }
    }
  }
${GPU_STEP}
  $fresh = @{}

  try { [Console]::Out.Flush() } catch { exit 0 }
  $tick++
  # To the next whole second, so readings land on the wall clock's seconds as the
  # pages' own timelines do, however long this tick's echoes waited.
  Start-Sleep -Milliseconds ([Math]::Max(20, 1000 - [DateTime]::Now.Millisecond))
}`

/** Stop the sampler when nothing has read from it for this long. */
const IDLE_TIMEOUT_MS = 40_000
/** How often the sampler looks at what is still wanted, and at whether it is idle. */
const WANTED_CHECK_MS = 5000
/** Give up waiting for a reading after this long. */
const FIRST_READING_TIMEOUT_MS = 20_000
/** Do not respawn a sampler that died more often than this. */
const RESPAWN_MIN_INTERVAL_MS = 5000

/** A reading being waited for, and the kinds it waits on. */
type Waiter = (() => void) & { kinds?: readonly SamplerKind[] }

/** Starts the sampler script. */
export type StartSampler = (script: string) => ChildProcessWithoutNullStreams

// The script is passed as a command, never written to or run from a file,
// so Windows' ExecutionPolicy does not apply to it.
// The GPU's and the cable's C# go beside it in the environment: on the command line as well,
// they passed Windows' 32,767-character limit (spawn ENAMETOOLONG).
export const SAMPLER_ENV = {
  [GPU_SOURCE_ENV]: GPU_SOURCE,
  [ETHER_SOURCE_ENV]: ETHER_SOURCE,
  [ETHER_INFO_ENV]: ETHER_INFO_SCRIPT,
  [ETHER_WATCH_ENV]: ETHER_WATCH_SOURCE,
  [ETHER_SCRIPT_ENV]: ETHER_SCRIPT,
}

/** The script the sampler runs, for the test that holds it under the command line's limit. */
export const samplerScript = (pingHost: string): string => script(process.pid, pingHost)

const startPowerShell: StartSampler = (text) =>
  spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', text], {
    env: { ...process.env, ...SAMPLER_ENV },
    windowsHide: true,
  })

/**
 * The echo host is written into the script, so only an address goes in - never anything that
 * could close the string, nor a leading dash.
 */
function scriptHost(host: string): string {
  if (!/^[A-Za-z0-9.:][A-Za-z0-9.:-]*$/.test(host)) throw new Error(`Invalid ping host: ${host}`)
  return host
}

export class WindowsSampler {
  private pingHost: string
  private readonly start: StartSampler
  private child: ChildProcessWithoutNullStreams | null = null
  private buffer = ''
  private lastRead = 0
  private lastSpawn = 0
  private idleTimer: ReturnType<typeof setInterval> | null = null
  private exitReason: string | null = null
  private readonly waiters = new Set<Waiter>()

  private netPrevious: Reading<RawAdapter> | null = null
  private netCurrent: Reading<RawAdapter> | null = null
  private procPrevious: Reading<RawProcess> | null = null
  private procCurrent: Reading<RawProcess> | null = null
  private ifaces: RawIface[] | null = null
  /** The last echo, and how many in a row went unanswered: counted here, once per echo. */
  private ping: { ms: number | null; lost: number } | null = null
  private tcp: string[] | null = null
  private listeners: RawListener[] = []
  private power: RawPower | null = null
  private swap: RawSwap | null = null
  private drives: RawDrive[] | null = null
  private dio: { r: number; w: number; idle: number | null } | null = null
  private wlanPrevious: Reading<RawWlan> | null = null
  private wlanCurrent: Reading<RawWlan> | null = null
  private probe: (RawProbe & { at: number }) | null = null
  /** The WLAN log's records by record id, gathered from the first read of the day on. */
  private wlanLog: Map<number, RawWlanEvent> | null = null
  private gpu: RawGpu[] | null = null
  private etherPrevious: { at: number; data: RawEtherLine } | null = null
  private etherCurrent: { at: number; data: RawEtherLine } | null = null
  private readonly demand = new SamplerDemand()
  /** Readings received, by kind: what the sampler actually did, for the tests to hold it to. */
  readonly readings = new Map<string, number>()

  /** `start` runs the script; a test gives one that answers for PowerShell. */
  constructor(pingHost: string, start: StartSampler = startPowerShell) {
    this.pingHost = scriptHost(pingHost)
    this.start = start
  }

  /**
   * A new host for the internet echo (settings.json's `network.pingHost`). It is written into the
   * script, so a running script is stopped and, while anything still reads, started again at once
   * with the new host; one that is not running takes it when it next starts. Stopping forgets
   * every reading (`stop`), so the old host's echoes and losses are never served as the new one's.
   */
  setPingHost(host: string): void {
    if (scriptHost(host) === this.pingHost) return
    this.pingHost = host
    if (this.child === null) return
    this.stop()
    const now = Date.now()
    if (now - this.lastRead > IDLE_TIMEOUT_MS && this.waiters.size === 0) return
    this.ensureRunning()
    this.tellWanted(now)
  }

  async throughput(): Promise<NetThroughput> {
    await this.until(['net', 'iface'], () => this.netCurrent !== null && this.netPrevious !== null)
    const preferred = this.ifaces?.find((i) => i.gw)?.n ?? null
    return computeThroughput(this.netPrevious, this.netCurrent as Reading<RawAdapter>, preferred)
  }

  async processes(options: {
    cores: number
    totalMemory: number
    limit: number
  }): Promise<ProcessList> {
    await this.until(['proc'], () => this.procCurrent !== null && this.procPrevious !== null)
    return computeTopProcesses(this.procPrevious, this.procCurrent as Reading<RawProcess>, options)
  }

  async netInterface(): Promise<NetInterface> {
    await this.until(['iface'], () => this.ifaces !== null)
    return toNetInterface(this.ifaces ?? [])
  }

  async netPing(): Promise<NetPing> {
    await this.until(['ping'], () => this.ping !== null)
    return { host: this.pingHost, ms: this.ping?.ms ?? null, lost: this.ping?.lost ?? 0 }
  }

  /** Remote addresses of established TCP connections, for the globe. */
  async tcpRemotes(): Promise<string[]> {
    await this.until(['tcp'], () => this.tcp !== null)
    return establishedRemotes(this.tcp ?? [])
  }

  /**
   * The whole socket table, with the process names from the reading taken on the
   * same tick: the connections pane wants the owner of every row, and the
   * sampler already knows what each pid is called.
   */
  async tcpSockets(): Promise<{
    rows: string[]
    names: Map<number, string>
    listeners: RawListener[]
  }> {
    // The names come from the process table: a table read for the globe alone has none yet.
    await this.until(['tcp', 'proc'], () => this.tcp !== null && this.procCurrent !== null)
    const names = new Map<number, string>()
    for (const process of this.procCurrent?.data ?? []) names.set(process.id, process.n)
    return { rows: this.tcp ?? [], names, listeners: this.listeners }
  }

  async battery(): Promise<Battery> {
    await this.until(['power'], () => this.power !== null)
    return toBattery(this.power as RawPower)
  }

  async memSwap(freeMemory: number): Promise<MemSwap> {
    await this.until(['swap'], () => this.swap !== null)
    return toSwap(this.swap as RawSwap, freeMemory)
  }

  async diskVolumes(): Promise<DiskVolumes> {
    await this.until(['drives'], () => this.drives !== null)
    return { volumes: windowsVolumes(this.drives ?? []) }
  }

  async diskIo(): Promise<DiskIo> {
    await this.until(['dio'], () => this.dio !== null)
    return windowsDiskIo(this.dio ?? { r: 0, w: 0, idle: null })
  }

  /**
   * The Wi-Fi interfaces and the last round of echoes. The echo round is the
   * same one `netPing` reads the internet's round trip from.
   */
  async wifi(): Promise<NetWifi> {
    await this.until(['wlan', 'probe'], () => this.wlanCurrent !== null && this.probe !== null)
    return toNetWifi(
      this.wlanPrevious,
      this.wlanCurrent as Reading<RawWlan>,
      this.probe,
      this.pingHost,
    )
  }

  async wifiEvents(): Promise<NetWifiEvents> {
    await this.until(['wlanlog'], () => this.wlanLog !== null)
    return { events: toWifiEvents(this.wlanLog?.values() ?? [], Date.now()) }
  }

  /**
   * The wired adapters and the last round of echoes, which carries their gateways'
   * echoes beside Wi-Fi's: one round for every pane.
   */
  async ethernet(): Promise<NetEthernet> {
    await this.until(['ether', 'probe'], () => this.etherCurrent !== null && this.probe !== null)
    const probe = this.probe
    return toNetEthernet(
      this.etherPrevious,
      this.etherCurrent as { at: number; data: RawEtherLine },
      probe === null
        ? null
        : {
            at: probe.at,
            host: this.pingHost,
            internet: probe.net,
            gateways: probe.gws.map((g) => ({ link: g.l, address: g.a, rtt: g.r })),
          },
    )
  }

  /** The adapters, from the first reading: DXGI's list is read once, when the counters open. */
  async gpuInfo(): Promise<GpuInfo> {
    await this.until(['gpu'], () => this.gpu !== null)
    return windowsGpuInfo(this.gpu ?? [])
  }

  async gpuUsage(): Promise<GpuUsage> {
    await this.until(['gpu'], () => this.gpu !== null)
    return windowsGpuUsage(this.gpu ?? [])
  }

  stop(): void {
    if (this.idleTimer) clearInterval(this.idleTimer)
    this.idleTimer = null
    this.child?.kill()
    this.child = null
    // Nothing read before a stop is served after it: a pane back minutes later waits for a
    // fresh reading. And a stop asked for is not a crash, so the next start is not held back.
    for (const kind of SAMPLER_KINDS) this.forget(kind)
    this.lastSpawn = 0
  }

  /**
   * Marks `kinds` wanted, starts the sampler if needed and tells it what is
   * wanted, then resolves once `ready()` holds.
   */
  private until(kinds: readonly SamplerKind[], ready: () => boolean): Promise<void> {
    const now = Date.now()
    this.lastRead = now
    this.demand.want(kinds, now)
    this.ensureRunning()
    this.tellWanted(now)
    if (ready()) return Promise.resolve()

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(check)
        reject(new Error(this.exitReason ?? 'Windows sampler produced no reading'))
      }, FIRST_READING_TIMEOUT_MS)
      const check: Waiter = Object.assign(
        () => {
          if (!ready()) return
          clearTimeout(timer)
          this.waiters.delete(check)
          resolve()
        },
        { kinds },
      )
      this.waiters.add(check)
    })
  }

  /** Sends the wanted set when it changed, and forgets the readings of kinds that lapsed. */
  private tellWanted(now: number): void {
    const change = this.demand.change(now)
    if (change === null) return
    for (const kind of change.lapsed) this.forget(kind)
    const stdin = this.child?.stdin
    if (stdin?.writable) stdin.write(`${change.line}\n`)
  }

  /** A kind no longer read: its last reading would be stale by the time it is wanted again. */
  private forget(kind: SamplerKind): void {
    switch (kind) {
      case 'net':
        this.netPrevious = this.netCurrent = null
        break
      case 'proc':
        this.procPrevious = this.procCurrent = null
        break
      case 'iface':
        this.ifaces = null
        break
      case 'tcp':
        this.tcp = null
        this.listeners = []
        break
      case 'ping':
        this.ping = null
        break
      case 'power':
        this.power = null
        break
      case 'swap':
        this.swap = null
        break
      case 'drives':
        this.drives = null
        break
      case 'dio':
        this.dio = null
        break
      case 'wlan':
        this.wlanPrevious = this.wlanCurrent = null
        break
      case 'probe':
        this.probe = null
        break
      case 'wlanlog':
        this.wlanLog = null
        break
      case 'gpu':
        this.gpu = null
        break
      case 'ether':
        this.etherPrevious = this.etherCurrent = null
        break
    }
  }

  private ensureRunning(): void {
    if (this.child !== null) return
    const now = Date.now()
    if (now - this.lastSpawn < RESPAWN_MIN_INTERVAL_MS) return
    this.lastSpawn = now
    this.exitReason = null

    const child = this.start(script(process.pid, this.pingHost))
    this.child = child
    this.buffer = ''
    // A new sampler has been told nothing: the wanted set goes to it whole.
    this.demand.restart()
    child.stdin.on('error', () => {})

    child.stdout.setEncoding('utf8')
    // Only the running sampler is heard: one stopped a moment ago may still have lines on the
    // way, from before the stop, which must not come back as readings.
    child.stdout.on('data', (chunk: string) => {
      if (this.child === child) this.onData(chunk)
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      if (this.child !== child) return
      this.exitReason = `Windows sampler: ${chunk.trim().slice(0, 300)}`
    })
    child.on('error', (error) => {
      this.exitReason = `Windows sampler failed to start: ${error.message}`
    })
    child.on('exit', (code) => {
      if (this.child !== child) return
      this.child = null
      this.exitReason ??= `Windows sampler exited with code ${code}`
      // Stale counters would produce one bogus interval after a restart, and a reading from
      // before the exit would be served as current while the next one starts: forget them all.
      for (const kind of SAMPLER_KINDS) this.forget(kind)
    })

    // Also what is wanted, on the sampler's own clock: a kind nobody asks for any more must stop
    // being read even when nothing asks for anything, until the idle limit stops the sampler.
    if (this.idleTimer === null) {
      this.idleTimer = setInterval(() => {
        const now = Date.now()
        if (now - this.lastRead > IDLE_TIMEOUT_MS) {
          this.stop()
          return
        }
        // A reading still awaited stays wanted, however long its first answer takes.
        for (const waiter of this.waiters) this.demand.want(waiter.kinds ?? [], now)
        this.tellWanted(now)
      }, WANTED_CHECK_MS)
      this.idleTimer.unref?.()
    }
  }

  private onData(chunk: string): void {
    this.buffer += chunk
    let newline = this.buffer.indexOf('\n')
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).trim()
      this.buffer = this.buffer.slice(newline + 1)
      if (line !== '') this.onLine(line)
      newline = this.buffer.indexOf('\n')
    }
  }

  private onLine(line: string): void {
    const parsed = parseSamplerLine(line)
    if (parsed === null) return
    const at = Date.now()
    this.readings.set(parsed.kind, (this.readings.get(parsed.kind) ?? 0) + 1)
    switch (parsed.kind) {
      case 'net':
        this.netPrevious = this.netCurrent
        this.netCurrent = { at, data: parsed.data }
        break
      case 'proc':
        this.procPrevious = this.procCurrent
        this.procCurrent = { at, data: parsed.data }
        break
      case 'iface':
        this.ifaces = parsed.data
        break
      case 'ping':
        // Counted per line, not per read: the collector reads on its own five-second clock and
        // may read one echo twice, or none, between two lines.
        this.ping = { ms: parsed.ms, lost: lostAfter(this.ping?.lost ?? 0, parsed.ms) }
        break
      case 'tcp':
        this.tcp = parsed.rows
        break
      case 'lsnr':
        this.listeners = parsed.data
        break
      case 'power':
        this.power = parsed.data
        break
      case 'swap':
        this.swap = parsed.data
        break
      case 'drives':
        this.drives = parsed.data
        break
      case 'dio':
        this.dio = parsed.data
        break
      case 'wlan':
        this.wlanPrevious = this.wlanCurrent
        this.wlanCurrent = { at, data: parsed.data }
        break
      case 'probe':
        this.probe = { ...parsed.data, at }
        break
      case 'gpu':
        this.gpu = parsed.data
        break
      case 'ether':
        this.etherPrevious = this.etherCurrent
        this.etherCurrent = { at, data: parsed.data }
        break
      case 'wlanlog': {
        const log = this.wlanLog ?? new Map<number, RawWlanEvent>()
        for (const record of parsed.data) log.set(record.rid, record)
        // A day's worth at most: the script sends only newer records after the first read.
        const cutoff = at - 86_400_000
        for (const [rid, record] of log) if (record.at < cutoff) log.delete(rid)
        this.wlanLog = log
        break
      }
    }
    for (const waiter of [...this.waiters]) waiter()
  }
}
