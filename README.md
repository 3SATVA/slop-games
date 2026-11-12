# Bolt Hull

A fast arcade tank prototype. The hull handles like a rocket car — jump, boost, drift, and bounce — while the turret tracks the cursor and fires shells that actually travel.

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
| Mouse | Aim. The reticle sits on the cursor, and the turret tracks that point. The camera stays behind the hull. |
| Left click | Fire. Shells have travel time, drop, splash, and knockback. |
| Space | Jump. |
| Shift | Boost. A short burst. The meter drains quickly and refills slowly. |
| Q / E | Roll while airborne. Landing self-rights the hull. |
| R | Reset to the start line. |
| Esc | Pause. |

Click **Enter arena** to start. The cursor stays free. Esc pauses.

On a phone, the left thumb is a stick. Tap or hold the right side to aim and fire at that spot; a drag moves the reticle and a held finger keeps shooting on the reload timer. Jump, Boost, and airborne roll buttons sit on the right; Reset and Pause are in the corner. Landscape is required: portrait pauses under a full-screen rotate prompt and play resumes when the phone is sideways.

## Arena

The walled pad is 720 by 720 meters, on a 1024 meter ground plane. Launch ramps, bounce walls, crates, and target dummies are spread across it. Static posts and two slow patrol tanks take splash damage, die, and respawn after a few seconds.
