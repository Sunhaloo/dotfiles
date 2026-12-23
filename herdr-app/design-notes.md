# Herdr layout design notes

## Goal

Move from tmux to Herdr, and design a new layout for it. The visual design comes from
Claude Design in the browser: its mockup images get dropped into this folder and I build
the layout, mods and spacing to match.

- Working layout name: **Terminal ( TMUX )** -> `layouts/TMUX-Layout.json`
- It is an **empty blank layout** for now: one block showing the active tab, nothing else.
- Still to do after the design is in: keybindings, a script that starts a space with 5 tabs
  and the split layout on tab 5 (left full-height, right column split top/bottom, as in
  `~/.config/tmux/scripts/tmux_startup.sh`), then theming.

## tmux -> Herdr

| tmux              | Herdr                                    |
| ----------------- | ---------------------------------------- |
| server            | `hc` (herdr-core), keeps terminals alive |
| session           | space                                    |
| window            | tab                                      |
| pane              | pane                                     |
| status bar, theme | part of the layout                       |

## What exists

- `layouts/blank.json` (since removed), my working layout: sidebar + numbered tab bar + rounded, bordered
  panes. Padding 4, gaps 8, pane radius 10, `terminal_padding [0, 0]`, UI font Iosevka Extended.
- `layouts/TMUX-Layout.json`: the empty one above.
- `mods/numbered-tabs/`, `mods/spaces-sidebar/`: older mods, since deleted.

## Things learned

- `terminal_padding` must be an array `[vertical, horizontal]`. A bare `0` is invalid and
  makes Herdr drop the whole layout. Always check `herdr-app status` -> `errors` after an edit.
- `cx.notify()` must not run inside `render` (error: "view cannot be re-rendered").
- **Transparency is our chosen route** (no background images). `window_blur: true` alone is not enough. The theme paints solid
  `background`, `canvas` and `chrome`, so override all three to `#00000000` in the layout's
  `colors`, and lower `terminal_opacity`. Verified with `herdr-app shot`: pixel alpha went
  255 -> 112. Hyprland blur is enabled in `hyprland.lua` but I haven't confirmed it looks right.
  I reverted it on `TMUX-Layout`; the recipe is here to reuse.
- The Herdr window class on Hyprland is `herdr-app`.

## herdr-glass (`~/GitHub/herdr-glass`, noah4520, v0.1.1 on herdr-app 0.1.18)

A shared frosted-glass layout. Worth borrowing from:

- **The "glass" is mostly a picture** (cards over `mods/herdr-glass-bg/presets/*.jpg`).
  **Decision: we don't want images.** We use real transparency instead: the compositor
  (Hyprland) blurs what is actually behind the window. See the transparency recipe in
  "Things learned". We borrow herdr-glass's spacing, colors and ideas, never its pictures.
- **One spacing system:** 10px around and between cards, 16px card radius, pills 8px from the
  card edge with 8px radius, text 16px in. A good rule for our own design.
- **Layout root tricks:** `colors` with `canvas`/`chrome`/`background` transparent,
  `terminal_opacity: 0` with the pane frame painting the dark (`#21252bd9`), faint borders
  (`#ffffff14`, focused `#ffffff2e`), `titlebar: none`.
- **Own theme file** `themes/herdr-glass.json` (neutral dark, Tomorrow Night ANSI palette).
- **Appearance dialog** (`herdr-glass-bg`): a mod that edits the layout file itself with
  `readTextFile`/`writeTextFile` to switch glass level (alpha presets) and Glass vs Herdr
  components. Reusable idea for us: a "glass level" switch (alpha presets) without the
  picker. Its background-image part is skipped.
- **Agents grouped by space**, with fold chevrons; toasts with a colour bar by level.
- **Mods are `mod.clone` copies** of Herdr's own, each starting with a comment of what
  changed. Cost: they don't follow Herdr updates.
- **Gotchas it documents:** an opaque `colors.background` makes pane headers poke out of
  rounded frames; `terminal_opacity` above 0 shows square corners; Herdr caches images by
  path (rename a changed picture); `gradient` takes only two stops; tooltips use the theme
  `surface` color; the command palette can only be restyled via theme colors.
- **Packaging:** `scripts/install.sh` (rsync, refuses to overwrite, runs `herdr-app check`),
  a `RECIPE.md` brief, a `CHANGELOG.md`. Tested on macOS only. Not installed here.

## Floating terminals (tmux `display-popup`)

