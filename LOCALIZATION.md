# Local Commander · English localization

## Build both languages

Run `npm ci` once from the project root with Node.js 26 and npm. After each edit, run `npm run build`.
`tools/build.mjs` bundles the simulation worker once and embeds it in both games.
English uses `index.html` and `battle.en.js`. The build copies the English page to `en.html` for existing links, and generates the Russian `ru.html` page with `battle.js`. Both versions support direct replay links such as `#line` or `#wall`.
Edit the sources. Rebuilding replaces the generated files.

## Add a phrase

- Write the Russian source text and add an exact Russian key with an English value.
- Use `uiText` in `src/lexicon-ui.ts` for menus, controls, briefings and replay panels.
- Use `simText` in `src/lexicon-sim.ts` for worker reports, archived events, diagnostics and shared terms.
- The English build applies both dictionaries to source text, longest match first. Prefer complete phrases. For dynamic text, translate the fixed parts around the values and check the assembled sentence.
- The build flags Cyrillic left in translated modules. It skips `sim.ts`, `worker.ts`, `locale.ts` and `english.ts`. Check worker messages separately.
- English imports of `locale.ts` resolve to `english.ts`. Keep language-specific grammar helpers in these two modules.

## Preserve plans and replays

Keep signal IDs (`T1`–`T4`, `B1`–`B3`), action keys, unit IDs, relay indices and `defaultCalls` unchanged.
Use `callName()` for player labels and `caption()` for event text. Preserve custom names verbatim, including ` · ` inside a name.
Keep worker events in their original format. Translate reports for display with `report()`, which uses only `simText` in English.
Retain older keys when wording changes. Replay sources include both `HQ` and `Штаб`. Never rewrite saved data to switch languages.

## Quick checks

Run the Node tests from the project root. The Python checks require the rebuilt bundles, Playwright and Chromium.

```sh
node --test tests/localization.test.mjs tests/signals.test.mjs
python tests/bilingual.py
python tests/english.py
python tests/calls.py --en --side FC
```
