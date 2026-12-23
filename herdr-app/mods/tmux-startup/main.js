// tmux_startup.sh for Herdr: name + directory, optionally start apps, then a space with 5 tabs,
// tab 5 split (left full height, right top/bottom), sidebar hidden. Opened from the command palette.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import {
  exec,
  home,
  spaces,
  knownAgents,
  notify,
  closeOverlay,
  props,
  theme,
  nextCommand,
  checking,
} from "herdr";

const DEFAULT_NAME = "herdr";
const AGENTS = ["opencode", "claude", "pi"]; // offered for tab 4, when installed
const DEPTH = "4"; // how deep under ~ the folder finder looks
const SKIP = [
  ".git",
  "node_modules",
  ".cache",
  ".cargo",
  ".rustup",
  ".npm",
  ".local/share",
  ".local/state",
];
const SHOWN = 9;

// Fuzzy score of `q` in `text`; null: no match.
function fuzzy(q, text) {
  const t = text.toLowerCase();
  let score = 0,
    at = 0,
    run = 0,
    found = 0;
  for (const ch of q) {
    const i = t.indexOf(ch, at);
    if (i < 0) return null;
    const start = i === 0 || /[\s.\-_/]/.test(t[i - 1]);
    run = i === at && found ? run + 1 : 0;
    score += 1 + (start ? 6 : 0) + run * 3 - Math.min(i - at, 6) * 0.3;
    found++;
    at = i + 1;
  }
  return score - text.length * 0.05;
}

