import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  spaces,
  agents,
  panes,
  machines,
  exec,
  home,
  window,
  theme,
  run,
  setAgentOrder,
  watchFolder,
  checking,
} from "herdr";
import {
  slashes,
  attempt,
  dirSize,
  lineCount,
  resolveHost,
  createMeters,
  sshEvery,
  sshSessions,
  isInside,
} from "./platform.js";

const POLL = 2000,
  GIT_EVERY = 5000, // when the folder cannot be watched (remote, too big)
  GIT_WATCHED = 60000, // safety net when it can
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
    this.meters = createMeters();
    this.ipCache = {};
    this.last = { git: 0, ssh: 0, repo: 0 };
    this.watch = null; // the pending folder watch
    this.root = null; // the folder it watches
    this.unwatchable = new Set();
    this.dirty = false;
    if (checking()) return;
    cx.spawn(async (cx) => {
      await this.meters.detect();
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

  // One gentle timer: cheap reads every tick, slower jobs on their own clocks.
  tick(cx) {
    if (window()?.visible === false) return;
    const now = Date.now();
    cx.spawn(async (cx) => {
      const before = JSON.stringify(this.sys);
      await this.readSys(now);
      let changed = before !== JSON.stringify(this.sys);
      if (now - this.last.ssh >= sshEvery()) {
        this.last.ssh = now;
        changed = (await this.readSsh()) || changed;
      }
      const every = this.root ? GIT_WATCHED : GIT_EVERY;
      if (this.dirty || now - this.last.git >= every) {
        this.dirty = false;
        this.last.git = now;
        changed = (await this.readGit(cx)) || changed;
      }
      if (now - this.last.repo >= REPO_EVERY) {
        this.last.repo = now;
        changed = (await this.readRepo()) || changed;
      }
      if (changed) cx.notify();
    });
  }

  async readSys(now) {
    const s = await this.meters.read(now);
    if (s.cpu != null) this.sys.cpu = s.cpu;
    if (s.ramKb != null) this.sys.ram = gib(s.ramKb);
    if (s.gpu != null) this.sys.gpu = s.gpu;
  }

  // Watch the repository on screen; a change marks it for the next tick, which also
  // batches a burst of changes into one read.
  follow(root, cx) {
    if (root && this.unwatchable.has(root)) root = null;
    if (root === this.root) return;
    this.watch?.cancel();
    this.watch = null;
    this.root = root;
    if (!root) return;
    cx.spawn(async () => {
      try {
        while (this.root === root) {
          const watch = watchFolder(root);
          this.watch = watch;
          const paths = await watch;
          if (this.watch !== watch || !paths.length) return;
          this.dirty = true;
        }
      } catch {
        this.unwatchable.add(root);
        if (this.root === root) this.root = null;
      }
    });
  }

  async readGit(cx) {
    const t = this.target();
    if (!t?.dir) {
      this.follow(null, cx);
      const had = this.git !== null;
      this.git = null;
      return had;
    }
    const out = await this.gitOutput(t);
    // Only a local repository that keeps its .git inside, and never the whole home folder.
    const { root, gitDir } = out?.where ?? {};
    const watch =
      !t.machine && root && root !== slashes(home()) && isInside(gitDir, root);
    this.follow(watch ? root : null, cx);
    const next = out === null ? { repo: false } : this.parseGit(out.text);
    const changed = JSON.stringify(next) !== JSON.stringify(this.git);
    this.git = next;
    return changed;
  }

  // git is run directly (no shell), so this works on every system and on remote machines.
  async gitOutput({ dir, machine }) {
    // --no-optional-locks: status must not rewrite the index, or the watch would see it.
    const git = async (...args) =>
      (
        await attempt("git", ["--no-optional-locks", ...args], {
          cwd: dir,
          on: machine,
          timeout: 8000,
        })
      )?.stdout;
    const found = await git(
      "rev-parse",
      "--show-toplevel",
      "--absolute-git-dir",
    );
    if (found === undefined) return null;
    const [root, gitDir] = found.split("\n").map((l) => slashes(l.trim()));
    const [status, staged, unstaged, others] = await Promise.all([
      git("status", "--porcelain=v2", "--branch"),
      git("diff", "--numstat", "--cached"),
      git("diff", "--numstat"),
      git("ls-files", "--others", "--exclude-standard"),
    ]);
    const counts = await Promise.all(
      (others ?? "")
        .split("\n")
        .filter(Boolean)
        .slice(0, 30)
        .map(async (f) => {
          const n = await lineCount(`${dir}/${f}`, machine);
          return n === null ? "" : `${n} ${f}`;
        }),
    );
    const text = [
      status,
      "@@STAGED",
      staged,
      "@@UNSTAGED",
      unstaged,
      "@@UNTRACKED",
      ...counts,
    ].join("\n");
    return { text, where: { root, gitDir } };
  }

  parseGit(out) {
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
    const h = slashes(home());
    let next = null;
    if (t?.dir && !t.machine && isInside(slashes(t.dir), h)) {
      const top = await attempt("git", ["rev-parse", "--show-toplevel"], {
        cwd: t.dir,
      });
      const root = slashes(top?.stdout.trim() || t.dir);
      const size = isInside(root, h) ? await dirSize(root) : null;
      if (size) next = { name: root.split("/").pop(), size };
    }
    const changed = JSON.stringify(next) !== JSON.stringify(this.repo);
    this.repo = next;
    return changed;
  }

  async hostIp(host) {
    const c = this.ipCache[host];
    if (c && Date.now() - c.t < 300000) return c.ip;
    const ip = await resolveHost(host);
    this.ipCache[host] = { ip, t: Date.now() };
    return ip;
  }

  async readSsh() {
    const rows = [];
    try {
      const out = await sshSessions();
      const seen = new Set();
      for (const line of out.split("\n")) {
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
      .when(this.meters.hasGpu(), (el) =>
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
