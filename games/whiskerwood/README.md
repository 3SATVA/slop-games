# Whiskerwood

A low-poly browser game. You are a cat holding a forest clearing against waves of evil cats. Build cover, buy better guns from the peddler, and don't blink when King Bramble shows up.

Built with [Vite](https://vitejs.dev/) and [Three.js](https://threejs.org/). Geometry, textures, and sound are procedural. Nothing is downloaded at runtime.

## Run

```bash
npm install
npm run dev
```

The dev server listens on port **4317**.

```bash
npm run build
npm run preview
```

`npm run build` writes a static site to `dist/`. `npm run check` verifies the wave math without a browser.

## Controls

First person. Click the clearing to capture the mouse. **Esc** releases it.

- **WASD** moves with the view, **Shift** sprint
- **Mouse** looks, **click** shoots from the crosshair
- **R** reload. The gun in your paws kicks and dips
- **1–4** weapons (pistol, SMG, shotgun, rifle)
- **B** build mode. The ghost lands on the ground grid under the crosshair, within reach
- In build mode: **Q / E** rotate, **Z / X** or the mouse wheel to pick an item, **click** to place, **right click** to leave
- **M** mute
- **Enter** or **Esc** leaves the peddler's shop

A red edge flashes when you are hit. A mark on the rim of the view points toward whoever did it.

Bullets fly over wooden pallets. Walls, blocks, turrets, and the forcefield stop them. You can walk and shoot through a forcefield. Evil cats cannot.

## Waves, shop, boss

Enemy **health**, **move speed**, and **damage** all scale every wave, including shooter projectiles and the boss. Speed uses a multiplier cap so late waves stay playable. The formula and every price live in [`src/config.js`](src/config.js):

```text
multiplier = min(1 + (wave - 1) * perWave, cap)
stat       = classBase * multiplier
```

Press **F1** in game to see the live multipliers.

The peddler opens after every 5th wave. King Bramble arrives every 20th wave with a charge, a projectile fan, and a minion summon.

## Debug

| Input | Effect |
| --- | --- |
| `?wave=20` | Start on that wave (1–100). If `coins` is omitted and the wave is above 1, you get a stipend from `debug.stipendPerWave`. |
| `?coins=500` | Starting fish coin. Overrides the stipend. |
| `?god=1` | Invulnerable. |
| `?gun=rifle` | Also own that gun (`pistol`, `smg`, `shotgun`, `rifle`). |
| `?mute=1` | Start silent. |
| `?selftest=1` | Run the automated scenario and print it on screen. |
| **F1** | Scaling, enemy count, fps. |
| **F2** | Skip the current wave. No coin reward. |
| **F3** | Grant debug coins. |
| **F4** | Toggle god mode. |
| **F6** | Spawn one bramble cat in front of you. |
| **F8** | Jump to King Bramble (wave 20, then 40, …). |

`window.__whisker` is the live game, if you want to poke at it from the console.
