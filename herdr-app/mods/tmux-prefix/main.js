// Our own tmux-style prefix (keys.json: ctrl-s -> mod.open:tmux-prefix). The next key runs one
// action. Idea from herdrdev's tmux-prefix example and fjij/herdr-tmux-binds; maintained here.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  run,
  hc,
  props,
  closeOverlay,
  settings,
  focused,
  layout,
  shared,
  setShared,
  theme,
  nextCommand,
  keys,
  checking,
} from "herdr";

const REPEAT_MS = 500; // tmux's repeat-time
const island = () => (settings().dark ? "#ffffff24" : "#00000024"); // card borders in the key list
const ACTIVE = "tmux-prefix.active"; // tmux-bar draws the indicator from this
const FLOAT_FROM = "tmux-prefix.from"; // read by tmux-bar, so the same key closes a floater

const cmd = (command, args = {}) => ({ command, args });
const go = (direction) => cmd("pane.go", { direction });
const resize = (direction) => cmd("pane.resize", { direction });

// EDIT KEYS HERE. One card per group, one entry per line: [label, description, key -> action, repeatable]
const float = (name) => cmd(`tmux-bar.float-${name}`);
const split = (direction) => cmd("pane.split", { direction });
const swap = (direction) => cmd("pane.swap", { direction });
const picker = cmd("mod.open", { name: "picker" });
const GROUPS = {
  Tabs: [
    ["c", "new tab", { c: cmd("tab.new") }],
    ["n", "next tab", { n: cmd("tab.next") }],
    ["p", "prev tab", { p: cmd("tab.prev") }],
    [
      "1-0",
      "tab 1-10",
      Object.fromEntries(
        [..."1234567890"].map((k, i) => [
          k,
          cmd("tab.select", { index: i + 1 }),
        ]),
      ),
    ],
    ["⇥", "last tab", { tab: cmd("tmux-bar.last-tab") }],
    [",", "rename tab", { ",": cmd("tmux-bar.ask-rename-tab") }],
    ["&", "close tab", { "&": cmd("tmux-bar.ask-close-tab") }],
  ],
  Panes: [
    ["%", "split right", { "%": split("right") }],
    ['"', "split down", { '"': split("down") }],
    ["[", "copy mode", { "[": cmd("mod.open", { name: "tmux-copy" }) }],
    ["z", "zoom pane", { z: cmd("pane.zoom") }],
    ["x", "close pane", { x: cmd("pane.close") }],
    [
      "h j k l",
      "focus",
      {
        h: go("left"),
        j: go("down"),
        k: go("up"),
        l: go("right"),
        left: go("left"),
        down: go("down"),
        up: go("up"),
        right: go("right"),
      },
      true,
    ],
    [";", "last pane", { ";": cmd("tmux-bar.last-pane") }],
    [
      "C-←↓↑→",
      "resize pane",
      {
        "ctrl-left": resize("left"),
        "ctrl-down": resize("down"),
        "ctrl-up": resize("up"),
        "ctrl-right": resize("right"),
      },
      true,
    ],
    ["{ }", "swap", { "{": swap("left"), "}": swap("right") }],
  ],
  Spaces: [
    ["C", "new space", { C: cmd("space.new") }],
    ["$", "rename space", { $: cmd("tmux-bar.ask-rename-space") }],
    ["(", "prev space", { "(": cmd("space.prev") }, true],
    [")", "next space", { ")": cmd("space.next") }, true],
    ["s", "picker", { s: picker, w: picker }],
  ],
  Floats: [
    ["C-t", "float shell", { "ctrl-t": float("term") }],
    ["C-o", "float obsidian", { "ctrl-o": float("obsidian") }],
    ["g", "lazygit tab", { g: cmd("tmux-bar.lazygit") }],
  ],
  App: [
    [":", "command palette", { ":": cmd("tmux-bar.palette") }],
    ["b", "toggle sidebar", { b: cmd("layout.toggle", { id: "sidebar" }) }],
    ["f", "font switcher", { f: cmd("tmux-bar.switch-font") }],
    ["G", "toggle glass", { G: "glass" }],
    ["a", "next agent", { a: cmd("agent.next") }],
    ["A", "prev agent", { A: cmd("agent.prev") }],
    ["d", "minimize", { d: cmd("window.minimize") }],
    ["C-l", "clear screen", { "ctrl-l": "clear" }],
    ["C-s", "send C-s", {}],
  ],
};
// Which cards stack in which column.
const COLUMNS = [["Tabs"], ["Panes"], ["Spaces", "Floats"], ["App"]];
const BINDINGS = Object.fromEntries(
  Object.values(GROUPS)
    .flat()
    .flatMap(([, , run_, repeat]) =>
      Object.entries(run_).map(([k, a]) => [k, { a, repeat }]),
    ),
);

const SHIFTED = {
  1: "!",
  4: "$",
  5: "%",
  7: "&",
  9: "(",
  0: ")",
  "'": '"',
  "/": "?",
  ";": ":",
  "[": "{",
  "]": "}",
};

// The name a key is bound under: "%", "A", "left", or "ctrl-left".
function token(e) {
  const m = e.modifiers ?? {};
  if (m.control || m.alt || m.platform) return e.keystroke;
  if (e.key.length > 1) return e.key;
  if (e.key_char?.length === 1) return e.key_char;
  return m.shift ? (SHIFTED[e.key] ?? e.key.toUpperCase()) : e.key;
}

// Where the panes start (right of the sidebar, if shown), so the list spans exactly their width.
function barLeft() {
  const side = layout()?.children?.find((n) => n.id === "sidebar");
  return !side || side.hidden ? 0 : (side.size?.px ?? 214) + 8; // the popup itself sits 8px in
}

