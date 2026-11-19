# Spanish Jet ✈️

Sister game to Pineapple Math. A fighter jet flies into English goo; say it in Spanish (out loud, es-MX recognition, or type it – accents optional) to break free. Optional flying octopus (toggle on the start screen, default ON) chases you; if it catches you there's an ink scene.

* `src/curriculum.js` – 1098 items, 29 units, 8 tiers (intermediate → past-tense preview). Line format `english = spanish`; ` / ` alternatives, `[a|b]` required choice, `(a|b)` optional.
* `src/lang.js` – folding + tolerant matcher (accents, punctuation, articles, optional subject pronouns, regional synonyms; still strict on gender, endings, word order).
* `src/learn.js` – adaptive spaced repetition: learned = 2 right in a row, mastered = learned + last 2 fast; reviews at growing intervals, nothing excluded forever; tiers unlock automatically (placement-friendly).
* `src/cloud.js` – keyless stats sync to Supabase RPC `spanish_jet_sync` (table `spanish_jet_stats`). `?nosync` disables.

Tests: `node tests/test.mjs` (unit + simulations), `python3 tests/e2e.py [url]` (Playwright, fake mic/TTS/RPC).
Deploys: production only, git deploys limited to `main` (vercel.json).

Look: tactical HUD reskin. `assets/` holds generated photoreal sprites (sky.jpg, jet.webp, kraken.webp, ~180 KB) and self-hosted OFL fonts (Rajdhani, Share Tech Mono). Fields, effects and HUD are procedural canvas/CSS; sounds are Web Audio synth. Slow devices automatically drop to lighter effects / lower pixel density.
