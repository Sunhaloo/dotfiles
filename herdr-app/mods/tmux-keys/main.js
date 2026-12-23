// The key list in the command palette's style: grouped cards, key pills, type to filter.
// Reads keys.json through keys(). Shows the keys that work in the shown layout.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { keys, props, closeOverlay, theme, shared } from "herdr";

const GROUPS = [
  ["Floating terminals", /float-/],
  ["Space", /space|mod\.open:picker/],
  ["Tab", /tab/],
  ["Pane", /pane|nav-/],
  ["Agent", /^agent\./],
  ["Terminal", /^terminal\.|^send:/],
  ["App", /./],
];
const NAMES = {
  ctrl: "Ctrl",
  alt: "Alt",
  shift: "Shift",
  super: "Super",
  cmd: "Super",
  pageup: "Page Up",
  pagedown: "Page Down",
  escape: "Esc",
  left: "←",
  right: "→",
  up: "↑",
  down: "↓",
  backspace: "Backspace",
  insert: "Insert",
  tab: "Tab",
};

// "ctrl-shift-p" -> ["Ctrl", "Shift", "P"]; a trailing "-" is the minus key.
function caps(stroke) {
  const minus = stroke.endsWith("-");
  const parts = (minus ? stroke.slice(0, -1) : stroke)
    .split("-")
    .filter(Boolean);
  if (minus) parts.push("-");
  return parts.map((p) => NAMES[p] ?? p.charAt(0).toUpperCase() + p.slice(1));
}

function label(action) {
  if (action.startsWith("send:"))
    return "type " + JSON.stringify(action.slice(5));
  if (action.startsWith("{")) {
    try {
      const { command, args } = JSON.parse(action);
      return `${command.replace(/[._]/g, " ")} ${Object.values(args ?? {}).join(" ")}`;
    } catch {}
  }
  const [name, arg] = action.split(":");
  const words = name
    .replace(/^tmux-(bar|prefix)\./, "")
    .replace(/^mod\.open$/, "open")
    .replace(/[._-]/g, " ");
  return arg ? `${words} ${arg.replace(/^tmux-/, "")}` : words;
}

// One row per action, with all its keys.
function rows() {
  const layout = `layout:${shared("layout")}`;
  const bound = keys().filter(
    (k) => !k.section.startsWith("layout:") || k.section === layout,
  );
  const own = new Set(
    bound.filter((k) => k.section === layout).map((k) => k.keys),
  );
  const found = new Map();
  for (const k of bound) {
    if (k.section === "global" && own.has(k.keys)) continue;
    const row = found.get(k.action) ?? {
      action: k.action,
      text: label(k.action),
      keys: [],
    };
    if (!row.keys.includes(k.keys)) row.keys.push(k.keys);
    found.set(k.action, row);
  }
  return [...found.values()];
}

export default class Keys extends View {
  init(_props, cx) {
    this.filter = "";
    this.input = InputState.new({ placeholder: "Type to filter…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value().toLowerCase();
      cx.notify();
    });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
  }

  pill(t, stroke) {
    const row = h_flex()
      .flex_none()
      .items_center()
      .gap(5)
      .px(7)
      .h(20)
      .rounded(5)
      .bg(t.raised);
    caps(stroke).forEach((c, i) => {
      if (i) row.child(div().text_size(10).text_color(t.dim).child("+"));
      row.child(div().text_size(10.5).text_color(t.muted).child(c));
    });
    return row;
  }

  render() {
    const t = theme();
    const q = this.filter.replace(/[\s+]/g, "");
    const match = (r) =>
      !q ||
      [r.text, r.action, ...r.keys.map((k) => caps(k).join(""))].some((s) =>
        s
          .toLowerCase()
          .replace(/[\s+-]/g, "")
          .includes(q),
      );
    let left = rows().filter(match);
    const cards = [];
    for (const [name, re] of GROUPS) {
      const mine = left.filter((r) => re.test(r.action));
      left = left.filter((r) => !re.test(r.action));
      if (!mine.length) continue;
      cards.push(
        v_flex()
          .flex_none()
          .pb(6)
          .rounded(10)
          .border_1()
          .border_color(t.border)
          .child(div().px(14).py(8).text_size(11).text_color(t.dim).child(name))
          .child(div().mx(14).h(1).mb(4).bg(t.border))
          .children(
            mine.map((r) =>
              h_flex()
                .mx(5)
                .px(10)
                .py(4)
                .gap(10)
                .items_center()
                .rounded(6)
                .hover((s) => s.bg(t.hover))
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .text_color(t.muted)
                    .child(r.text.replace(/^./, (c) => c.toUpperCase())),
                )
                .child(
                  h_flex()
                    .flex_wrap()
                    .justify_end()
                    .gap(5)
                    .max_w(400)
                    .children(r.keys.map((k) => this.pill(t, k))),
                ),
            ),
          ),
      );
    }
    return v_flex()
      .id("tmux-keys")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        cx.stop_propagation();
        closeOverlay(props().overlay);
      })
      .size_full()
      .min_h(0)
      .p(8)
      .gap(8)
      .rounded(12)
      .border_1()
      .border_color(t.accent)
      .bg(t.surface.length > 7 ? t.popover : t.surface) // glass: as opaque as Settings
      .text_size(12.8)
      .text_color(t.foreground)
      .child(div().flex_none().px(4).font_semibold().child("Keybinds Help"))
      .child(
        h_flex()
          .h(38)
          .flex_none()
          .px(10)
          .gap(10)
          .items_center()
          .rounded(8)
          .border_1()
          .border_color(t.border)
          .child(div().text_size(13).text_color(t.done).child("\u276f"))
          .child(
            Input.new(this.input)
              .flex_1()
              .h_full()
              .text_size(12.8)
              .text_color(t.foreground),
          )
          .child(
            div()
              .id("esc")
              .flex_none()
              .px(7)
              .h(20)
              .rounded(5)
              .bg(t.raised)
              .text_size(10.5)
              .text_color(t.muted)
              .cursor_pointer()
              .on_click(() => closeOverlay(props().overlay))
              .child("Esc"),
          ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .gap(8)
          .children(
            cards.length
              ? cards
              : [
                  div()
                    .px(16)
                    .py(14)
                    .text_color(t.dim)
                    .child("No key matches."),
                ],
          ),
      );
  }
}
