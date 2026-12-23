# Understanding my Herdr setup

## The idea

- `herdr-app` is the window. `herdr-core` (`hc`) runs the terminals and agents, which survive closing the window.
- The whole window is files in `~/.config/herdr-app`. Save a file and it applies at once.
- Model: space (tmux session) -> tab (window) -> pane.

## Where to change what

| I want to change                       | Edit                                 | Kind       |
| -------------------------------------- | ------------------------------------ | ---------- |
| Where blocks sit, sizes, gaps, borders | `layouts/<name>.json`                | JSON       |
| A panel, bar, dialog or behaviour      | `mods/<name>/main.js` (+ `mod.json`) | JavaScript |
| A shortcut                             | `keys.json`                          | JSON       |
| A colour scheme                        | `themes/<name>.json`                 | JSON       |
| Fonts, zoom, sounds, scrollbar         | `settings.json`                      | JSON       |

**Layout**: a tree of `row`, `column`, `stack` and `block` nodes. A block shows a mod, a terminal or the active tab.

**Mod**: `main.js` exports a `View` class. `render()` describes the UI; `run("command")` acts on Herdr. `mod.json` says where it appears and what it adds to the command palette. No HTML or CSS.

**Keys**: sections are `global`, `terminal`, `layout:<name>`, `mod:<name>`. The more specific one wins. A value is a command (`tab.new`) or a mod command (`tmux-bar.float-term`).

## What I have

### Layouts

| Layout              | Look                 |
| ------------------- | -------------------- |
| `TMUX-Layout`       | solid                |
| `TMUX-Layout-Glass` | see-through, blurred |

Both: sidebar, panes, bottom bar. `Alt+Shift+g` switches between them.

### Mods

| Mod            | Does                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| `tmux-sidebar` | spaces, agents, git, SSH, CPU/GPU/RAM                                                                |
| `tmux-bar`     | tabs and floating terminals; also pane navigation, rename/close requests, Glass colours (`glass.js`) |
| `tmux-prefix`  | `Ctrl+s` prefix and its key list (`?`)                                                               |
| `tmux-palette` | command palette (`Ctrl+Shift+p`)                                                                     |
| `tmux-dialog`  | rename and close dialogs                                                                             |
| `tmux-keys`    | the key list (`Ctrl+?`)                                                                              |
| `tmux-copy`    | vi copy mode (`prefix [`)                                                                            |
| `tmux-look`    | font switcher (`prefix f`)                                                                           |
| `tmux-startup` | palette -> "Startup Workspace": a space with 5 tabs                                                  |

### Themes

- `DeepSpace`, `DeepSpace Light`: mine, from the Ghostty configs.
- `atom-one-dark`: ships with Herdr.
- Built in: graphite, ink, moss, paper (light).
- New theme: add the file, then an entry in `mods/tmux-bar/glass.js` so Glass follows it.

## Linux, Windows, macOS

- System-specific code is in `lib/platform/windows.js`, `linux.js`, `macos.js`. Mods import `lib/platform.js`, which picks one.
- A mod can only import from its own folder: edit files in `lib/`, then run `sh lib/sync.sh`. Don't edit the copies.
- On Windows the app has no `sh`, `test` or `du`.

## Common changes

- Float terminals (name, folder, program): `mods/tmux-bar/main.js`
- Prefix keys: `GROUPS` in `mods/tmux-prefix/main.js`
- Startup agents and search depth: top of `mods/tmux-startup/main.js`

## Outside this folder

- `~/.config/nvim/lua/config/keymaps.lua` and `lua/plugins/utils.lua`: `Ctrl+h/j/k/l` between nvim splits and panes.

## Not mine

Other layouts and mods, `frame/`, `icons/`, `AGENTS.md` and `*.d.ts` belong to Herdr and get rewritten. To change one, clone it (`herdr-app do mod.clone`).

## Checking a change

```sh
herdr-app status            # errors from files and mods
herdr-app check mods/<name> # test a mod
herdr-app shot shot.png     # screenshot of the window
```

Screen broken: `Ctrl+Alt+Shift+Escape` resets the current layout and keys (old files kept as `*.reset-<time>`).

## More

- `keybindings.md`: every shortcut.
- `design-notes.md`: why things are built this way.
- `AGENTS.md`: Herdr's full manual.
