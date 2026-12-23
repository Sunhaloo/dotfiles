// Rename and "close?" dialogs in the command palette's style. Opened by tmux-bar's ask-* commands.
// props: { title, detail?, value? (a string: ask for a name), command: { name, args } }
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, theme, nextCommand, checking } from "herdr";

export default class Dialog extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.asks = typeof props()?.value === "string";
    if (this.asks) {
      const value = props().value;
      this.input = InputState.new({
        value,
        placeholder: "Empty for the automatic name",
      });
      if (value) this.input.set_selected_range({ start: 0, end: value.length });
      this.input.on("submit", () => this.yes());
      this.input.focus();
      cx.timer.after(600, () => this.input.focus());
    } else this.handle.focus();
    if (checking()) return;
    // `herdr-app do tmux-dialog.no` closes it without a keyboard.
    cx.spawn(async () => {
      for (;;) if (String(await nextCommand()).endsWith("no")) this.no();
    });
  }

  no() {
    closeOverlay(props().overlay);
  }

  yes() {
    const { command, overlay } = props();
    const args = this.asks
      ? { ...command.args, name: this.input.value() }
      : command.args;
    closeOverlay(overlay);
    run(command.name, args);
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const hint = (k, about, click) =>
      h_flex()
        .id(`h-${k}`)
        .gap(6)
        .items_center()
        .cursor_pointer()
        .on_click(click)
        .child(
          h_flex()
            .flex_none()
            .items_center()
            .px(7)
            .h(20)
            .rounded(5)
            .bg(t.raised)
            .child(div().text_size(10.5).text_color(t.muted).child(k)),
        )
        .child(div().text_color(t.muted).child(about));
    return v_flex()
      .id("tmux-dialog")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" || (!this.asks && e.key === "n")) this.no();
        else if (!this.asks && (e.key === "y" || e.key === "enter")) this.yes();
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .p(8)
      .gap(8)
      .justify_between()
      .rounded(12)
      .border(1)
      .border_color(t.accent)
      .bg(t.surface.length > 7 ? t.popover : t.surface) // glass: as opaque as Settings

      .text_size(12.8)
      .text_color(t.foreground)
      .child(
        div()
          .px(4)
          .font_semibold()
          .child(p.title ?? ""),
      )
      .child(
        this.asks
          ? h_flex()
              .h(38)
              .px(10)
              .gap(10)
              .items_center()
              .rounded(8)
              .border(1)
              .border_color(t.border)
              .child(div().text_size(13).text_color(t.done).child("\u276f"))
              .child(
                Input.new(this.input)
                  .flex_1()
                  .h_full()
                  .text_size(12.8)
                  .text_color(t.foreground),
              )
          : div()
              .px(10)
              .py(10)
              .rounded(8)
              .border(1)
              .border_color(t.border)
              .text_color(t.muted)
              .child(p.detail ?? ""),
      )
      .child(
        h_flex()
          .gap(18)
          .justify_center()
          .text_size(12)
          .child(
            this.asks
              ? hint("Enter", "save", () => this.yes())
              : hint("Y", "close", () => this.yes()),
          )
          .child(
            this.asks
              ? hint("Esc", "cancel", () => this.no())
              : hint("N", "cancel", () => this.no()),
          ),
      );
  }
}
