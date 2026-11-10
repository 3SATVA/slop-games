# Bolt Hull

A fast arcade tank prototype. The hull handles like a rocket car — jump, boost, drift, and bounce — while the turret tracks a third-person crosshair and fires shells that actually travel.

The player tank is the Blender FBX in `public/assets/tank.fbx`. It is five separate meshes (hull, lower hull, tracks, turret, barrel) with no parent hierarchy, so the game splits the turret and barrel at load time and aims them independently.

## Run

```bash
npm install
npm run dev
```

The dev server listens on [http://127.0.0.1:47321](http://127.0.0.1:47321).

```bash
npm run build
```

`npm run build` typechecks and writes a static site to `dist/`. Preview it with `npm run preview`.

## Controls

| Input | Action |
| --- | --- |
| W / S | Throttle forward and back. In the air, pitch the nose (S pulls up). |
| A / D | Turn the hull. Speed carries, so a hard turn slides. |
| Mouse | Orbit the camera. The turret and barrel track the crosshair. |
| Left click | Fire. Shells have travel time, drop, splash, and knockback. |
| Space | Jump. |
| Shift | Boost. Drains the meter, recharges after a short delay. |
| Q / E | Roll while airborne. Landing self-rights the hull. |
| C | Recenter the camera behind the hull. |
| R | Reset to the start line. |
| Arrow keys | Aim when the pointer is not locked. Right-drag does the same. |

Click **Enter arena** to capture the mouse. Esc pauses.

## Arena

Flat test pad, grid ground, launch ramps, bounce walls, crates, and target dummies. Static posts and two slow patrol tanks take splash damage, die, and respawn after a few seconds.