export default class TmuxPrefix extends View {
  init(_props, cx) {
    this.terminal = focused()?.terminal ?? null;
    this.prefix =
      keys().find(
        (b) => b.section === "global" && b.action === "mod.open:tmux-prefix",
      )?.keys ?? "ctrl-s";
    this.help = false;
    this.repeat = false;
    this.generation = 0;
    this.done = false;
    this.handle = cx.focus_handle();
    this.handle.focus();
    if (checking()) return;
    this.show();
    // "send-prefix" comes from keys.json; "key-<k>" presses k (`herdr-app do tmux-prefix.key-c`).
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand()).replace(/^tmux-prefix\./, "");
        if (c === "send-prefix") this.send(this.prefix);
        else if (c.startsWith("key-")) this.press(c.slice(4), cx);
      }
    });
  }

  show() {
    setShared(ACTIVE, {
      prefix: this.prefix,
      hint: this.repeat ? "repeat" : "? keys",
    });
  }

  // However the popup goes (also a click outside), take the indicator with it.
  close() {
    setShared(ACTIVE, null);
  }

  dismiss() {
    if (this.done) return;
    this.done = true;
    setShared(ACTIVE, null);
    closeOverlay(props().overlay);
  }

  // Types a key into the terminal that had focus. hc starts at the call, before closing.
  send(key) {
    if (this.terminal && !this.done)
      hc(["keys", this.terminal, key.replaceAll("-", "+")]).catch((e) =>
        console.log(`tmux-prefix: ${e}`),
      );
    this.dismiss();
  }

  press(k, cx) {
    if (this.done) return;
    if (k === "?") {
      this.help = !this.help;
      this.repeat = false;
      this.generation++;
      this.show();
      cx.notify();
      return;
    }
    if (k === this.prefix) return this.send(k);
    const b = BINDINGS[k];
    // Like tmux: in the repeat window, a key that doesn't repeat is just typing.
    if (this.repeat && !b?.repeat)
      return k.length === 1
        ? this.send(k === " " ? "space" : k)
        : this.dismiss();
    if (!b) return this.dismiss();
    if (b.a === "clear") return this.send("ctrl-l");
    let a = b.a;
    if (a === "glass")
      a = cmd("layout.switch", {
        name: layout().title?.endsWith("Glass")
          ? "TMUX-Layout"
          : "TMUX-Layout-Glass",
      });
    if (a.command.startsWith("tmux-bar.float-"))
      setShared(FLOAT_FROM, { terminal: this.terminal, at: Date.now() });
    if (!b.repeat) this.dismiss();
    run(a.command, a.args);
    if (b.repeat) {
      this.repeat = true;
      this.help = false;
      this.show();
      const generation = ++this.generation;
      cx.timer.after(REPEAT_MS, () => {
        if (this.generation === generation) this.dismiss();
      });
      cx.notify();
    }
  }

  render() {
    const t = theme();
    const root = v_flex()
      .id("tmux-prefix")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        cx.stop_propagation();
        if (["shift", "control", "alt", "platform", "function"].includes(e.key))
          return;
        if (e.key === "escape") return this.dismiss();
        if (e.key === "backspace") {
          this.help = false;
          cx.notify();
          return;
        }
        this.press(token(e), cx);
      })
      .on_click(() => this.dismiss())
      .size_full()
      .items_center()
      .justify_end()
      .pb(38)
      .pl(barLeft())
      .pr(16)
      .text_size(13)
      .text_color(t.foreground);
    if (!this.help) return root; // only holds the keyboard; the indicator is in the bar
    // which-key rows, grouped into islands like the sidebar's and palette's cards.
    const row = ([k, about]) =>
      h_flex()
        .h(19)
        .gap(8)
        .items_center()
        .child(
          h_flex()
            .w(72)
            .flex_none()
            .justify_end()
            .text_color(t.accent)
            .font_semibold()
            .child(k),
        )
        .child(div().flex_none().text_color(t.dim).child("➜"))
        .child(div().flex_1().truncate().text_color(t.foreground).child(about));
    const card = (title, grow) =>
      v_flex()
        .p(8)
        .gap(2)
        .border(1)
        .border_color(island())
        .rounded(8)
        .when(grow, (el) => el.flex_1())
        .child(
          div()
            .px(4)
            .pb(4)
            .mb(2)
            .border_b(1)
            .border_color(island())
            .font_semibold()
            .text_color(t.muted)
            .child(title),
        )
        .children(GROUPS[title].map(row));
    // Key caps as in the command palette: a raised grey pill.
    const hint = (key, about) =>
      h_flex()
        .gap(6)
        .items_center()
        .child(
          h_flex()
            .flex_none()
            .items_center()
            .px(7)
            .h(20)
            .rounded(5)
            .bg(t.raised)
            .child(div().text_size(10.5).text_color(t.muted).child(key)),
        )
        .child(div().text_color(t.muted).child(about));
    return root.child(
      v_flex()
        .w_full()
        .p(8)
        .gap(8)
        .items_center()
        .bg(t.surface.length > 7 ? t.popover : t.surface) // glass: as opaque as Settings
        .border(1)
        .border_color(t.accent)
        .rounded(10)
        .child(
          h_flex()
            .w_full()
            .gap(8)
            .items_stretch()
            .children(
              COLUMNS.map((titles) =>
                v_flex()
                  .flex_1()
                  .min_w(0)
                  .gap(8)
                  .children(
                    titles.map((title, i) =>
                      card(title, i === titles.length - 1),
                    ),
                  ),
              ),
            ),
        )
        .child(
          h_flex()
            .gap(18)
            .text_size(12)
            .child(hint("Esc", "close"))
            .child(hint("Backspace", "hide"))
            .child(hint("?", "toggle")),
        ),
    );
  }
}