Possible. Herdr has no built-in floating-terminal command, so it takes a small mod.

- A mod opens a window with `openOverlay({ kind: "window", layout: ... })`. A window can hold
  a terminal block (`{ "terminal": "t7" }`), so it can be a real shell.
- `terminal.open` only places terminals in a tab or split (`tab`, `right`, `down`). A floating
  one is started with `hc run` or `exec`, then shown in a window.
- The tmux popups to replace (`C-t`, `C-p`, `C-o`, `C-c` after the prefix):

  | tmux                       | Herdr                                                         |
  | -------------------------- | ------------------------------------------------------------- |
  | `C-t` shell in current dir | window, shell in the focused pane's folder (`panes()[i].cwd`) |
  | `C-p` python               | window running `python`                                       |
  | `C-o` obsidian vault       | window, shell in `~/GitHub/obsidian/`                         |
  | `C-c` `~/.config/`         | window, shell in `~/.config/`                                 |

- Plan: one mod, "floaters", with four palette entries and four keys (proposed
  `alt-t`, `alt-p`, `alt-o`, `alt-c`; Herdr has no prefix key). The key again closes the window.
- Better than tmux: the terminal can stay alive while hidden, so reopening brings back the
  same Python session or shell.
- Catches: a terminal started without `herdr.space` labels stays out of the sidebar, tabs and
  agents list (wanted here). Closing needs cleanup so no terminal is orphaned. Window size is
  in px, so 95% of the screen means computing it from the window size (not yet checked
  whether Herdr exposes that).
- Status: not built yet. Do it together with the keybindings.

## Wanted: toggle the glass look on and off

We want to switch the glassy, translucent look on and off. Not built yet; decide when the
design is in.

- **Two layouts + a key** (simplest, recommended first): a solid layout and a glass layout,
  with a key calling `layout.switch`. Downside: two files to keep in sync.
