# SLOP GAMES

Twelve browser games on one static site. The home page is a tile grid. Each game is served at `/<slug>/`.

```bash
npm run build
```

The build writes a single folder, `dist/`: the home page at the root and each game under `dist/<slug>/`. `vercel.json` points Vercel at that folder and rewrites `/:slug` to the game's `index.html`.

| Path | Game |
|---|---|
| `/pineapple-math/` | Pineapple Math |
| `/spanish-jet/` | Spanish Jet |
| `/tank-builder/` | Tank Builder |
| `/space-game/` | Space Game |
| `/tiny-tank-colony/` | Tiny Tank Colony |
| `/billy-bash/` | Billy Bash |
| `/derby-dash/` | Derby Dash |
| `/planet-factory/` | Planet Factory |
| `/bolt-hull/` | Bolt Hull |
| `/whiskerwood/` | Whiskerwood |
| `/merchant-road/` | Merchant Road |
| `/mictlan/` | Mictlan |
