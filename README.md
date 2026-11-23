# Spanish Jet ✈️

Sister game to Pineapple Math. A fighter jet flies into English goo; say it in Spanish (out loud, es-MX recognition, or type it – accents optional) to break free. Optional flying octopus (toggle on the start screen, default ON) chases you; if it catches you there's an ink scene.

* `src/curriculum.js` – 1098 items, 29 units, 8 tiers (intermediate → past-tense preview). Line format `english = spanish`; ` / ` alternatives, `[a|b]` required choice, `(a|b)` optional.
* `src/lang.js` – folding + tolerant matcher (accents, punctuation, articles, optional subject pronouns, regional synonyms; still strict on gender, endings, word order).
* `src/learn.js` – adaptive spaced repetition: learned = 2 right in a row, mastered = learned + last 2 fast; reviews at growing intervals, nothing excluded forever; tiers unlock automatically (placement-friendly).
* `src/cloud.js` – keyless stats sync to Supabase RPC `spanish_jet_sync` (table `spanish_jet_stats`). `?nosync` disables.

Tests: `node tests/test.mjs` (unit + simulations), `python3 tests/e2e.py [url]` (Playwright, fake mic/TTS/RPC).
Deploys: production only, git deploys limited to `main` (vercel.json).

Look: tactical HUD reskin. `assets/` holds generated photoreal sprites (sky.jpg, jet.webp, kraken.webp, ~180 KB) and self-hosted OFL fonts (Rajdhani, Share Tech Mono). Fields, effects and HUD are procedural canvas/CSS; sounds are Web Audio synth. Slow devices automatically drop to lighter effects / lower pixel density.

## Difficulty, accents & iPhone speech (Nov 2026)
- **Difficulty selector** on the start screen (remembered): ULTRA EASY (tier 0 starter words) · EASY · MEDIUM (Spanish 1, the original game) · HARD · ULTRA HARD (tiers 9–10: preterite vs imperfect, commands, object pronouns, subjunctive, conditional, perfect). Each opens at its own tier band and keeps unlocking beyond it; per-item stats are shared. MEDIUM keeps the original (cloud-synced) tier/best keys; other difficulties keep their own tier/best locally.
- **iPhone recognition:** iOS keeps the whole session in one never-final result. `Transcript` (src/speech.js) rebuilds from result 0 and only matches words heard since the current target appeared.
- **Accent tolerance:** heard words snap to the item's own words by sound (length-scaled edit distance, English spellings like "Grassy ass", "and ojada"), but the grammatical ending, stem changes and articles must still be right.
- **Fill-in:** words already heard for a target stay filled; say only the missing word(s), in any order.
- **Debug:** add `?debug=1` to the URL to see raw recogniser text and every match decision.

## Nov 23 2026: wider difficulty spread + iPhone detection
- Each difficulty has its own staged pool (src/learn.js `DIFFS`/`diffPool`): ULTRA EASY = single 1–3 syllable words, core first (vaca, perro, agua, rojo, dos); EASY = longer words then 2–3 word phrases; MEDIUM = tiers 1–6 minus the ULTRA EASY words; HARD = sentences only (tiers 4–8); ULTRA HARD = tiers 8–10. Reviews stay inside the pool. Easy levels open stages slowly (70%/60% learned, no placement shortcut).
- Leniency by difficulty (`checkAnswer(item, text, prior, lenient)`): 2 = EASY/ULTRA EASY (article, gender/endings, similar sounds forgiven), 1 = MEDIUM (article, o/a endings, stem slips forgiven), 0 = HARD/ULTRA HARD (grammar checked). English-looking transcripts get at least MEDIUM leniency.
- iPhone: `continuous=false` single-utterance sessions re-armed ~60 ms after each end (`?single=1` forces this mode elsewhere for testing); es-MX ↔ es-US alternates when results look English; big "HEARD ›" line in the target panel.
