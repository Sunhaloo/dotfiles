> [!CAUTION]
> This was also written entirely by Claude but I did review it and added some stuff.

# Blocky cursor trail for Ghostty

A cell-sized block that follows the cursor when it jumps, drawn by a custom
Ghostty shader. It works at the shell prompt and in any program running inside
Ghostty.

## How we came up with the idea

1. The starting point was blocky cursor animation in Neovim, as seen in a
   devaslife video.
2. We first tried `smear-cursor.nvim`. It worked, but it was not the look from
   the video.
3. We swapped it for `mini.animate`, which moves a solid block along the path of
   the cursor. We tuned its speed and which movements it animated.
4. The real goal was to have this everywhere in the terminal, not only inside
   Neovim.
5. Ghostty supports custom shaders, so we wrote one that copies the idea, and
   then removed `mini.animate` from Neovim.
6. We tuned it by feel: the speed, a very brief block for `j` and `k`, and
   choppier hops for long up and down jumps.

> [!NOTE]
> The reason that I tried `smear-cursor.nvim` plugin is because the amount of stars that it has on its official GitHub repository compared to the `mini.animate` plugin ( _don't get me wrong I love the creator_! ).

## How it is implemented

### Requirements

- Ghostty (built on 1.4.0)
- No extra compiler or package

### Files

All paths are inside `~/.config/ghostty/`.

| File                       | Purpose                               |
| -------------------------- | ------------------------------------- |
| `config.ghostty`           | Loads the shader, sets a block cursor |
| `shaders/block-trail.glsl` | Draws the block                       |

### The lines in `config.ghostty`

```
# Blocky cursor trail
custom-shader = shaders/block-trail.glsl

# Block cursor, also at the shell prompt ( the shader is designed for it )
cursor-style = block
shell-integration-features = no-cursor
```

### The shader logic

1. Ghostty tells the shader where the cursor is, where it was before, and when
   it last changed.
2. The shader works out how many cells apart the two positions are. Moves
   smaller than `THRESHOLD` are ignored.
3. It picks a duration based on the distance.
4. It picks one cell on the straight line between the positions, based on the
   time passed, and blends it with the cursor colour.
5. Moves of 1 to 3 lines are a special case: one block, one line behind, for a
   very short time.

The real cursor jumps straight to its destination. The block is drawn behind it.

## How to tweak it

Change one value at a time, so you can tell what made the difference.

### In `config.ghostty`

| Setting                      | Current                    | What changing it does                                                         |
| ---------------------------- | -------------------------- | ----------------------------------------------------------------------------- |
| `custom-shader`              | `shaders/block-trail.glsl` | Which shader is loaded. Comment the line out to turn the trail off.           |
| `cursor-style`               | `block`                    | `bar` or `underline` change the real cursor. The shader is built for `block`. |
| `shell-integration-features` | `no-cursor`                | Stops the shell switching to a bar cursor at the prompt. Remove to allow it.  |
| `cursor-color`               | `#797F87`                  | Sets the colour of the cursor, and so of the block.                           |

### In `shaders/block-trail.glsl`

| Value           | Current  | What changing it does                                                  | Try              |
| --------------- | -------- | ---------------------------------------------------------------------- | ---------------- |
| `DURATION`      | `0.165`  | Seconds for a short move. Higher is slower.                            | `0.1` to `0.22`  |
| `LONG_DURATION` | `0.2`    | Seconds for a long move. Keep it at or above `DURATION`.               | `0.18` to `0.3`  |
| `LONG_MOVE`     | `40.0`   | Distance in cells at which a move gets the full `LONG_DURATION`.       | `20.0` to `80.0` |
| `TAIL`          | `1000.0` | How far behind the cursor the block can start. Large means whole path. | `2.0`            |
| `JK_DURATION`   | `0.03`   | Seconds for moves of 1 to 3 lines.                                     | `0.02` to `0.06` |
| `LINE_STEPS`    | `6.0`    | Most positions shown in a long up or down jump. Lower is choppier.     | `4.0` to `10.0`  |
| `THRESHOLD`     | `2.0`    | Smallest move, in cells, that gets a trail.                            | `1.0` to `5.0`   |
| `OPACITY`       | `0.85`   | How solid the block is. Lower shows more of the text under it.         | `0.3` to `1.0`   |

Keep the decimal point, for example `3.0` and not `3`.

The shader only knows how far the cursor moved, not which key was pressed. So
`JK_DURATION` also applies to `2j` or `3k`.

### Going further

**A colour of its own.** Replace the last line of the shader with:

```glsl
fragColor = mix(screen, vec4(0.0, 0.6, 1.0, 1.0), OPACITY);
```

The first three numbers are red, green and blue from 0 to 1.

**A fading block.** Replace the last line with:

```glsl
float fade = 1.0 - age / duration;
fragColor = mix(screen, vec4(iCurrentCursorColor.rgb, 1.0), OPACITY * fade);
```

## Applying changes and fixing problems

- After an edit, press `Ctrl+Shift+,` ( _or open the command palette and type 'reload'_ ) to reload, or restart Ghostty.
- If the trail stops appearing, the shader probably has a typo. Start `ghostty`
  from another terminal to see the error in its log.
- To undo everything, remove the lines listed above from `config.ghostty` and
  delete `shaders/block-trail.glsl`.