export default class Startup extends View {
  init(_props, cx) {
    this.step = "form"; // form -> ask -> agent -> creating
    this.field = "name";
    this.at = 0;
    this.pick = 0;
    this.query = "";
    this.dirs = ["~"];
    this.matches = this.dirs;
    this.agents = [];
    this.handle = cx.focus_handle();
    this.name = InputState.new({ value: DEFAULT_NAME });
    this.dir = InputState.new({
      placeholder: "Type to find a folder, or a full path",
    });
    for (const [field, input] of [
      ["name", this.name],
      ["dir", this.dir],
    ]) {
      input.on("focus", (_e, cx) => {
        this.field = field;
        cx.notify();
      });
      input.on("submit", (_e, cx) => this.submit(cx));
    }
    this.dir.on("change", (_e, cx) => {
      this.query = this.dir.value();
      this.filter();
      cx.notify();
    });
    this.name.focus();
    if (checking()) return;
    cx.spawn(async (cx) => {
      const r = await exec("fd", [
        "--type",
        "d",
        "--hidden",
        "--max-depth",
        DEPTH,
        ...SKIP.flatMap((s) => ["--exclude", s]),
        "--base-directory",
        home(),
        ".",
      ]);
      const found = r.stdout
        .split("\n")
        .filter(Boolean)
        .map((d) => `~/${d.replace(/^\.\//, "").replace(/\/$/, "")}`);
      const depth = (d) => d.split("/").length;
      this.dirs = [
        "~",
        ...found.sort(
          (a, b) =>
            a.includes("/.") - b.includes("/.") ||
            depth(a) - depth(b) ||
            a.localeCompare(b),
        ),
      ];
      this.filter();
      cx.notify();
    });
    this.agentsFound = knownAgents().then(
      (all) =>
        AGENTS.map((k) => all.find((a) => a.key === k && a.installed)).filter(
          Boolean,
        ),
      (e) => {
        console.log(`tmux-startup: ${e}`);
        return [];
      },
    );
    // `herdr-app do tmux-startup.<cmd>` drives the dialog without a keyboard: name-x, dir-x, key-enter.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand()).replace(/^tmux-startup\./, "");
        if (c.startsWith("name-")) this.name.set_value(c.slice(5));
        else if (c.startsWith("dir-")) {
          this.dir.set_value(c.slice(4));
          this.query = c.slice(4);
          this.filter();
        } else if (c.startsWith("key-")) {
          const k = c.slice(4);
          if (k === "enter" && this.step === "form") this.submit(cx);
          else this.key(k, {}, cx);
        }
        cx.notify();
      }
    });
  }

  filter() {
    const q = this.query.trim().toLowerCase().replace(/\s+/g, "");
    this.at = 0;
    this.matches = !q
      ? this.dirs
      : this.dirs
          .map((d) => [fuzzy(q, d), d])
          .filter(([s]) => s !== null)
          .sort((a, b) => b[0] - a[0])
          .map(([, d]) => d);
  }

  close() {
    closeOverlay(props().overlay);
  }

  fail(title, body) {
    notify({ level: "error", title, body });
  }

  // Enter on the form: check the name and folder, then ask about applications.
  submit(cx) {
    if (this.step !== "form") return;
    const name = this.name.value().trim() || DEFAULT_NAME;
    const typed = this.dir.value().trim();
    // A full path is taken as written; anything else means the highlighted match.
    const shown = /^[~/]/.test(typed)
      ? typed
      : (this.matches[this.at] ?? `~/${typed}`);
    const folder = shown.replace(/^~(?=\/|$)/, home()).replace(/(.)\/+$/, "$1");
    if (spaces().some((s) => s.name === name))
      return this.fail(
        "Name already taken",
        `A space called "${name}" exists.`,
      );
    cx.spawn(async (cx) => {
      const r = await exec("test", ["-d", folder]);
      if (r.code !== 0) return this.fail("Directory does not exist", shown);
      this.chosen = { name, folder, shown };
      this.step = "ask";
      this.pick = 0;
      this.handle.focus();
      cx.notify();
    });
  }

  options() {
    if (this.step === "ask") return ["No", "Yes"];
    if (this.step === "agent")
      return [...this.agents.map((a) => a.name), "None"];
    return [];
  }

  key(k, m, cx) {
    if (k === "escape")
      return this.step === "creating" ? undefined : this.close();
    const down = k === "down" || (m.control && k === "n");
    const up = k === "up" || (m.control && k === "p");
    if (this.step === "form") {
      if (k === "tab") (this.field === "name" ? this.dir : this.name).focus();
      else if (down) this.at = Math.min(this.at + 1, this.matches.length - 1);
      else if (up) this.at = Math.max(this.at - 1, 0);
    } else if (this.step === "ask" || this.step === "agent") {
      const n = this.options().length;
      if (down || k === "right" || k === "tab" || k === "j")
        this.pick = (this.pick + 1) % n;
      else if (up || k === "left" || k === "k")
        this.pick = (this.pick + n - 1) % n;
      else if (this.step === "ask" && k === "y") this.answer(1, cx);
      else if (this.step === "ask" && k === "n") this.answer(0, cx);
      else if (k === "enter") this.answer(this.pick, cx);
    }
    cx.notify();
  }

  answer(i, cx) {
    if (this.step === "agent")
      return this.create(true, this.agents[i] ?? null, cx);
    if (i === 0) return this.create(false, null, cx);
    this.step = "loading";
    cx.spawn(async (cx) => {
      this.agents = await this.agentsFound;
      if (!this.agents.length) return this.create(true, null, cx);
      this.step = "agent";
      this.pick = 0;
      cx.notify();
    });
  }

  // Runs an app command and returns what it made.
  async app(...args) {
    const r = await exec("herdr-app", ["do", ...args]);
    let out = {};
    try {
      out = JSON.parse(r.stdout);
    } catch {}
    if (r.code !== 0 || out.error)
      throw new Error(
        `${args[0]}: ${out.error ?? (r.stderr.trim() || "failed")}`,
      );
    return out;
  }

  async paneOf(terminal) {
    const model = JSON.parse((await exec("herdr-app", ["ls"])).stdout);
    for (const s of model.spaces)
      for (const t of s.tabs)
        for (const x of t.terminals) if (x.terminal === terminal) return x.pane;
    throw new Error("tab 5 has no pane");
  }

  create(start, agent, cx) {
    if (this.step === "creating") return;
    this.step = "creating";
    const { name, folder } = this.chosen;
    const argv = (run) => (run ? ["--argv", JSON.stringify(run)] : []);
    cx.spawn(async (cx) => {
      try {
        const first = await this.app(
          "space.new",
          "--name",
          name,
          "--folder",
          folder,
          ...argv(start && ["nvim"]),
        );
        const tabs = [];
        for (let i = 2; i <= 5; i++) {
          tabs.push(
            await this.app(
              "tab.new",
              "--space",
              first.space,
              "--folder",
              folder,
              "--focus",
              "false",
              ...argv(i === 4 && agent?.run),
            ),
          );
        }
        const left = await this.paneOf(tabs[3].terminal);
        const right = await this.app(
          "pane.split",
          "--direction",
          "right",
          "--pane",
          left,
        );
        await this.app(
          "pane.split",
          "--direction",
          "down",
          "--pane",
          right.pane,
        );
        await this.app("layout.hide", "--id", "sidebar");
        await this.app("tab.select", "--id", first.tab);
      } catch (e) {
        this.fail("Startup Workspace failed", String(e.message ?? e));
      }
      this.close();
    });
    cx.notify();
  }

  render() {
    const t = theme();
    const cap = (k) =>
      h_flex()
        .flex_none()
        .items_center()
        .px(7)
        .h(20)
        .rounded(5)
        .bg(t.raised)
        .child(div().text_size(10.5).text_color(t.muted).child(k));
    const hint = (k, about) =>
      h_flex()
        .gap(6)
        .items_center()
        .child(cap(k))
        .child(div().text_color(t.muted).child(about));
    const card = () =>
      v_flex().flex_none().border(1).border_color(t.border).rounded(8);
    const field = (label, id, input) =>
      h_flex()
        .h(38)
        .flex_none()
        .px(10)
        .gap(10)
        .items_center()
        .rounded(8)
        .border(1)
        .border_color(this.field === id ? t.accent : t.border)
        .child(div().w(70).flex_none().text_color(t.dim).child(label))
        .child(
          Input.new(input)
            .flex_1()
            .h_full()
            .text_size(12.8)
            .text_color(t.foreground),
        );
    const row = (id, text, on, click) =>
      h_flex()
        .id(id)
        .h(26)
        .flex_none()
        .px(10)
        .items_center()
        .rounded(6)
        .when(on, (el) => el.bg(t.raised))
        .text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover))
        .on_click(click)
        .child(div().truncate().child(text));

    const body = v_flex().flex_1().min_h(0).gap(8);
    let hints = [hint("Enter", "select"), hint("Esc", "cancel")];
    if (this.step === "form") {
      const from = Math.max(
        0,
        Math.min(this.at - SHOWN + 1, this.matches.length - SHOWN),
      );
      body
        .child(field("Name", "name", this.name))
        .child(field("Directory", "dir", this.dir))
        .child(
          card()
            .flex_1()
            .p(5)
            .overflow_hidden()
            .children(
              this.matches.length
                ? this.matches.slice(from, from + SHOWN).map((d, i) =>
                    row(`d-${from + i}`, d, from + i === this.at, (_e, cx) => {
                      this.at = from + i;
                      this.dir.set_value("");
                      this.query = "";
                      this.matches = [d];
                      this.at = 0;
                      this.submit(cx);
                    }),
                  )
                : [
                    div()
                      .px(10)
                      .py(6)
                      .text_color(t.dim)
                      .child("No folder matches"),
                  ],
            ),
        );
      hints = [
        hint("Tab", "next field"),
        hint("↑ ↓", "folder"),
        hint("Enter", "continue"),
        hint("Esc", "cancel"),
      ];
    } else if (this.step === "ask" || this.step === "agent") {
      body.child(
        card()
          .p(8)
          .gap(2)
          .child(
            div()
              .px(4)
              .pb(4)
              .font_semibold()
              .text_color(t.muted)
              .child(
                this.step === "ask" ? "Start applications?" : "Agent for tab 4",
              ),
          )
          .child(
            div()
              .px(4)
              .pb(6)
              .text_color(t.dim)
              .child(
                this.step === "ask"
                  ? `${this.chosen.name} · ${this.chosen.shown} · Yes opens nvim in tab 1`
                  : "nvim opens in tab 1",
              ),
          )
          .children(
            this.options().map((o, i) =>
              row(`o-${i}`, o, i === this.pick, (_e, cx) => this.answer(i, cx)),
            ),
          ),
      );
      if (this.step === "ask")
        hints = [hint("Y", "yes"), hint("N", "no"), ...hints];
    } else {
      body.child(div().p(10).text_color(t.muted).child("Creating…"));
      hints = [];
    }
    return v_flex()
      .id("tmux-startup")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const m = e.modifiers ?? {};
        // Enter on the form arrives as the input's "submit".
        if (e.key === "enter" && this.step === "form") return;
        if (
          ["escape", "tab", "up", "down"].includes(e.key) ||
          this.step !== "form" ||
          (m.control && (e.key === "n" || e.key === "p"))
        ) {
          cx.stop_propagation();
          this.key(e.key, m, cx);
        }
      })
      .size_full()
      .p(8)
      .gap(8)
      .rounded(12)
      .border(1)
      .border_color(t.accent)
      .bg(t.surface.length > 7 ? t.popover : t.surface) // glass: as opaque as Settings

      .text_size(12.8)
      .text_color(t.foreground)
      .child(div().px(4).font_semibold().child("Startup Workspace"))
      .child(body)
      .child(
        h_flex()
          .flex_none()
          .gap(18)
          .justify_center()
          .text_size(12)
          .children(hints),
      );
  }
}
