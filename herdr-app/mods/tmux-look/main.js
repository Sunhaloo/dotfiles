// Font switcher in the command palette's style: type to filter, Enter applies. The font goes to
// both the terminal and the interface; the text size to the terminal.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import {
  exec,
  settings,
  theme,
  props,
  closeOverlay,
  readTextFile,
  writeTextFile,
  appHome,
  nextCommand,
  checking,
} from "herdr";

export default class Look extends View {
  init(_props, cx) {
    this.query = "";
    this.at = 0;
    this.fonts = [];
    this.picked = null;
    this.size = null;
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Type to filter…" });
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value().toLowerCase();
      this.select(0, cx);
    });
    this.input.on("submit", (_e, cx) => this.apply(cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    if (checking()) return;
    cx.spawn(async (cx) => this.loadFonts(cx));
    // `herdr-app do tmux-look.up|down|apply|bigger|smaller` drive it without a keyboard.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand()).replace(/^tmux-look\./, "");
        if (c === "down") this.select(this.at + 1, cx);
        else if (c === "up") this.select(this.at - 1, cx);
        else if (c === "bigger") this.resize(1, cx);
        else if (c === "smaller") this.resize(-1, cx);
        else if (c === "apply") this.apply(cx);
      }
    });
  }

  // Fixed-width only: the terminal needs it, and the font is used for both.
  async loadFonts(cx) {
    const names = [];
    for (const filter of [":spacing=100", ":spacing=90"]) {
      const r = await exec("fc-list", [filter, "family"]);
      names.push(...r.stdout.split("\n").map((l) => l.split(",")[0].trim()));
    }
    this.fonts = [...new Set(names.filter(Boolean))].sort((a, b) =>
      a.localeCompare(b),
    );
    cx.notify();
  }

  items() {
    return this.fonts.filter((name) => name.toLowerCase().includes(this.query));
  }

  select(at, cx) {
    this.at = Math.max(0, Math.min(at, this.items().length - 1));
    this.scroll.scroll_to_item(this.at);
    cx.notify();
  }

  async write(change) {
    const path = `${appHome()}/settings.json`;
    const text = await readTextFile(path);
    await writeTextFile(
      path,
      JSON.stringify({ ...JSON.parse(text), ...change }, null, 2) + "\n",
      text,
    );
  }

  // The terminal's text size (px at zoom 1). The interface's size is each mod's own.
  resize(by, cx) {
    this.size = Math.max(8, Math.min(40, this.fontSize() + by));
    const size = this.size;
    cx.notify();
    // One write at a time, so quick presses don't trip over each other.
    this.writing = (this.writing ?? Promise.resolve())
      .then(() => this.write({ font_size: size }))
      .catch((e) => console.log(`tmux-look: ${e}`));
  }

  fontSize() {
    return this.size ?? settings().font_size ?? 14;
  }

  apply(cx) {
    const name = this.items()[this.at];
    if (!name) return;
    this.picked = name;
    cx.spawn(async (cx) => {
      await this.write({ font: name, ui_font: name });
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const now = this.picked ?? settings().font_family;
    const key = (k, about) =>
      h_flex()
        .gap(6)
        .items_center()
        .child(
          h_flex()
            .px(7)
            .h(20)
            .items_center()
            .rounded(5)
            .bg(t.raised)
            .child(div().text_size(10.5).text_color(t.muted).child(k)),
        )
        .child(div().text_color(t.muted).child(about));
    const step = (label, by) =>
      div()
        .id(`size-${label}`)
        .w(24)
        .h(22)
        .flex()
        .items_center()
        .justify_center()
        .rounded(5)
        .bg(t.raised)
        .cursor_pointer()
        .on_click((_e, cx) => this.resize(by, cx))
        .child(label);
    return v_flex()
      .id("tmux-look")
      .on_key_down((e, cx) => {
        const ctrl = e.modifiers?.control;
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "pageup" || (ctrl && e.key === "up"))
          this.resize(1, cx);
        else if (e.key === "pagedown" || (ctrl && e.key === "down"))
          this.resize(-1, cx);
        else if (e.key === "down") this.select(this.at + 1, cx);
        else if (e.key === "up") this.select(this.at - 1, cx);
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .p(8)
      .gap(8)
      .rounded(12)
      .border_1()
      .border_color(t.accent)
      .bg(t.surface.length > 7 ? t.popover : t.surface) // glass: as opaque as Settings
      .text_size(12.8)
      .text_color(t.foreground)
      .child(div().flex_none().px(4).font_semibold().child("Switcher: Font"))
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
          ),
      )
      .child(
        h_flex()
          .flex_none()
          .px(10)
          .gap(10)
          .items_center()
          .child(div().flex_1().text_color(t.muted).child("Text size"))
          .child(step("−", -1))
          .child(
            div().w(30).flex().justify_center().child(String(this.fontSize())),
          )
          .child(step("+", 1)),
      )
      .child(
        v_flex()
          .id("look-list")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .track_scroll(this.scroll)
          .p(4)
          .rounded(10)
          .border_1()
          .border_color(t.border)
          .children(
            this.items().map((name, i) =>
              h_flex()
                .id(`look-${i}`)
                .h(28)
                .flex_none()
                .px(10)
                .gap(10)
                .items_center()
                .rounded(6)
                .cursor_pointer()
                .when(i === this.at, (el) => el.bg(t.raised))
                .hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => {
                  this.at = i;
                  this.apply(cx);
                })
                .child(
                  div()
                    .w(14)
                    .flex_none()
                    .text_color(t.done)
                    .child(name === now ? "✓" : ""),
                )
                .child(div().flex_1().min_w(0).truncate().child(name)),
            ),
          ),
      )
      .child(
        h_flex()
          .flex_none()
          .gap(18)
          .justify_center()
          .text_size(12)
          .child(key("↑ ↓", "move"))
          .child(key("Enter", "apply"))
          .child(key("PgUp PgDn", "size"))
          .child(key("Esc", "close")),
      );
  }
}
