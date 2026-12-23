// macOS only.
import { exec, home, run, fonts } from "herdr";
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

async function systemStats() {
  const r = await attempt(
    "sh",
    [
      "-c",
      "ps -A -o %cpu= | awk -v n=$(sysctl -n hw.ncpu) '{s+=$1} END {printf \"%d \", s/n}'; " +
        "vm_stat | awk -v p=$(sysctl -n hw.pagesize) -F: '/Pages (active|wired down|occupied by compressor)/ {s+=$2} END {printf \"%d\", s*p/1024}'",
    ],
    { timeout: 5000 },
  );
  const [cpu, ramKb] = r?.stdout.trim().split(/\s+/).map(Number) ?? [];
  return { cpu: cpu ?? null, ramKb: ramKb || null };
}

export async function resolveHost(host) {
  const r = await attempt("dscacheutil", ["-q", "host", "-a", "name", host], {
    timeout: 3000,
  });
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

const STATS_EVERY = 6000; // starts a program, so not on every tick

// CPU, RAM and GPU for the sidebar. A null value means "no news".
export function createMeters() {
  let gpu = false,
    last = 0;
  return {
    hasGpu: () => gpu,
    async detect() {
      gpu = Boolean(await attempt("nvidia-smi", ["-L"], { timeout: 8000 }));
    },
    async read(now) {
      const out = { cpu: null, ramKb: null, gpu: null };
      if (now - last >= STATS_EVERY) {
        last = now;
        Object.assign(out, await systemStats());
      }
      try {
        if (gpu) out.gpu = await nvidia();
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
  labels: { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" },
  secondary: "platform", // what "secondary-x" means
  separator: "", // one cap for the whole shortcut
};
// The system draws the window buttons here.
export const hidesCommand = (name) => name.startsWith("window.");
