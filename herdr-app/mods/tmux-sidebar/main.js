import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  spaces,
  agents,
  panes,
  machines,
  exec,
  home,
  readTextFile,
  window,
  theme,
  run,
  setAgentOrder,
  checking,
} from "herdr";

const POLL = 2000,
  GIT_EVERY = 5000,
  SSH_EVERY = 5000,
  REPO_EVERY = 60000;
const SSH_ARG_FLAGS = "bBcDEeFIiJLlmOopQRSWw";

// "ssh -p 22 user@host cmd" -> "host"
function sshHost(args) {
  const tok = args.trim().split(/\s+/);
  for (let i = 1; i < tok.length; i++) {
    const t = tok[i];
    if (t.startsWith("-")) {
      if (t.length === 2 && SSH_ARG_FLAGS.includes(t[1])) i++;
      continue;
    }
    return t.replace(/^.*@/, "");
  }
  return null;
}
const isTailscale = (ip) => {
  const m = /^100\.(\d+)\./.exec(ip ?? "");
  return !!m && +m[1] >= 64 && +m[1] <= 127;
};
const gib = (kb) => (kb / 1048576).toFixed(1) + "G";

const GIT_SCRIPT = `
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo '@@NOTREPO'; exit 0; }
git status --porcelain=v2 --branch
echo '@@STAGED'; git diff --numstat --cached
echo '@@UNSTAGED'; git diff --numstat
echo '@@UNTRACKED'; git ls-files --others --exclude-standard | head -30 | xargs -d '\\n' wc -l 2>/dev/null
`;
const GPU_DETECT = `
if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi -L >/dev/null 2>&1; then echo nvidia; exit; fi
for c in /sys/class/drm/card[0-9]*; do case "$c" in *-*) continue;; esac
  f="$c/device/gpu_busy_percent"; [ -r "$f" ] && { echo "amd $f"; exit; }
done
for c in /sys/class/drm/card[0-9]*; do case "$c" in *-*) continue;; esac
  for f in "$c/power/rc6_residency_ms" "$c/gt/gt0/rc6_residency_ms"; do [ -r "$f" ] && { echo "intel $f"; exit; }; done
done
echo none`;
const SSH_SCRIPT = `
ps -eo args= | grep -E '^ssh ' | grep -v grep | sed 's/^/OUT /'
ss -Htn state established '( sport = :22 )' 2>/dev/null | awk '{print "IN", $4}'`;

