import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, settings, readTextFile, writeTextFile, appHome } from "herdr";
import { GLASS } from "./glass.js";
import { extraDirs, firstDir, openProgramTab } from "./platform.js";
import {
  spaces,
  panes,
  terminals,
  focused,
  hc,
  home,
  run,
  openOverlay,
  closeOverlay,
  nextCommand,
  shared,
  setShared,
  theme,
  checking,
} from "herdr";

// The floating terminals: name -> how to start it. They stay alive while hidden.
const FLOATS = [
  { name: "term", label: "term", dir: "" }, // "": the home folder
  { name: "obsidian", label: "obsidian", dir: "GitHub/obsidian" },
];

// Programs that get ctrl-h/j/k/l themselves (vim-tmux-navigator's pattern).
const PASS = /^(neovim|fzf|g?(view|l?n?vim?x?)(diff)?)$/i;
const NAV = {
  left: "ctrl-h",
  down: "ctrl-j",
  up: "ctrl-k",
  right: "ctrl-l",
  last: "ctrl-\\",
};

export default class TmuxBar extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.timer.every(700, (cx) => this.glass(cx));
    this.glass(cx);
    setShared("tmux-prefix.active", null); // nothing is waiting after a restart
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "palette") {
          this.palette = openOverlay({
            mod: "tmux-palette",
            kind: "dialog",
            frame: "none",
            width: 620,
            height: 470,
          });
          continue;
        }
        if (typeof c === "string" && c.startsWith("nav-")) {
          this.navigate(c.slice(4));
          continue;
        }
        if (c === "last-pane") {
          const at = focused();
          if (
            panes().some((p) => p.pane === this.lastPane && p.tab === at?.tab)
          )
            run("pane.focus", { pane: this.lastPane });
          continue;
        }
        if (c === "last-tab") {
          if (this.lastTab) run("tab.select", { id: this.lastTab });
          continue;
        }
        if (typeof c === "string" && c.startsWith("ask-")) {
          this.ask(c.slice(4));
          continue;
        }
        if (c === "switch-font") {
          openOverlay({
            mod: "tmux-look",
            kind: "dialog",
            frame: "none",
            width: 620,
            height: 470,
          });
          continue;
        }
        if (c === "lazygit") {
          // Like tmux's `prefix g`: its own tab, in the folder you are in.
          const before =
            spaces()
              .find((s) => s.active)
              ?.tabs.map((x) => x.id) ?? [];
          const space = spaces().find((s) => s.active);
          await openProgramTab("lazygit", {
            folder: focused()?.cwd ?? space?.folder,
            machine: space?.machine,
            cx,
          });
          this.moveLast(before, cx, "lazygit");
          continue;
        }
        if (typeof c === "string" && c.startsWith("float-")) {
          await this.toggle(c.slice(6), cx);
          cx.notify();
        }
      }
    });
  }

  // Move between panes, or hand the key to the program: vim/fzf, a floating terminal, a lone pane.
  navigate(dir) {
    // These layout bindings win over the prefix popup's own keys: hand the key back while it waits.
    if (shared("tmux-prefix.active")) {
      run(`tmux-prefix.key-${NAV[dir]}`);
      return;
    }
    const at = focused();
    if (!at?.terminal) return;
    const all = panes();
    const pane = all.find((p) => p.pane === at.pane);
    const alone = !pane || all.filter((p) => p.tab === pane.tab).length < 2;
    if (
      alone ||
      PASS.test(pane.program?.key ?? "") ||
      PASS.test(pane.program?.name ?? "")
    ) {
      run("terminal.send_key", { keys: NAV[dir], terminal: at.terminal });
    } else if (dir !== "last") {
      run("pane.go", { direction: dir });
    } else if (
      all.some((p) => p.pane === this.lastPane && p.tab === pane.tab)
    ) {
      run("pane.focus", { pane: this.lastPane });
    }
  }

  // Remember where focus was before, for "last pane" and "last tab".
  track() {
    const at = focused();
    if (at?.pane && at.pane !== this.curPane) {
      this.lastPane = this.curPane;
      this.curPane = at.pane;
    }
    if (at?.tab && at.tab !== this.curTab) {
      this.lastTab = this.curTab;
      this.curTab = at.tab;
    }
  }

  // tab.new puts a tab beside the current one; move the new one to the end once it exists.
  moveLast(before, cx, name, tries = 40) {
    const space = spaces().find((s) => s.active);
    const tab = space?.tabs.find((x) => !before.includes(x.id));
    if (tab) {
      run("tab.move", { id: tab.id, index: space.tabs.length });
      run("tab.rename", { id: tab.id, name });
    } else if (tries)
      cx.timer.after(50, (cx) => this.moveLast(before, cx, name, tries - 1));
  }

  // Rename / close the shown tab or space, with our own dialog. Closing asks only where Herdr would
  // (a space, or its last tab).
  ask(what) {
    const space = spaces().find((x) => x.active);
    const tab = space?.tabs?.find((x) => x.active);
    if (!space || !tab) return;
    const open = (props) =>
      openOverlay({
        mod: "tmux-dialog",
        kind: "dialog",
        frame: "none",
        width: 380,
        height: 128,
        props,
      });
    const closeSpace = () =>
      open({
        title: `Close space "${space.name}"?`,
        detail: "Its terminals end.",
        command: {
          name: "space.close",
          args: { id: space.id, confirmed: true },
        },
      });
    if (what === "rename-tab")
      open({
        title: "Rename tab",
        value: tab.named ? tab.name : "",
        command: { name: "tab.rename", args: { id: tab.id } },
      });
    else if (what === "rename-space")
      open({
        title: "Rename space",
        value: space.named ? space.name : "",
        command: { name: "space.rename", args: { id: space.id } },
      });
    else if (what === "close-space") closeSpace();
    else if (what === "close-tab") {
      if (space.tabs.length === 1) closeSpace();
      else run("tab.close", { id: tab.id });
    }
  }

  // The glass layout follows the picked theme: rewrite its translucent colors when the theme changes.
  glass(cx) {
    if (!layout()?.title?.endsWith("Glass")) return;
    const picked = layout().theme;
    const name =
      typeof picked === "string"
        ? picked
        : picked?.[settings().dark ? "dark" : "light"];
    if (!GLASS[name] || name === this.painted) return;
    this.painted = name;
    cx.spawn(async () => {
      const path = `${appHome()}/layouts/TMUX-Layout-Glass.json`;
      const text = await readTextFile(path);
      const file = JSON.parse(text);
      if (JSON.stringify(file.colors) === JSON.stringify(GLASS[name])) return;
      file.colors = GLASS[name];
      await writeTextFile(path, JSON.stringify(file, null, 2) + "\n", text);
    });
  }

  // A live floating terminal, found by its name so it survives a mod reload.
  find(name) {
    return (
      terminals().find((t) => t.name === name && t.state !== "finished") ?? null
    );
  }

  // Open means: its dialog is up and holds the keyboard.
  isOpen(name) {
    const t = this.find(name);
    // Opened through the prefix popup, focus may still be on the popup: it says where it came from.
    const from = shared("tmux-prefix.from");
    const recent = from && Date.now() - from.at < 1000 ? from.terminal : null;
    return (
      Boolean(t) && (focused()?.terminal === t.address || recent === t.address)
    );
  }

  async focusedDir() {
    const space = spaces().find((x) => x.active);
    const tab = space?.tabs?.find((x) => x.active);
    const inTab = panes().filter((p) => p.tab === tab?.id && p.cwd);
    return (
      (inTab.find((p) => p.focused) ?? inTab[0])?.cwd ?? space?.folder ?? home()
    );
  }

  // The terminal is a plain unlabeled core terminal (kept out of tabs and the sidebar). It stays alive
  // while the dialog is closed.
  async toggle(name, cx) {
    const def = FLOATS.find((x) => x.name === name);
    if (!def) return;
    const wasOpen = this.isOpen(name);
    const others = FLOATS.some((f) => f.name !== name && this.isOpen(f.name));
    setShared("tmux-prefix.from", null);
    if (wasOpen) {
      closeOverlay(this.overlay);
      this.overlay = null;
      return;
    }
    // Only one floating terminal at a time: opening this one closes whichever other is up.
    if (others) {
      closeOverlay(this.overlay);
      this.overlay = null;
    }
    let t = this.find(name);
    if (!t) {
      let cwd =
        def.dir !== undefined
          ? `${home()}/${def.dir}`
          : await this.focusedDir();
      const extra = extraDirs(name);
      if (extra.length) cwd = (await firstDir([cwd, ...extra])) ?? home();
      const r = await hc([
        "run",
        "--json",
        "--bg",
        "--keep",
        "--no-parent",
        "--name",
        name,
        "--cwd",
        cwd,
        ...(def.argv ? ["--", ...def.argv] : []),
      ]);
      let address = null;
      try {
        address = JSON.parse(r.stdout).address ?? null;
      } catch {}
      if (!address) return;
      // A terminal started with --bg isn't known to the app for a moment.
      for (
        let i = 0;
        i < 25 && !terminals().some((x) => x.address === address);
        i++
      )
        await new Promise((res) => cx.timer.after(80, () => res()));
      t = { address };
    }
    // A dialog drawn by us: no header, rounded, thin accent border. A dialog with a terminal block
    // takes the keyboard by itself; a click outside it (or the same key again) closes it.
    this.overlay = openOverlay({
      kind: "dialog",
      frame: "none",
      width: 0.8,
      height: 0.8,
      layout: {
        id: `float-${name}`,
        type: "column",
        background:
          theme().surface.length > 7
            ? "popover"
            : "surface" /* glass: as opaque as Settings */,
        radius: 10,
        border: { width: 1, color: "accent" },
        children: [
          {
            id: `float-${name}-t`,
            type: "block",
            content: { terminal: t.address },
          },
        ],
      },
    });
  }

  render() {
    this.track();
    const t = theme();
    const space = spaces().find((x) => x.active);
    const tabs = space?.tabs ?? [];
    const dotColor = { working: t.working, blocked: t.blocked, done: t.done };
    const pill = (id, active, onClick, ...kids) =>
      h_flex()
        .id(id)
        .h(20)
        .px(8)
        .gap(6)
        .rounded(5)
        .items_center()
        .flex_none()
        .text_size(12)
        .when(active, (el) => el.bg(t.raised))
        .text_color(active ? t.foreground : t.muted)
        .hover((x) => x.bg(active ? t.raised : t.hover))
        .on_click(onClick)
        .children(kids);
    const prefix = shared("tmux-prefix.active");
    const cap = (k) =>
      h_flex()
        .flex_none()
        .items_center()
        .px(7)
        .h(20)
        .rounded(5)
        .bg(t.raised)
        .child(div().text_size(10.5).text_color(t.muted).child(k));
    return (
      h_flex()
        .size_full()
        .px(5)
        .items_center()
        .rounded(8)
        .bg(t.surface)
        .border(1)
        .border_color(t.border)
        .child(
          h_flex()
            .flex_1()
            .gap(2)
            .items_center()
            .children(
              tabs.map((tab, i) => {
                const lead =
                  panes().find((p) => p.tab === tab.id && p.program?.agent) ??
                  panes().find((p) => p.tab === tab.id);
                const name = tab.named
                  ? tab.name
                  : (lead?.program?.name ?? "shell").toLowerCase();
                return pill(
                  `bt-${tab.id}`,
                  tab.active,
                  () => run("tab.select", { id: tab.id }),
                  div().child(`${i + 1} ${name}`),
                  ...(dotColor[tab.status]
                    ? [div().size(6).rounded(3).bg(dotColor[tab.status])]
                    : []),
                );
              }),
            ),
        )
        // The prefix is waiting: quiet key caps, as in the command palette and the key list.
        .child(
          h_flex()
            .flex_none()
            .gap(6)
            .items_center()
            .text_size(12)
            .text_color(t.muted)
            .children(
              prefix
                ? [
                    cap(
                      prefix.prefix
                        .split("-")
                        .map((k) => k[0].toUpperCase() + k.slice(1))
                        .join(" + "),
                    ),
                    ...(prefix.hint === "repeat"
                      ? [div().child("repeat")]
                      : [cap("?"), div().child("keys")]),
                  ]
                : [],
            ),
        )
        .child(
          h_flex()
            .flex_1()
            .justify_end()
            .gap(2)
            .items_center()
            .children(
              FLOATS.map((f) =>
                pill(
                  `bf-${f.name}`,
                  this.isOpen(f.name),
                  (_e, cx) => {
                    this.toggle(f.name, cx).then(() => cx.notify());
                  },
                  div().child(f.label),
                ),
              ),
            ),
        )
    );
  }
}
