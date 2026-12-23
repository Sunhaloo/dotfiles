// Windows only: PowerShell and other built-in programs.
import {
  exec,
  fonts,
  hc,
  home,
  notify,
  run,
  terminals,
  appHome,
  readTextFile,
  writeTextFile,
} from "herdr";
import { attempt, lines } from "./common.js";

const powershell = (script, options) =>
  attempt(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    options,
  );

// Text as a PowerShell literal. PowerShell also ends a string at curly quotes.
const quote = (s) =>
  "'" + s.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&") + "'";

export const findTool = async (name) => Boolean(await attempt("where", [name]));

export const isDir = async (path) =>
  Boolean(
    await powershell(
      `if (-not (Test-Path -LiteralPath ${quote(path)} -PathType Container)) { exit 1 }`,
    ),
  );

// Level by level, so skipped folders are never opened. Links are not followed.
export async function listDirs(root, { depth, skip, skipAtRoot = [] }) {
  skip = [...skip, "AppData"]; // huge, and not where projects live
  const script = [
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
    `$skip = @(${skip.map(quote).join(",")})`,
    `$skipAtRoot = @(${skipAtRoot.map(quote).join(",")})`,
    "$level = @('')",
    `for ($i = 0; $i -lt ${Number(depth)} -and $level.Count; $i++) {`,
    "  $level = @(foreach ($d in $level) {",
    "    foreach ($f in Get-ChildItem -LiteralPath ('./' + $d) -Directory -Force -ErrorAction SilentlyContinue) {",
    "      if ($f.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }",
    "      $rel = if ($d) { $d + '/' + $f.Name } else { $f.Name }",
    "      if ($skip -notcontains $f.Name -and $skip -notcontains $rel -and $skipAtRoot -notcontains $rel) { $rel }",
    "    }",
    "  })",
    "  $level",
    "}",
  ].join("\n");
  return lines(await powershell(script, { cwd: root, timeout: 30000 }));
}

// Windows' own folders, skipped only at the top of the drive.
const SYSTEM = [
  "Windows",
  "Program Files",
  "Program Files (x86)",
  "ProgramData",
  "$Recycle.Bin",
  "System Volume Information",
  "Recovery",
  "Config.Msi",
  "PerfLogs",
];

// The folders offered by Startup Workspace: the whole C: drive, as full paths.
// Two levels deeper than asked, so home (C:/Users/<you>) is covered as far as before.
export const projectFolders = async ({ depth, skip }) =>
  (await listDirs("C:/", { depth: depth + 2, skip, skipAtRoot: SYSTEM })).map(
    (d) => `C:/${d}`,
  );

export async function dirSize(path) {
  const r = await powershell(
    "(Get-ChildItem -Recurse -Force -File -ErrorAction SilentlyContinue | " +
      "Where-Object { $_.FullName -notmatch '\\\\\\.git\\\\' } | Measure-Object Length -Sum).Sum",
    { cwd: path, timeout: 20000 },
  );
  if (!r) return null;
  let n = Number(r.stdout.trim()) || 0;
  const units = ["B", "K", "M", "G", "T"];
  let u = 0;
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024;
    u++;
  }
  return `${n < 10 && u ? n.toFixed(1) : Math.round(n)}${units[u]}`;
}

export async function resolveHost(host) {
  const r = await powershell(
    `[System.Net.Dns]::GetHostAddresses(${quote(host)})[0].IPAddressToString`,
    { timeout: 5000 },
  );
  return r?.stdout.trim() || null;
}

export const monospaceFonts = async () =>
  fonts().filter((n) =>
    /mono|code|consol|courier|iosevka|hack|terminal|fixed/i.test(n),
  );

// A tab running only `program`. A tab's argv goes through PowerShell, which stays open
// afterwards, so herdr-core starts the program itself and the app then gives it a tab.
export async function openProgramTab(program, { folder, cx }) {
  let address = null;
  try {
    const r = await hc([
      "run",
      "--json",
      "--bg",
      "--no-parent",
      "--rm",
      "--cwd",
      folder ?? home(),
      "--",
      program,
    ]);
    address = JSON.parse(r.stdout).address ?? null;
  } catch {}
  if (!address)
    return notify({ level: "error", title: `Could not start ${program}` });
  // A terminal started with --bg isn't known to the app for a moment.
  for (
    let i = 0;
    i < 25 && !terminals().some((t) => t.address === address);
    i++
  )
    await new Promise((done) => cx.timer.after(80, () => done()));
  run("terminal.keep", { terminal: address, place: "tab" });
}

