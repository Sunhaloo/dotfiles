// #WARNING: read the `block-trail.md` file for more information.
// this shader file was completely written ( _vibe-coded_ ) by Claude and I think it did a pretty good job.
// Nevertheless, proceed at your own risk if you want to you this shader. Additionally, I don't really understand `.glsl` file as I am not into graphics programming.
// Hence, I don't really know if everything is "alright" in this shader file

// INFO: This is the first ever thing that I have vibe-coded in my entire life ( 10, Thursday December 10 2026 @15:51:24 ).

// Blocky cursor trail:
// one cell-sized block follows the cursor through the last few cells of its
// move, one cell at a time.

// Time of a short animation, in seconds
const float DURATION = 0.165;
// Time of a long one, reached at LONG_MOVE cells and above
const float LONG_DURATION = 0.2;
const float LONG_MOVE = 40.0;
// How many cells behind the cursor the block can appear. A large value makes
// it travel the whole path, like mini.animate. 2.0 keeps it close to the cursor
const float TAIL = 1000.0;
// Time for j and k ( moves of 1 to 3 lines ), in seconds. 20j and 20k are not
// affected
const float JK_DURATION = 0.03;
// Most positions the block shows in an up or down jump ( Ctrl+D, 20j ).
// Fewer is choppier, more is smoother
const float LINE_STEPS = 6.0;
// Moves smaller than this many cells get no trail
const float THRESHOLD = 2.0;
// 0 = invisible, 1 = solid block
const float OPACITY = 0.85;

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec4 screen = texture(iChannel0, fragCoord / iResolution.xy);
    fragColor = screen;

    // Seconds since the cursor last changed
    float age = iTime - iTimeCursorChange;
    if (age < 0.0 || age >= max(DURATION, LONG_DURATION)) return;

    // Cursor rectangles: .xy is the top-left corner (y points up),
    // .zw is the width and height
    vec4 src = iPreviousCursor;
    vec4 dst = iCurrentCursor;
    vec2 cell = dst.zw;
    if (cell.x <= 0.0 || cell.y <= 0.0) return;
    // A bar cursor is much thinner than a cell, so estimate the cell width
    if (cell.x < cell.y * 0.25) cell.x = cell.y * 0.5;

    // Distance of the move in whole cells
    vec2 move = floor((dst.xy - src.xy) / cell + 0.5);
    float steps = max(abs(move.x), abs(move.y));
    if (steps < THRESHOLD) return;

    // Longer moves get more time, so they do not look instant
    float duration = mix(DURATION, LONG_DURATION, clamp(steps / LONG_MOVE, 0.0, 1.0));
    bool short_line_move = move.y != 0.0 && abs(move.y) <= 3.0;
    if (short_line_move) duration = JK_DURATION;
    if (age >= duration) return;

    // The cell the block is on right now, counted from the start of the move.
    // It visits at most the last TAIL cells before the destination, which is left
    // to the real cursor.
    float hops = short_line_move ? 1.0 : min(steps, TAIL);
    float shown = move.y != 0.0 ? min(hops, LINE_STEPS) : hops;
    float progress = floor(age / duration * shown) / shown;
    float step_index = steps - hops + floor(progress * hops);
    // Measured back from the destination, so it can never land past the cursor
    vec2 offset = floor((src.xy - dst.xy) / cell * (1.0 - step_index / steps) + 0.5);
    // Bottom-left corner of the block
    vec2 corner = dst.xy - vec2(0.0, cell.y) + offset * cell;

    if (any(lessThan(fragCoord, corner)) || any(greaterThanEqual(fragCoord, corner + cell))) return;
    fragColor = mix(screen, vec4(iCurrentCursorColor.rgb, 1.0), OPACITY);
}
