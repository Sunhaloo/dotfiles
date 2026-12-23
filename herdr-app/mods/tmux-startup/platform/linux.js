// Linux only.
import { exec, home, run, fonts, readTextFile } from "herdr";
import { attempt, firstOf, lines } from "./common.js";

export const findTool = async (name) =>
  Boolean(await attempt("sh", ["-c", 'command -v "$1"', "sh", name]));

export const isDir = async (path) =>
  Boolean(await attempt("test", ["-d", path]));

// fd, else find.
export async function listDirs(root, { depth, skip }) {
  const fd = [
    "--type",
    "d",
    "--hidden",
    "--max-depth",
    String(depth),
    ...skip.flatMap((s) => ["--exclude", s]),
    "--base-directory",
    root,
    ".",
  ];
  const pruned = skip
    .flatMap((s) =>
      s.includes("/") ? ["-o", "-path", `./${s}`] : ["-o", "-name", s],
    )
    .slice(1);
  const find = [
    ".",
    "-mindepth",
    "1",
    "-maxdepth",
    String(depth),
    ...(pruned.length ? ["(", ...pruned, ")", "-prune", "-o"] : []),
    "-type",
    "d",
    "-print",
  ];
  const r = await firstOf(
    [
      ["fd", fd],
      ["find", find],
    ],
    { cwd: root },
  );
  return lines(r);
}

// The folders offered by Startup Workspace: under home.
export const projectFolders = async (options) =>
  (await listDirs(home(), options)).map((d) => `~/${d}`);

export async function dirSize(path) {
  const r = await attempt("du", ["-shx", "--exclude=.git", "."], {
    cwd: path,
    timeout: 20000,
  });
  return r?.stdout.split(/\s+/)[0] || null;
}

// A tab running only `program`: `exec` replaces the shell, so quitting closes the tab.
export const openProgramTab = async (program, { folder }) =>
  run("tab.new", { name: program, argv: ["exec", program], folder });

export async function monospaceFonts() {
  const names = [];
  for (const filter of [":spacing=100", ":spacing=90"]) {
    const r = await attempt("fc-list", [filter, "family"]);
    if (r)
      names.push(...r.stdout.split("\n").map((l) => l.split(",")[0].trim()));
  }
  if (names.some(Boolean)) return names.filter(Boolean);
  return fonts().filter((n) =>
    /mono|code|consol|courier|iosevka|hack|terminal|fixed/i.test(n),
  );
}

export async function resolveHost(host) {
  const r = await attempt("getent", ["hosts", host], { timeout: 3000 });
  return /(\d+\.\d+\.\d+\.\d+)/.exec(r?.stdout ?? "")?.[1] ?? null;
}

async function nvidia() {
  const r = await exec(
    "nvidia-smi",
    ["--query-gpu=utilization.gpu", "--format=csv,noheader,nounits"],
    { timeout: 4000 },
  );
  return Math.round(+r.stdout.split("\n")[0]);
}

const GPU_DETECT = `
if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi -L >/dev/null 2>&1; then echo nvidia; exit; fi
for c in /sys/class/drm/card[0-9]*; do case "$c" in *-*) continue;; esac
  f="$c/device/gpu_busy_percent"; [ -r "$f" ] && { echo "amd $f"; exit; }
done
for c in /sys/class/drm/card[0-9]*; do case "$c" in *-*) continue;; esac
  for f in "$c/power/rc6_residency_ms" "$c/gt/gt0/rc6_residency_ms"; do [ -r "$f" ] && { echo "intel $f"; exit; }; done
done
echo none`;
// CPU, RAM and GPU for the sidebar. A null value means "no news".
export function createMeters() {
  let gpu = { kind: "none" },
    prevCpu = null,
    prevRc6 = null;
  return {
    hasGpu: () => gpu.kind !== "none",
    async detect() {
      const r = await attempt("sh", ["-c", GPU_DETECT], { timeout: 8000 });
      const [kind, path] = r?.stdout.trim().split(" ") ?? [];
      gpu = { kind: kind || "none", path };
    },
    async read(now) {
      const out = { cpu: null, ramKb: null, gpu: null };
      try {
        const stat = (await readTextFile("/proc/stat"))
          .split("\n")[0]
          .trim()
          .split(/\s+/)
          .slice(1)
          .map(Number);
        const idle = stat[3] + (stat[4] || 0),
          total = stat.slice(0, 8).reduce((a, b) => a + b, 0);
        if (prevCpu) {
          const dt = total - prevCpu.total,
            di = idle - prevCpu.idle;
          if (dt > 0) out.cpu = Math.round(100 * (1 - di / dt));
        }
        prevCpu = { total, idle };
      } catch {}
      try {
        const mem = await readTextFile("/proc/meminfo");
        const get = (k) =>
          +(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(mem)?.[1] ?? 0);
        out.ramKb = get("MemTotal") - get("MemAvailable");
      } catch {}
      try {
        if (gpu.kind === "amd")
          out.gpu = Math.round(+(await readTextFile(gpu.path)));
        else if (gpu.kind === "nvidia") out.gpu = await nvidia();
        else if (gpu.kind === "intel") {
          // No privileged counters needed: share of time the GPU was out of its RC6 sleep state.
          const rc6 = +(await readTextFile(gpu.path));
          if (prevRc6) {
            const wall = now - prevRc6.t,
              slept = rc6 - prevRc6.v;
            if (wall > 0)
              out.gpu = Math.max(
                0,
                Math.min(100, Math.round(100 - (100 * slept) / wall)),
              );
          }
          prevRc6 = { v: rc6, t: now };
        }
      } catch {}
      return out;
    },
  };
}

export const sshEvery = 5000;

export const isAbsolute = (p) => /^[~/]/.test(p);
export const isInside = (path, parent) => path.startsWith(parent + "/");

// Other places to look for a floating terminal's folder.
export const extraDirs = () => [];

const SSH_SCRIPT = `
ps -eo args= | grep -E '^ssh ' | grep -v grep | sed 's/^/OUT /'
ss -Htn state established '( sport = :22 )' 2>/dev/null | awk '{print "IN", $4}'`;

// "OUT ssh ..." and "IN ip:port" lines.
export const sshSessions = async () =>
  (await exec("sh", ["-c", SSH_SCRIPT], { timeout: 5000 })).stdout;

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