// One long-lived PowerShell samples everything and writes it to a file, which is much
// cheaper than starting a new one every few seconds. It quits when the sidebar stops
// touching the "alive" file (window hidden, layout switched, app closed).
const token = `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
const aliveFile = () => `${appHome()}/.sidebar-alive`;
const statsFile = () => `${appHome()}/.sidebar-stats`;
const STALE = 20; // seconds without a heartbeat before the sampler quits
const sampler = () => `
$alive = ${quote(aliveFile())}
$out = ${quote(statsFile())}
$token = ${quote(token)}
$gpu = [bool](Get-Command nvidia-smi -ErrorAction SilentlyContinue)
$ssh = @()
for ($n = 0; ; $n++) {
  $file = Get-Item -LiteralPath $alive -ErrorAction SilentlyContinue
  if (-not $file -or ((Get-Date) - $file.LastWriteTime).TotalSeconds -gt ${STALE}) { break }
  $owner = Get-Content -LiteralPath $alive -Raw -ErrorAction SilentlyContinue
  if ($owner -and -not $owner.StartsWith($token)) { break }
  $c = (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime
  $o = Get-CimInstance Win32_OperatingSystem
  $g = if ($gpu) { @(& nvidia-smi --query-gpu=utilization.gpu --format=csv,noheader,nounits)[0] } else { '-' }
  if ($n % 3 -eq 0) {
    $ssh = @(Get-CimInstance Win32_Process -Filter "Name='ssh.exe'" | ForEach-Object { 'OUT ' + $_.CommandLine })
    $ssh += @(Get-NetTCPConnection -State Established -LocalPort 22 -ErrorAction SilentlyContinue | ForEach-Object { 'IN ' + $_.RemoteAddress + ':' + $_.RemotePort })
  }
  $text = @($token, "$c $($o.TotalVisibleMemorySize - $o.FreePhysicalMemory) $g") + $ssh
  Set-Content -LiteralPath "$out.tmp" -Value $text -Encoding UTF8
  Move-Item -LiteralPath "$out.tmp" -Destination $out -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 5
}`;

let running = false,
  started = 0;

async function heartbeat(now) {
  try {
    const old = await readTextFile(aliveFile());
    await writeTextFile(aliveFile(), `${token} ${now}`, old);
  } catch {} // the sampler was reading it: the next tick tries again
  if (running || now - started < 10000) return;
  running = true;
  started = now;
  // exec allows ten minutes at most; the next tick then starts a fresh one.
  powershell(sampler(), { timeout: 600000 }).finally(() => (running = false));
}

// This sampler's latest lines, or null.
async function sample() {
  try {
    const text = await readTextFile(statsFile());
    const all = text?.replace(/^\uFEFF/, "").split(/\r?\n/);
    return all?.[0] === token ? all.slice(1) : null;
  } catch {
    return null;
  }
}

// CPU, RAM and GPU for the sidebar. A null value means "no news".
export function createMeters() {
  return {
    async detect() {},
    async read(now) {
      await heartbeat(now);
      const [cpu, ramKb, gpu] = (await sample())?.[0]?.split(" ") ?? [];
      const num = (v) =>
        v === undefined || v === "" || v === "-" ? null : Math.round(+v);
      return { cpu: num(cpu), ramKb: num(ramKb), gpu: num(gpu) };
    },
  };
}

// "OUT ssh ..." and "IN ip:port" lines, as `ps` + `ss` give elsewhere.
export async function sshSessions() {
  const all = await sample();
  if (!all) throw new Error("no sample yet"); // keep what is shown
  // The program's path may be quoted and hold spaces: replace it with plain "ssh".
  return all
    .slice(1)
    .map((l) => l.replace(/^OUT ("[^"]*"|\S+)/, "OUT ssh"))
    .join("\n");
}

export const sshEvery = 5000; // only reads the sampler's file

export const isAbsolute = (p) => /^(~|\/|\\|[A-Za-z]:[\\/])/.test(p);
export const isInside = (path, parent) =>
  path.toLowerCase().startsWith(parent.toLowerCase() + "/");

// Other places to look for a floating terminal's folder.
export const extraDirs = (name) =>
  ({ obsidian: ["C:/GitHub/obsidian"] })[name] ?? [];

export const keyStyle = {
  labels: {
    control: "Ctrl",
    alt: "Alt",
    shift: "Shift",
    platform: "Super",
    function: "Fn",
  },
  secondary: "control", // what "secondary-x" means
  separator: "\u0001", // one key cap per key
};
export const hidesCommand = () => false;
