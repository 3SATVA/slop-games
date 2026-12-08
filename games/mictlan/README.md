# MICTLAN — test level v2

Static HTML5 canvas game (plain JS, no build). Open `index.html` directly (works from file://) or serve the folder.

## Controls
| action | keys |
|---|---|
| move | Arrow Left/Right or A/D |
| walk → run | a single press (held) of a direction = **walk_slow** tip-toe; **double-tap** the same direction (2nd press within 280 ms, held) = **run**. Shift = run modifier on desktop. Works for arrows, A/D and the touch ◀ ▶ buttons |
| crawl | Down or S (62 px hitbox; crawl anim when moving, holds a crawl pose when still; can't stand up under a ceiling) |
| low strike | Down/S + strike (J/X/K/click) or ▼ + ATK, also from a crawl: squat-sweep at ground level, slightly ahead, reaches one step down; kills like the normal strike |
| jump | Space, W or Up (hold for full height ≈ 205 px, tap for a hop) |
| sword strike | **Left click on the game** (mouse, or trackpad click/tap; pen too), or J, X or K. Right click does nothing (context menu blocked). Hit window = overhead + chop + impact frames, 370–660 ms; recovery frames cancel into movement |
| start / replay | Enter, or click/tap anywhere on the game (or ATK/JUMP on touch) |

### Phones
- Small screens keep **1 game px = 1 CSS px** (hero ≈ 128 CSS px) and show less of the world instead of shrinking it (844x390 phone → 844x390 view); desktop (≥ 960x540) is unchanged (integer-scaled 960x540).
- First tap requests fullscreen (`requestFullscreen` / `webkitRequestFullscreen`) + `screen.orientation.lock('landscape')`; re-requested on the next tap if fullscreen was exited. Portrait shows a ROTATE TO LANDSCAPE prompt and pauses.
- iPhone Safari has no element fullscreen: use Share → Add to Home Screen (`manifest.webmanifest` display fullscreen + landscape, apple-mobile-web-app-capable, black-translucent status bar, pixel icon).

### Touch (phones/tablets)
Shown automatically on touch devices (`(pointer: coarse)` or the first touch; force with `?touch=1`). Pixel-art, semi-transparent, multi-touch:
- bottom-left: ◀ ▶ d-pad (press = walk, double-tap = run) and ▼ crouch/crawl
- bottom-right: red **ATK** disc with a yellow macuahuitl glyph (strike) and teal ⬆ **JUMP**
Page scroll, pinch/double-tap zoom, text selection and the long-press menu are disabled.

URL flags: `?autostart=1` skips the title, `?demo=1` runs the autopilot (the same virtual keys a player presses).

## Rhythm
All loops (idle stomp, walk_slow, run, crawl, skeleton skank) use the per-frame ms from each `timing_172bpm.json` (1 bar = 1395 ms @ 172 BPM) and are indexed by one global song clock, so every footfall / stomp / nod lands on the same beat grid. Skeletons lunge on their head-nods (beats 1 and 3). Top-right HUD = beat pips (teal = downbeat).

## Files
- `game.js` — everything (physics, AI, gore, house/jaws pixel art drawn in code, pixel font, HUD)
- `assets/` — copied approved PNGs + `manifest.json` / `manifest.js` (anchors, ground rows, timings) + `gore/` chunks cut from the 2-club skeleton sprite
- `tools/prepare_assets.py` — regenerates assets from `/workspace/pixel_cast`
- `tools/test_headless.py` — Playwright test (keyboard checks + full playthrough + screenshots); `--video` records `gameplay.mp4`

## Where it lives
Part of the Slop Games hub (repo `3SATVA/slop-games`): served at https://slop-games.3satva.com/mictlan/ and listed as an ARCADE tile on the home page.
`index.html` has `<base href="/mictlan/">`, like the other static games, so its relative paths (`assets/...`, `game.js`, icons, manifest) resolve under `/mictlan/`.
The old standalone Vercel project `mictlan-test-level` (mictlan-test-level.vercel.app) no longer exists.

## HUD hearts
Codex-style sacrificial heart glyph drawn in code (`buildHearts`): red organ, outlined vessel stubs with white rims, yellow band, white highlight, teal drop; lost heart = black silhouette with red outline. Two heart pickups (same glyph) restore 1 HP.
