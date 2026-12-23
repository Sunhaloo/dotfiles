// tmux's vi copy mode for the focused pane: move, select, search, yank. Opened by `prefix [`.
// The "cursor" is a one-cell terminal selection; the view follows it.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import {
  run,
  exec,
  props,
  closeOverlay,
  focused,
  terminals,
  terminalRows,
  panes,
  theme,
  nextCommand,
  shared,
  appHome,
  readTextFile,
  writeTextFile,
  checking,
} from "herdr";

// Half accent, half background: stronger than the theme's selection, text stays readable.
function strong() {
  const t = theme();
  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const under = rgb(t.surface);
  return (
    "#" +
    rgb(t.accent)
      .map((v, i) =>
        Math.round(v * 0.55 + under[i] * 0.45)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

export default class Copy extends View {
  init(_props, cx) {
    this.terminal = focused()?.terminal ?? null;
    this.cursor = null;
    this.anchor = null; // set while selecting
    this.lines = false;
    this.typing = null; // the search being typed: "" after / or ?
    this.query = "";
    this.back = false;
    this.pending = ""; // "g" of gg
    this.note = "";
    this.handle = cx.focus_handle();
    this.handle.focus();
    if (checking() || !this.terminal) return;
    const layout = String(shared("layout") ?? "");
    // Only our own layouts: Herdr's are replaced on start.
    this.file = layout.startsWith("TMUX")
      ? `${appHome()}/layouts/${layout}.json`
      : null;
    cx.spawn(async () => this.paint(strong()));
    run("terminal.select", {
      terminal: this.terminal,
      at: "cursor",
      mode: "word",
    });
    cx.timer.after(120, (cx) => this.start(cx));
    // `herdr-app do tmux-copy.key-<k>` presses k.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand()).replace(/^tmux-copy\./, "");
        if (c.startsWith("key-")) this.press(c.slice(4), cx);
      }
    });
  }

  // Where to start: the program's cursor, else the last row with text.
  start(cx) {
    const found = terminals().find(
      (t) => t.address === this.terminal,
    )?.selection;
    if (found) this.cursor = { ...found.end };
    else {
      let row = (terminalRows(this.terminal, 0, 1)?.total ?? 1) - 1;
      while (row > 0 && !this.text(row).trim()) row--;
      this.cursor = { row, col: 0 };
    }
    this.show();
    cx.notify();
  }

  total() {
    return terminalRows(this.terminal, 0, 1)?.total ?? 1;
  }

  // One string per column, so wide characters keep their place.
  columns(row) {
    const cells = terminalRows(this.terminal, row, 1)?.rows[0]?.cells ?? [];
    return cells.flatMap((c) =>
      c.wide ? [c.text || " ", ""] : [c.text || " "],
    );
  }

  text(row) {
    return this.columns(row).join("");
  }

  end(row) {
    return Math.max(0, this.text(row).replace(/\s+$/, "").length - 1);
  }

  show() {
    const at = this.anchor ?? this.cursor;
    run("terminal.select", {
      terminal: this.terminal,
      at,
      to: this.cursor,
      mode: this.lines ? "line" : "cell",
    });
  }

  move(row, col) {
    const last = this.total() - 1;
    this.cursor = {
      row: Math.max(0, Math.min(row, last)),
      col: Math.max(0, col),
    };
    this.show();
  }

  // Scroll the view (negative: up). The cursor is dragged along only at the screen's edge, as in vim.
  scroll(lines) {
    const view = panes().find((p) => p.terminal === this.terminal)?.scroll;
    if (!view || !this.cursor) return; // full-screen programs have no history
    const top = Math.max(
      0,
      Math.min(view.offset + lines, view.total - view.len),
    );
    if (top === view.offset) return;
    run("terminal.scroll", {
      terminal: this.terminal,
      lines: top - view.offset,
    });
    const row = Math.max(top, Math.min(this.cursor.row, top + view.len - 1));
    this.cursor = { row, col: this.cursor.col };
    this.show();
  }

  // Ctrl+u / Ctrl+d: the view and the cursor move together, as in vim.
  page(lines) {
    const view = panes().find((p) => p.terminal === this.terminal)?.scroll;
    if (view) {
      const top = Math.max(
        0,
        Math.min(view.offset + lines, view.total - view.len),
      );
      if (top !== view.offset)
        run("terminal.scroll", {
          terminal: this.terminal,
          lines: top - view.offset,
        });
    }
    this.move(this.cursor.row + lines, this.cursor.col);
  }

  // w, b, e: words are runs of letters and digits, or runs of punctuation.
  word(how) {
    const kind = (c) =>
      !c || /\s/.test(c) ? 0 : /[\p{L}\p{N}_]/u.test(c) ? 1 : 2;
    let { row, col } = this.cursor;
    let line = this.columns(row);
    const total = this.total();
    const step = how === "b" ? -1 : 1;
    const next = () => {
      col += step;
      if (col >= 0 && col < line.length) return true;
      if ((step > 0 && row >= total - 1) || (step < 0 && row <= 0))
        return false;
      row += step;
      line = this.columns(row);
      col = step > 0 ? 0 : Math.max(0, line.length - 1);
      return true;
    };
    const here = () => kind(line[col]);
    if (how === "w") {
      const from = here();
      const start = row;
      while (next() && row === start && here() === from && from);
      while (!here() && next());
    } else {
      if (!next()) return;
      while (!here() && next());
      const from = here();
      while (
        col + step >= 0 &&
        col + step < line.length &&
        kind(line[col + step]) === from
      )
        col += step;
    }
    this.move(row, col);
  }

  search(back) {
    if (!this.query) return;
    const smart = this.query === this.query.toLowerCase();
    const want = this.query;
    const total = this.total();
    let { row, col } = this.cursor;
    for (let n = 0; n <= total; n++) {
      let line = this.text(row);
      if (smart) line = line.toLowerCase();
      const at = back
        ? n
          ? line.lastIndexOf(want)
          : col > 0
            ? line.lastIndexOf(want, col - 1)
            : -1
        : line.indexOf(want, n ? 0 : col + 1);
      if (at >= 0) return this.move(row, at);
      row = (row + (back ? -1 : 1) + total) % total; // wraps around, as tmux does
    }
    this.note = `not found: ${want}`;
  }

  press(k, cx) {
    if (!this.cursor) {
      if (k === "q" || k === "escape") this.leave();
      return;
    }
    this.note = "";
    if (this.typing !== null) {
      if (k === "escape") this.typing = null;
      else if (k === "backspace") this.typing = this.typing.slice(0, -1);
      else if (k === "enter") {
        this.query = this.typing;
        this.typing = null;
        this.search(this.back);
      } else if (k === "space") this.typing += " ";
      else if (k.length === 1) this.typing += k;
      cx.notify();
      return;
    }
    const { row, col } = this.cursor;
    const half = Math.max(
      1,
      Math.floor(
        (panes().find((p) => p.terminal === this.terminal)?.scroll?.len ?? 30) /
          2,
      ),
    );
    const g = this.pending === "g";
    this.pending = "";
    if (k === "h" || k === "left") this.move(row, col - 1);
    else if (k === "l" || k === "right") this.move(row, col + 1);
    else if (k === "j" || k === "down") this.move(row + 1, col);
    else if (k === "k" || k === "up") this.move(row - 1, col);
    else if (k === "0") this.move(row, 0);
    else if (k === "^")
      this.move(row, Math.max(0, this.text(row).search(/\S/)));
    else if (k === "$") this.move(row, this.end(row));
    else if (k === "w" || k === "b" || k === "e") this.word(k);
    else if (k === "g") g ? this.move(0, 0) : (this.pending = "g");
    else if (k === "G") this.move(this.total() - 1, 0);
    else if (k === "ctrl-u") this.page(-half);
    else if (k === "ctrl-d") this.page(half);
    else if (k === "pageup") this.move(row - half * 2, col);
    else if (k === "pagedown") this.move(row + half * 2, col);
    else if (k === "v" || k === "V") {
      const lines = k === "V";
      if (this.anchor && this.lines === lines) this.anchor = null;
      else this.anchor ??= { ...this.cursor };
      this.lines = Boolean(this.anchor) && lines;
      this.show();
    } else if (k === "o" && this.anchor) {
      [this.anchor, this.cursor] = [this.cursor, this.anchor];
      this.show();
    } else if (k === "y" || k === "enter") return this.yank();
    else if (k === "Y") {
      this.anchor = { ...this.cursor };
      this.lines = true;
      this.show();
      return this.yank();
    } else if (k === "/" || k === "?") {
      this.back = k === "?";
      this.typing = "";
    } else if (k === "n") this.search(this.back);
    else if (k === "N") this.search(!this.back);
    else if (k === "escape" && this.anchor) {
      this.anchor = null;
      this.lines = false;
      this.show();
    } else if (k === "q" || k === "escape") return this.leave();
    cx.notify();
  }

  yank() {
    if (!this.anchor) return this.leave();
    // Herdr's terminal.copy does nothing while this popup has the keyboard: copy the text ourselves.
    const text = this.selected();
    const copy =
      'if command -v wl-copy >/dev/null; then C=wl-copy; else C=pbcopy; fi; printf %s "$1" | $C >/dev/null 2>&1';
    exec("sh", ["-c", copy, "sh", text]).catch((e) =>
      console.log(`tmux-copy: ${e}`),
    );
    this.leave();
  }

  // The selected text. Wrapped rows join up; trailing blanks go.
  selected() {
    let [a, b] = [this.anchor, this.cursor];
    if (a.row > b.row || (a.row === b.row && a.col > b.col)) [a, b] = [b, a];
    let out = "";
    for (let row = a.row; row <= b.row; row++) {
      const from = !this.lines && row === a.row ? a.col : 0;
      const to = !this.lines && row === b.row ? b.col + 1 : undefined;
      const part = this.columns(row).slice(from, to).join("");
      const wrapped = terminalRows(this.terminal, row, 1)?.rows[0]?.wrapped;
      out += wrapped || row === b.row ? part : part.replace(/\s+$/, "") + "\n";
    }
    return this.lines ? out.replace(/\s+$/, "") + "\n" : out;
  }

  leave() {
    closeOverlay(props().overlay);
  }

  // The selection color is the layout's: set it while copy mode is open, remove it after.
  async paint(color) {
    if (!this.file) return;
    try {
      const text = await readTextFile(this.file);
      const file = JSON.parse(text);
      const colors = { ...file.colors };
      if (color) colors.selection = color;
      else delete colors.selection;
      if (Object.keys(colors).length) file.colors = colors;
      else delete file.colors;
      await writeTextFile(
        this.file,
        JSON.stringify(file, null, 2) + "\n",
        text,
      );
    } catch (e) {
      console.log(`tmux-copy: ${e}`);
    }
  }

  // Also runs after a click outside.
  async close() {
    if (!this.terminal) return;
    run("terminal.clear_selection", { terminal: this.terminal });
    run("terminal.scroll", { terminal: this.terminal, to: "bottom" });
    await this.paint(null);
  }

  render() {
    const t = theme();
    // Full-screen programs (Claude Code, nvim) keep no scrollback here: only the screen can be copied.
    const full =
      panes().find((p) => p.terminal === this.terminal)?.scroll === null;
    const state =
      this.typing !== null
        ? `${this.back ? "?" : "/"}${this.typing}▏`
        : this.note ||
          (this.anchor
            ? this.lines
              ? "line select"
              : "select"
            : full
              ? "full-screen app: no scrollback · q leave"
              : "v select · y copy · / search · q leave");
    return (
      h_flex()
        .id("tmux-copy")
        .track_focus(this.handle)
        .on_key_down((e, cx) => {
          cx.stop_propagation();
          if (
            ["shift", "control", "alt", "platform", "function"].includes(e.key)
          )
            return;
          const m = e.modifiers ?? {};
          let k = e.key;
          if (m.control || m.alt || m.platform) k = e.keystroke;
          else if (e.key.length === 1 || e.key === "space")
            k = e.key_char?.length === 1 ? e.key_char : e.key;
          this.press(k, cx);
        })
        .on_click(() => this.leave())
        // The popup covers the panes so the wheel reaches us.
        .on_scroll_wheel((e, cx) => {
          this.wheel = (this.wheel ?? 0) - e.delta.y / 20; // about a row per 20 px
          const lines = Math.trunc(this.wheel);
          if (!lines) return;
          this.wheel -= lines;
          this.scroll(lines);
          cx.notify();
        })
        .size_full()
        .items_end()
        .justify_center()
        .pb(4)
        .child(
          h_flex()
            .gap(8)
            .px(10)
            .h(22)
            .items_center()
            .rounded(6)
            .bg(t.popover)
            .border(1)
            .border_color(t.accent)
            .text_size(12)
            .child(div().font_semibold().text_color(t.accent).child("COPY"))
            .child(
              div()
                .text_color(t.muted)
                .child(this.terminal ? state : "no terminal here · q"),
            ),
        )
    );
  }
}