- **Toggle mod:** a mod flips `window_blur` and the transparent `colors` overrides in the
  layout file with `readTextFile`/`writeTextFile` (as herdr-glass's Appearance dialog does);
  Herdr reloads live. One source of truth, and it could offer several levels (clear, medium,
  solid). Downside: more code, and it rewrites the layout file on every toggle.
- **Layout option** (Settings > Look switch): probably not enough on its own. Option patches
  can change backgrounds and `terminal_opacity` but, per the docs, not `window_blur` or the
  theme `colors` overrides.
- Applies to `TMUX-Layout` once the real design exists.

## Implemented (Terminal ( TMUX ) design)

- `layouts/TMUX-Layout.json`: sidebar (block `sidebar`, `ctrl-shift-b` toggles) + work column
  (panes, then a 30px bottom bar). `layouts/TMUX-Layout-Glass.json`: same tree, plain
  translucent (no tint): transparent window/canvas/chrome colors, `window_blur`, faint black
  cards. Switch with `ctrl-shift-l` (cycles all layouts).
- `mods/tmux-sidebar/`: Spaces (name + tab count), Agents, Git (staged/modified/untracked groups,
  collapsible, +/- per file), SSH (outgoing from `ps`, incoming from `ss`, plus Herdr machines
  marked `(herdr)`), repo size, CPU/GPU/RAM.
  GPU: NVIDIA via `nvidia-smi`, AMD via `gpu_busy_percent`, Intel iGPU via RC6 residency
  (share of time awake; btop needs `cap_perfmon` for the exact counters), hidden if none.
- `mods/tmux-bar/`: bottom bar with named tabs + floating terminals (term, obsidian, lazygit).
  They are started with `hc run --bg --keep` and shown in a window; they stay alive while hidden.
  Provisional keys in `keys.json`: `alt-t`, `alt-o`, `alt-g` (revisit in the keybindings session).

## Floating terminals: the focus problem and the fix

Problem: opening a floating terminal showed the error `pane.focus failed: no such pane`, and
the cursor was not in the terminal.

Cause: `pane.focus` only targets real panes and terminal blocks of the main layout. A floating
`kind: "window"` has neither. I tested `pane.focus` with the terminal address, the block id and
the layout id: none moved the keyboard (checked with `focused().terminal`).

How I found the fix: a throwaway test mod that opened an overlay itself and logged
`focused()` before and after. Results:

- `kind: "window"` with a terminal block: no keyboard focus; the user must click it.
- `terminal.peek`: focus moves at once, but its look is fixed (header with name, `keep`, `x`) and
  cannot be restyled; it is not a layout option.
- `kind: "dialog"` with `frame: "none"` and a `layout` holding a terminal block: focus moves at
  once, and the layout nodes carry our own `background`, `border` and `radius`. This is the fix.

Final approach (`mods/tmux-bar/main.js`):

- The terminal is a plain core terminal started with `hc run --json --bg --keep --no-parent
--name <term|obsidian|lazygit>`. Unlabeled, so it stays out of tabs and the sidebar. It keeps
  running while the dialog is closed. It is found again by name (survives a mod reload).
- `--bg` returns before the app knows the terminal, so wait until `terminals()` lists it.
- Shown with `openOverlay({ kind: "dialog", frame: "none", width: 0.8, height: 0.8, layout })`
  where the layout is a column (`background: "surface"`, `radius: 10`, accent border) holding
  `{ terminal: address }`.
- "Open" is `focused()?.terminal === address`. The same key or button calls `closeOverlay`; a
  click outside also closes it. Esc goes to the terminal (vim, lazygit).
- Known difference from the mockups: a dialog dims the window behind it.

Other lessons:

- `run()` returns null at once; errors show up later as toasts, not as exceptions.
- `herdr-app do mod.open` toggles a mod overlay; a test mod's overlay can stay open after the mod
  is deleted. Close it with `herdr-app do overlay.close`.
- Testing without a keyboard: a temporary mod opened with `mod.open`, writing a log file under
  `data/` (not inside the mod folder, which would reload it).

## Later changes

### Layouts

- `blank` removed. Layouts are now `TMUX-Layout` (solid) and `TMUX-Layout-Glass`
  (files `layouts/TMUX-Layout.json`, `layouts/TMUX-Layout-Glass.json`; root `title` is
  "TMUX Layout" / "TMUX Layout Glass").
- Names: the palette and `layout.switch` use the file name. A file name with spaces is silently
  ignored (switch reports ok, nothing changes), so the file names use hyphens.
- Glass opacity (black, over the compositor blur): window background/canvas/chrome 55% (`#0000008c`);
  panes, sidebar, bottom bar, floating dialog (`surface`) 70% (`#000000b3`); `raised` `#ffffff2b`.
  Window is less opaque than every component; components are equal. Stacked alphas make the
  components ~87% in effect. Sidebar is one panel with the surface fill; the cards and rows inside
  have no fill of their own (else alphas pile up). Only the selected row gets `raised`.

### Floating terminals

- Opening one closes any other that is up (the shell keeps running; reopening finds it by name).

### lazygit squares

- Herdr reports itself as Ghostty, so lazygit's `commitGraphStyle: auto` picks "detailed", which
  uses private-use glyphs (U+F5F7, U+F5FB) Herdr does not draw. Fixed in
  `~/.config/lazygit/config.yml`: `gui.commitGraphStyle: classic`.

### Command palette (`mods/tmux-palette`)

- Built from the mockup `design-images/Herdr New - Command Palette.png`. It is a copy of the shipped
  `frame/palette/main.js` (which is rewritten on every start and cannot be styled), restyled. Search,
  ranking, Enter/arrows and mods' `palette` entries work as in the original. New built-in commands
  from future Herdr updates will not appear in the copy.
- Opened by `ctrl-shift-p` -> `tmux-bar.palette` (the bar mod calls
  `openOverlay({mod:"tmux-palette", kind:"dialog", frame:"none", width:620, height:470})`).
  `frame:"none"` is needed, otherwise Herdr draws its own box around it. The original
  `app.palette` still exists if you want to bind it back.
- Look: frameless rounded box, accent border; search row with green `❯`, placeholder, `esc`; each group
  is a bordered card (title + divider, 28px rows); rows placed absolutely so scrolling stays exact.
  Selected row: `hover` color (darker than the key pill). Shortcuts: one `raised` grey pill behind
  all keys, `Ctrl + Shift + T` (words, not symbols; macOS keeps symbols).
- Iteration lessons: "border at the back" meant a grey fill behind the whole shortcut, not borders;
  `t.border` is what the sidebar cards use.
- "Recent" card shows only after commands have been run.
- Glass: the palette uses the layout's `surface` (70% black), so it is translucent there too and its
  borders/pill follow the glass colors. The selected row uses a fixed `#ffffff17` when the layout name
  ends in "Glass" (the theme `hover` is too faint on translucent black).

## Keybindings (done 2026-12-23)

- ctrl-h/j/k/l, ctrl-\ -> `tmux-bar.nav-*` (TMUX layouts only): sends the key to nvim/vim/fzf, floating terminals and lone panes, else `pane.go`.
- nvim: inside Herdr (`HC_SCOPE` set, no `TMUX`) `config/keymaps.lua` moves splits and calls `herdr-app do pane.go:*` at the edge.
- Alt+Shift+C/H/L/N/P/S/V/W are taken by Hyprland: don't bind them.
- Backup: `data/backup/`.

## Prefix (mods/tmux-prefix)

- Own mod, `ctrl-s`. Keys in `GROUPS`. Test without keyboard: `herdr-app do mod.open --name tmux-prefix`, then `herdr-app do tmux-prefix.key-<k>`.
- Floaters: it sets shared `tmux-prefix.from` so `tmux-bar` can still toggle them closed.

## Startup workspace (mods/tmux-startup)

- Palette -> "Startup Workspace". Name, fuzzy folder finder (`fd`), start apps? (nvim tab 1, agent tab 4), 5 tabs, tab 5 split, sidebar hidden.
- Settings at the top of `main.js`. Drive without keyboard: `herdr-app do tmux-startup.dir-<path>`, `.name-<n>`, `.key-enter|y|n`.

## Dialogs, toast, scrollbar

- `mods/tmux-dialog`: rename / close dialogs, via `tmux-bar.ask-rename-tab|rename-space|close-tab|close-space` (keys, prefix, palette).
- Shipped dialogs and toasts follow the theme (see Themes). The muted `solid` button color now applies only with the `tmux-dark` theme. Scrollbars off in `settings.json`. Backup: `data/backup/`.

## Themes (implementation)

**Problem:** a layout's `colors` beat every theme. Both TMUX layouts hardcoded them, so picking a
theme did nothing. Paper also needs light mode, which picking it did not turn on.

**Solid (`TMUX-Layout`)**

- `colors` removed. Root `background` is `canvas`, pane `background` is `surface`, so both follow
  the theme.
- The old look is now `themes/tmux-dark.json` (graphite ANSI palette). Layout theme:
  `{ "light": "paper", "dark": "tmux-dark" }`.

**Glass (`TMUX-Layout-Glass`)**

- A layout can only hold fixed hex, so see-through colors are generated per theme.
- `mods/tmux-bar/glass.js`: table of theme -> `background`, `canvas`, `chrome`, `surface`,
  `popover`. Alpha: background `00`, canvas/chrome `8c`, surface/popover `b3`.
- `tmux-bar` `glass()` checks every 700ms (only on a layout whose title ends in "Glass") and
  rewrites the layout's `colors` when the theme or light/dark changes.
- All other colors (accent, border, text, buttons) come from the theme itself.

**Light / dark**

- Palette theme pick sets `appearance` in `settings.json` (paper = light, others = dark). It then
  no longer follows the system.
- Picking Paper in Settings also needs appearance set to light there.
- Prefix key list borders and the palette's selected row have light variants.

**Adding a theme:** drop it in `themes/`, then add its entry to `glass.js`
(covered now: graphite, ink, moss, paper, atom-one-dark, tmux-dark).

**Backup:** `data/backup/`.

- `mods/tmux-keys`: palette-styled key list, replaces Herdr's `help` in the TMUX layouts (`Ctrl+?`, palette -> Keys).
- `mods/tmux-copy`: vi copy mode. The cursor is a one-cell selection. It copies with `wl-copy`, because `terminal.copy` did nothing while its popup held the keyboard.
- `tmux-dark` removed. `themes/DeepSpace*.json` replace it (solid uses both, by light/dark).
- `mods/tmux-look`: font switcher (`prefix f`, palette -> "Switcher: Font"), opened through `tmux-bar.switch-font`. Sets terminal and UI font. Themes are picked from the palette. TMUX layouts no longer set `ui_font`.
- Font switcher also sets `font_size` (− / +, PageUp/PageDown).
- Glass `popover` is `f5` (96%) so Settings stays readable; set in `mods/tmux-bar/glass.js`.
- Git panel: watches the local repo (slow 60 s poll as backup; 5 s if it cannot watch). Git runs with `--no-optional-locks` so it does not trigger its own watch.
- Windows stats/SSH: one long-running PowerShell writes `.sidebar-stats`; it quits when `.sidebar-alive` stops being touched.
