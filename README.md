# 🍍 Pineapple Math March

A voice-controlled times-tables side scroller. A pineapple marches into number goo; say every factor pair (2–12) of the number to break free before the timer runs out — and stay faster than your best average or the masked creeper catches you.

- Static site: `index.html` + ES modules in `src/` (no build step).
- `src/logic.js` — products, factor pairs, speech parser, level pools. Tests: `node test.mjs`.
- `src/game.js` — game loop/rendering. Tunables in `CONFIG` (stuck time, speed, monster rates).
- `src/audio.js` — Web Audio synthesized SFX. `src/speech.js` — Web Speech API wrapper.
- Deploys to Vercel production from `main` only (`vercel.json` disables other branches).