export default class TmuxSidebar extends View {
  init(_props, cx) {
    this.open = { staged: true, modified: true, untracked: true };
    try {
      Object.assign(
        this.open,
        JSON.parse(localStorage.getItem("open") ?? "{}"),
      );
    } catch {}
    this.git = null;
    this.gitKey = null;
    this.repo = null;
    this.ssh = null;
    this.sys = { cpu: null, ram: null, gpu: null };
    this.gpu = { kind: "none" };
    this.prevCpu = null;
    this.prevRc6 = null;
    this.ipCache = {};
    this.last = { git: 0, ssh: 0, repo: 0 };
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", GPU_DETECT], { timeout: 8000 });
        const [kind, path] = r.stdout.trim().split(" ");
        this.gpu = { kind: kind || "none", path };
      } catch {}
      this.tick(cx);
    });
    cx.timer.every(POLL, (cx) => this.tick(cx));
  }

  save() {
    try {
      localStorage.setItem("open", JSON.stringify(this.open));
    } catch {}
  }

  target() {
    const space = spaces().find((x) => x.active);
    if (!space) return null;
    const tab = space.tabs?.find((x) => x.active);
    const inTab = panes().filter((p) => p.tab === tab?.id && p.cwd);
    const pane = inTab.find((p) => p.focused) ?? inTab[0];
    return { dir: pane?.cwd ?? space.folder ?? null, machine: space.machine };
  }

  // One gentle timer: cheap /proc reads every tick, slower jobs on their own clocks.
  tick(cx) {
    if (window()?.visible === false) return;
    const now = Date.now();
    cx.spawn(async (cx) => {
      const before = JSON.stringify(this.sys);
      await this.readSys(now);
      let changed = before !== JSON.stringify(this.sys);
      if (now - this.last.ssh >= SSH_EVERY) {
        this.last.ssh = now;
        changed = (await this.readSsh()) || changed;
      }
      if (now - this.last.git >= GIT_EVERY) {
        this.last.git = now;
        changed = (await this.readGit()) || changed;
      }
      if (now - this.last.repo >= REPO_EVERY) {
        this.last.repo = now;
        changed = (await this.readRepo()) || changed;
      }
      if (changed) cx.notify();
    });
  }

  async readSys(now) {
    try {
      const stat = (await readTextFile("/proc/stat"))
        .split("\n")[0]
        .trim()
        .split(/\s+/)
        .slice(1)
        .map(Number);
      const idle = stat[3] + (stat[4] || 0),
        total = stat.slice(0, 8).reduce((a, b) => a + b, 0);
      if (this.prevCpu) {
        const dt = total - this.prevCpu.total,
          di = idle - this.prevCpu.idle;
        if (dt > 0) this.sys.cpu = Math.round(100 * (1 - di / dt));
      }
      this.prevCpu = { total, idle };
    } catch {}
    try {
      const mem = await readTextFile("/proc/meminfo");
      const get = (k) =>
        +(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(mem)?.[1] ?? 0);
      this.sys.ram = gib(get("MemTotal") - get("MemAvailable"));
    } catch {}
    try {
      const g = this.gpu;
      if (g.kind === "amd")
        this.sys.gpu = Math.round(+(await readTextFile(g.path)));
      else if (g.kind === "nvidia") {
        const r = await exec(
          "nvidia-smi",
          ["--query-gpu=utilization.gpu", "--format=csv,noheader,nounits"],
          { timeout: 4000 },
        );
        this.sys.gpu = Math.round(+r.stdout.split("\n")[0]);
      } else if (g.kind === "intel") {
        // No privileged counters needed: share of time the GPU was out of its RC6 sleep state.
        const rc6 = +(await readTextFile(g.path));
        if (this.prevRc6) {
          const wall = now - this.prevRc6.t,
            slept = rc6 - this.prevRc6.v;
          if (wall > 0)
            this.sys.gpu = Math.max(
              0,
              Math.min(100, Math.round(100 - (100 * slept) / wall)),
            );
        }
        this.prevRc6 = { v: rc6, t: now };
      }
    } catch {}
  }

  async readGit() {
    const t = this.target();
    if (!t?.dir) {
      const had = this.git !== null;
      this.git = null;
      return had;
    }
    let next;
    try {
      const r = await exec("sh", ["-c", GIT_SCRIPT], {
        cwd: t.dir,
        on: t.machine,
        timeout: 8000,
      });
      next = this.parseGit(r.stdout);
    } catch {
      next = { repo: false };
    }
    const changed = JSON.stringify(next) !== JSON.stringify(this.git);
    this.git = next;
    return changed;
  }

  parseGit(out) {
    if (out.startsWith("@@NOTREPO")) return { repo: false };
    const sec = {};
    let cur = "status";
    sec.status = [];
    for (const line of out.split("\n")) {
      const m = /^@@(\w+)/.exec(line);
      if (m) {
        cur = m[1];
        sec[cur] = [];
      } else if (line) sec[cur].push(line);
    }
    let branch = "",
      ahead = 0,
      behind = 0;
    const staged = [],
      modified = [],
      untracked = [];
    const num = (lines) => {
      const o = {};
      for (const l of lines) {
        const [a, d, ...p] = l.split("\t");
        if (p.length)
          o[p.join("\t")] = {
            add: a === "-" ? null : +a,
            del: d === "-" ? null : +d,
          };
      }
      return o;
    };
    const ns = num(sec.STAGED ?? []),
      nu = num(sec.UNSTAGED ?? []);
    const wc = {};
    for (const l of sec.UNTRACKED ?? []) {
      const m = /^\s*(\d+)\s+(.+)$/.exec(l);
      if (m && m[2] !== "total") wc[m[2]] = +m[1];
    }
    for (const line of sec.status) {
      if (line.startsWith("# branch.head ")) branch = line.slice(14);
      else if (line.startsWith("# branch.ab ")) {
        const m = /\+(\d+) -(\d+)/.exec(line);
        if (m) {
          ahead = +m[1];
          behind = +m[2];
        }
      } else if (/^[12u] /.test(line)) {
        const f = line.split(" "),
          xy = f[1];
        const path =
          line[0] === "1"
            ? f.slice(8).join(" ")
            : line[0] === "2"
              ? f.slice(9).join(" ").split("\t")[0]
              : f.slice(10).join(" ");
        if (xy[0] !== "." && xy[0] !== "?")
          staged.push({ path, ...(ns[path] ?? {}) });
        if (xy[1] !== ".") modified.push({ path, ...(nu[path] ?? {}) });
      } else if (line.startsWith("? ")) {
        const path = line.slice(2);
        untracked.push({ path, add: wc[path] ?? null });
      }
    }
    return { repo: true, branch, ahead, behind, staged, modified, untracked };
  }

  // Size of the repo, or else the folder, you are in: only for places inside ~ (never ~ itself, never / or /usr).
  async readRepo() {
    const t = this.target();
    const h = home();
    let next = null;
    if (t?.dir && !t.machine && t.dir.startsWith(h + "/")) {
      try {
        const script =
          'root=$(git rev-parse --show-toplevel 2>/dev/null) || root=$PWD; case "$root" in "$HOME"/*) du -shx --exclude=.git "$root";; esac';
        const r = await exec("sh", ["-c", script], {
          cwd: t.dir,
          timeout: 20000,
        });
        const [size, root] = r.stdout.trim().split("\t");
        if (root) next = { name: root.split("/").pop(), size };
      } catch {}
    }
    const changed = JSON.stringify(next) !== JSON.stringify(this.repo);
    this.repo = next;
    return changed;
  }

  async hostIp(host) {
    const c = this.ipCache[host];
    if (c && Date.now() - c.t < 300000) return c.ip;
    let ip = null;
    try {
      ip =
        (await exec("getent", ["hosts", host], { timeout: 3000 })).stdout
          .trim()
          .split(/\s+/)[0] || null;
    } catch {}
    this.ipCache[host] = { ip, t: Date.now() };
    return ip;
  }

  async readSsh() {
    const rows = [];
    try {
      const r = await exec("sh", ["-c", SSH_SCRIPT], { timeout: 5000 });
      const seen = new Set();
      for (const line of r.stdout.split("\n")) {
        if (line.startsWith("OUT ")) {
          const host = sshHost(line.slice(4));
          if (host && !seen.has(host)) {
            seen.add(host);
            rows.push({
              dir: "out",
              name: host,
              how: isTailscale(await this.hostIp(host)) ? "tailscale" : "ssh",
            });
          }
        } else if (line.startsWith("IN ")) {
          const ip = line
            .slice(3)
            .replace(/:\d+$/, "")
            .replace(/^\[|\]$/g, "")
            .replace(/^::ffff:/, "");
          if (ip && !seen.has("in:" + ip)) {
            seen.add("in:" + ip);
            rows.push({
              dir: "in",
              name: ip,
              how: isTailscale(ip) ? "tailscale" : "ssh",
            });
          }
        }
      }
    } catch {}
    const changed = JSON.stringify(rows) !== JSON.stringify(this.ssh);
    this.ssh = rows;
    return changed;
  }

  render(cx) {
    const t = theme();
    // Refresh at once when the shown folder changes.
    const tg = this.target();
    const key = `${tg?.machine}:${tg?.dir}`;
    if (key !== this.gitKey) {
      this.gitKey = key;
      this.last.git = 0;
      this.last.repo = 0;
    }

    const card = (title, right, ...kids) =>
      v_flex()
        .flex_none()
        .rounded(10)
        .border(1)
        .border_color(t.border)
        .p(10)
        .gap(6)
        .child(
          h_flex()
            .items_center()
            .justify_between()
            .pb(6)
            .border_b(1)
            .border_color(t.border)
            .text_size(11.5)
            .child(div().text_color(t.muted).child(title))
            .child(right ?? div()),
        )
        .children(kids);
    const row = (id, selected, onClick, ...kids) =>
      h_flex()
        .id(id)
        .h(22)
        .px(8)
        .gap(8)
        .rounded(5)
        .items_center()
        .justify_between()
        .text_size(12)
        .when(selected, (el) => el.bg(t.raised))
        .text_color(selected ? t.foreground : t.muted)
        .when(Boolean(onClick), (el) =>
          el.hover((x) => x.bg(t.hover)).on_click(onClick),
        )
        .children(kids);
    const statusColor = {
      working: t.working,
      blocked: t.blocked,
      done: t.done,
    };

    // Spaces
    const spaceList = spaces();
    const spacesCard = card(
      "Spaces",
      null,
      ...spaceList.map((s) =>
        row(
          `sp-${s.id}`,
          s.active,
          () => run("space.select", { id: s.id }),
          div().flex_1().min_w(0).truncate().child(s.name),
          div()
            .text_color(t.dim)
            .child(String(s.tabs?.length ?? 0)),
        ),
      ),
    );

    // Agents (blocked first)
    const list = [...agents()].sort(
      (a, b) => (b.status === "blocked") - (a.status === "blocked"),
    );
    setAgentOrder(list.map((a) => a.address));
    const agentsCard = card(
      "Agents",
      null,
      ...(list.length
        ? list.map((a) =>
            row(
              `ag-${a.address}`,
              a.focused,
              () => run("agent.focus", { terminal: a.address }),
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .child((a.program?.name ?? a.app ?? "agent").toLowerCase()),
              div()
                .flex_none()
                .w(8)
                .h(8)
                .rounded(4)
                // working: amber, blocked: red, done: green, idle: grey
                .bg(
                  { working: t.working, blocked: t.blocked, done: t.ansi2 }[
                    a.status
                  ] ?? t.dim,
                ),
            ),
          )
        : [div().text_size(12).text_color(t.dim).px(8).child("none")]),
    );

    // Git
    const g = this.git;
    const fileRows = (items, withAdd) =>
      items.slice(0, 15).map((f) =>
        h_flex()
          .h(20)
          .pl(18)
          .pr(8)
          .gap(8)
          .items_center()
          .justify_between()
          .text_size(11)
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_color(t.muted)
              .child(f.path.split("/").pop()),
          )
          .child(
            h_flex()
              .gap(6)
              .when(f.add != null, (el) =>
                el.child(div().text_color(t.ansi2).child(`+${f.add}`)),
              )
              .when(f.del != null && f.del > 0, (el) =>
                el.child(div().text_color(t.ansi1).child(`−${f.del}`)),
              ),
          ),
      );
    const group = (id, label, items, color) =>
      items.length === 0
        ? []
        : [
            row(
              `gg-${id}`,
              false,
              (_e, cx) => {
                this.open[id] = !this.open[id];
                this.save();
                cx.notify();
              },
              div()
                .text_color(t.muted)
                .child(`${this.open[id] ? "–" : "+"} ${label}`),
              div().text_color(color).child(String(items.length)),
            ),
            ...(this.open[id] ? fileRows(items) : []),
            ...(this.open[id] && items.length > 15
              ? [
                  div()
                    .pl(18)
                    .text_size(11)
                    .text_color(t.dim)
                    .child(`+${items.length - 15} more`),
                ]
              : []),
          ];
    const gitBody = !g
      ? [div().px(8).text_size(12).text_color(t.dim).child("…")]
      : !g.repo
        ? [div().px(8).text_size(12).text_color(t.dim).child("not a repo")]
        : [
            h_flex()
              .h(22)
              .px(8)
              .items_center()
              .justify_between()
              .text_size(12)
              .child(
                h_flex()
                  .gap(6)
                  .child(div().text_color(t.ansi2).child("⎇"))
                  .child(
                    div()
                      .text_color(t.foreground)
                      .child(g.branch || "detached"),
                  ),
              )
              .child(
                h_flex()
                  .gap(8)
                  .text_color(t.muted)
                  .child(div().child(`↑${g.ahead}`))
                  .child(div().child(`↓${g.behind}`)),
              ),
            ...group("staged", "staged", g.staged, t.ansi2),
            ...group("modified", "modified", g.modified, t.working),
            ...group("untracked", "untracked", g.untracked, t.muted),
            ...(g.staged.length + g.modified.length + g.untracked.length === 0
              ? [div().px(8).text_size(12).text_color(t.dim).child("clean")]
              : []),
          ];
    const gitCard = card("Git", null, ...gitBody);

    // SSH: live ssh sessions plus Herdr's own machines, "(herdr)" on the latter
    const herdrNames = machines()
      .filter((m) => m.name)
      .map((m) => m.name);
    const rows = [...(this.ssh ?? [])].map((r) => ({
      ...r,
      herdr: r.dir === "out" && herdrNames.includes(r.name),
    }));
    for (const m of machines())
      if (
        m.name &&
        !rows.some((r) => r.dir === "out" && r.name === m.name) &&
        m.layout !== "unavailable"
      )
        rows.push({ dir: "out", name: m.name, how: "ssh", herdr: true });
    const sshRight = h_flex()
      .gap(6)
      .items_center()
      .text_size(11)
      .child(
        div()
          .size(6)
          .rounded(3)
          .bg(rows.length ? t.ansi2 : t.dim),
      )
      .child(
        div()
          .text_color(t.dim)
          .child(rows.length ? `${rows.length} active` : "none"),
      );
    const sshCard = card(
      "SSH",
      sshRight,
      ...rows.map((r, i) =>
        h_flex()
          .id(`ssh-${i}`)
          .h(22)
          .px(8)
          .gap(8)
          .items_center()
          .justify_between()
          .text_size(12)
          .child(
            h_flex()
              .gap(8)
              .min_w(0)
              .child(
                div()
                  .text_color(r.dir === "out" ? t.ansi2 : t.working)
                  .child(r.dir === "out" ? "→" : "←"),
              )
              .child(
                div()
                  .truncate()
                  .text_color(t.foreground)
                  .child(r.herdr ? `${r.name} (herdr)` : r.name),
              ),
          )
          .child(div().text_color(t.dim).child(r.how)),
      ),
    );

    const repoCard =
      this.repo &&
      h_flex()
        .flex_none()
        .h(30)
        .px(10)
        .items_center()
        .justify_between()
        .rounded(8)
        .border(1)
        .border_color(t.border)
        .text_size(11.5)
        .child(div().text_color(t.muted).child(this.repo.name))
        .child(div().text_color(t.foreground).child(this.repo.size));
    const stat = (label, v) =>
      h_flex()
        .gap(5)
        .child(div().text_color(t.dim).child(label))
        .child(div().text_color(t.foreground).child(v));
    const s = this.sys;
    const statsCard = h_flex()
      .flex_none()
      .h(30)
      .px(10)
      .items_center()
      .justify_between()
      .rounded(8)
      .border(1)
      .border_color(t.border)
      .text_size(11)
      .child(stat("CPU", s.cpu == null ? "–" : `${s.cpu}%`))
      .when(this.gpu.kind !== "none", (el) =>
        el.child(stat("GPU", s.gpu == null ? "–" : `${s.gpu}%`)),
      )
      .child(stat("RAM", s.ram ?? "–"));

    // One frame around the whole sidebar; the cards scroll inside it.
    return (
      v_flex()
        .size_full()
        .rounded(12)
        .bg(t.surface)
        .border(1)
        .border_color(t.border)
        .p(8)
        .gap(8)
        // Spaces, agents and git scroll; SSH, size and hardware stay pinned at the bottom.
        .child(
          v_flex()
            .id("tmux-sidebar")
            .flex_1()
            .min_h(0)
            .gap(8)
            .overflow_y_scrollbar()
            .child(spacesCard)
            .child(agentsCard)
            .child(gitCard),
        )
        .child(
          v_flex()
            .flex_none()
            .gap(8)
            .child(sshCard)
            .when(Boolean(repoCard), (el) => el.child(repoCard))
            .child(statsCard),
        )
    );
  }
}
