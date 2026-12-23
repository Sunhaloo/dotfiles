# Keybindings: tmux -> Herdr

`prefix` = `Ctrl+s`. `—` = no equivalent.
Prefix column: our mod `mods/tmux-prefix/` (edit keys in `GROUPS` in its `main.js`).
tmux column: your `tmux.conf` plus tmux defaults.

## Navigation (panes + nvim splits)

| Action                     | tmux                               | Herdr                     | Herdr prefix               |
| -------------------------- | ---------------------------------- | ------------------------- | -------------------------- |
| Left / down / up / right   | `Ctrl+h/j/k/l` or `prefix h/j/k/l` | `Ctrl+h/j/k/l`            | `prefix h/j/k/l` or arrows |
| Last pane                  | `Ctrl+\`                           | `Ctrl+\`                  | `prefix ;`                 |
| Left / right (alternative) | —                                  | `Alt+←/→`                 | —                          |
| Clear screen               | `prefix Ctrl+l`                    | `Ctrl+l` (lone pane only) | `prefix Ctrl+l`            |

## Splits and panes

| Action      | tmux                 | Herdr                     | Herdr prefix         |
| ----------- | -------------------- | ------------------------- | -------------------- |
| Split right | `prefix %`           | `Alt+v` or `Ctrl+Shift+o` | `prefix %`           |
| Split down  | `prefix "`           | `Alt+s` or `Ctrl+Shift+e` | `prefix "`           |
| Resize      | `prefix Ctrl+arrows` | `Ctrl+Alt+h/j/k/l`        | `prefix Ctrl+arrows` |
| Swap        | `prefix {` / `}`     | `Ctrl+Alt+Shift+h/j/k/l`  | `prefix {` / `}`     |
| Zoom        | `prefix z`           | `Alt+z` or `Ctrl+Shift+z` | `prefix z`           |
| Close       | `prefix x`           | `Alt+x` or `Ctrl+Shift+x` | `prefix x`           |

## Tabs (tmux windows)

| Action    | tmux         | Herdr                                      | Herdr prefix            |
| --------- | ------------ | ------------------------------------------ | ----------------------- |
| New       | `prefix c`   | `Alt+n` or `Ctrl+Shift+t`                  | `prefix c`              |
| Go to 1–9 | `Alt+1..9`   | `Alt+1..9`                                 | `prefix 1..9`, `0` = 10 |
| Next      | `prefix n`   | `Alt+]`, `Ctrl+Tab` or `Ctrl+PageDown`     | `prefix n`              |
| Previous  | `prefix p`   | `Alt+[`, `Ctrl+Shift+Tab` or `Ctrl+PageUp` | `prefix p`              |
| Last used | `prefix Tab` | ``Alt+` ``                                 | `prefix Tab`            |
| Rename    | `prefix ,`   | `Alt+r` or `F2`                            | `prefix ,`              |
| Close     | `prefix &`   | `Alt+Shift+x` or `Ctrl+Shift+w`            | `prefix &`              |

## Spaces (tmux sessions)

| Action    | tmux                    | Herdr                                  | Herdr prefix            |
| --------- | ----------------------- | -------------------------------------- | ----------------------- |
| New       | `tmux new -s name`      | `Ctrl+Shift+n`                         | `prefix C`              |
| Go to 1–9 | —                       | `Ctrl+1..9`                            | —                       |
| Previous  | `prefix (`              | `Alt+Shift+↑` or `Ctrl+Shift+PageUp`   | `prefix (`              |
| Next      | `prefix )`              | `Alt+Shift+↓` or `Ctrl+Shift+PageDown` | `prefix )`              |
| Picker    | `prefix s` / `prefix w` | `Alt+w` or `Ctrl+Shift+k`              | `prefix s` / `prefix w` |
| Rename    | `prefix $`              | `Alt+Shift+r` or `Shift+F2`            | `prefix $`              |

## Floating terminals (tmux popups)

Same key closes. Opening one closes the other.

| Action            | tmux                | Herdr   | Herdr prefix    |
| ----------------- | ------------------- | ------- | --------------- |
| Shell             | `prefix Ctrl+t`     | `Alt+t` | `prefix Ctrl+t` |
| Obsidian vault    | `prefix Ctrl+o`     | `Alt+o` | `prefix Ctrl+o` |
| lazygit (new tab) | `prefix g` (window) | `Alt+g` | `prefix g`      |
| `~/.config` shell | `prefix Ctrl+c`     | —       | —               |
| Python            | `prefix Ctrl+p`     | —       | —               |
| yazi              | `prefix y` (window) | —       | —               |

## Copy, paste, search

| Action            | tmux                 | Herdr                                           | Herdr prefix         |
| ----------------- | -------------------- | ----------------------------------------------- | -------------------- |
| Copy              | `prefix [`, `v`, `y` | mouse select, or `Ctrl+Shift+c` / `Ctrl+Insert` | `prefix [`, `v`, `y` |
| Paste             | `prefix ]`           | `Ctrl+Shift+v` / `Shift+Insert`                 | —                    |
| Paste image       | —                    | `Ctrl+v`                                        | —                    |
| Search scrollback | `prefix [`, `/`      | `Ctrl+Shift+f`                                  | —                    |

Copy mode (`prefix [`): `h j k l`, `w b e`, `0 ^ $`, `gg G`, `Ctrl+u/d`, mouse wheel (scroll), `v` / `V`, `o`, `y` / `Y`, `/ ?`, `n N`, `q`.

## Layout and app (Herdr)

| Action                | tmux                       | Herdr                          | Herdr prefix |
| --------------------- | -------------------------- | ------------------------------ | ------------ |
| Command palette       | `prefix :`                 | `Ctrl+Shift+p`                 | `prefix :`   |
| Toggle sidebar        | — (`prefix b`: status bar) | `Ctrl+Shift+b`                 | `prefix b`   |
| Glass ⇄ solid         | —                          | `Alt+Shift+g`                  | `prefix G`   |
| Cycle all layouts     | —                          | `Ctrl+Shift+l`                 | —            |
| Keys help             | `prefix ?`                 | `Ctrl+?`                       | `prefix ?`   |
| Settings              | —                          | `Ctrl+,`                       | —            |
| Zoom in / out / reset | —                          | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | —            |
| Reload config         | `prefix r`                 | automatic                      | —            |
| Reset keys + layout   | —                          | `Ctrl+Alt+Shift+Escape`        | —            |

## Agents (Herdr)

| Action                | tmux | Herdr             | Herdr prefix            |
| --------------------- | ---- | ----------------- | ----------------------- |
| Previous / next agent | —    | `Alt+↑` / `Alt+↓` | `prefix A` / `prefix a` |

## Shell editing

| Action            | tmux        | Herdr            | Herdr prefix |
| ----------------- | ----------- | ---------------- | ------------ |
| Word left / right | shell's own | `Ctrl+←/→`       | —            |
| Delete word       | shell's own | `Ctrl+Backspace` | —            |

## Notes

- `Ctrl+h/j/k/l`, `Ctrl+\`, `Alt+Shift+g`: TMUX layouts only.
- nvim, vim, fzf, floaters and lone panes receive `Ctrl+h/j/k/l` themselves.
- Don't bind `Alt+Shift+C/H/L/N/P/S/V/W`: Hyprland takes them.
- Edit keys in `keys.json`; update this file too.
- Prefix: `Ctrl+s Ctrl+s` sends a real `Ctrl+s`; `?` toggles the key list (which-key style), `⌫` hides, `Esc` cancels.
- Focus, resize and space switching repeat for 500ms without prefix.
- `prefix d` minimizes the window (terminals keep running).
