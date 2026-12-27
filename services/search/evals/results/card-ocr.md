# "Read my card" in the browser, on synthetic cards

2026-12-27, Chromium 160.0.8195.19, headless. Machine: MacBookPro17,1, Apple M1, 8 cores, 16 GB, macOS 26.6.2; load average 5.3–7.7 during the run (other jobs were running).

| Card language | Cards | Top-1               | Top-3               | Named, right        | Not sure          | Named, wrong    | ms p50 / p95 |
| ------------- | ----- | ------------------- | ------------------- | ------------------- | ----------------- | --------------- | ------------ |
| en            | 50    | 90.0% (78.6–95.7)   | 92.0% (81.2–96.8)   | 88.0% (76.2–94.4)   | 10.0% (4.3–21.4)  | 2.0% (0.4–10.5) | 120 / 218    |
| de            | 50    | 90.0% (78.6–95.7)   | 90.0% (78.6–95.7)   | 86.0% (73.8–93.0)   | 14.0% (7.0–26.2)  | 0.0% (0.0–7.1)  | 155 / 292    |
| fr            | 50    | 100.0% (92.9–100.0) | 100.0% (92.9–100.0) | 98.0% (89.5–99.6)   | 2.0% (0.4–10.5)   | 0.0% (0.0–7.1)  | 117 / 200    |
| es            | 50    | 100.0% (92.9–100.0) | 100.0% (92.9–100.0) | 100.0% (92.9–100.0) | 0.0% (0.0–7.1)    | 0.0% (0.0–7.1)  | 124 / 218    |
| it            | 50    | 98.0% (89.5–99.6)   | 100.0% (92.9–100.0) | 90.0% (78.6–95.7)   | 10.0% (4.3–21.4)  | 0.0% (0.0–7.1)  | 139 / 218    |
| ja            | 50    | 86.0% (73.8–93.0)   | 88.0% (76.2–94.4)   | 84.0% (71.5–91.7)   | 16.0% (8.3–28.5)  | 0.0% (0.0–7.1)  | 191 / 355    |
| ko            | 50    | 82.0% (69.2–90.2)   | 82.0% (69.2–90.2)   | 68.0% (54.2–79.2)   | 32.0% (20.8–45.8) | 0.0% (0.0–7.1)  | 148 / 303    |
| zh-Hans       | 50    | 70.0% (56.2–80.9)   | 70.0% (56.2–80.9)   | 48.0% (34.8–61.5)   | 52.0% (38.5–65.2) | 0.0% (0.0–7.1)  | 172 / 353    |
| **all**       | 400   | 89.5% (86.1–92.1)   | 90.3% (86.9–92.8)   | 82.8% (78.7–86.1)   | 17.0% (13.6–21.0) | 0.3% (0.0–1.4)  | 145 / 276    |

Rates are of all cards, with 95% Wilson intervals.

- **Top-1 / Top-3:** the right species is first / among the up to three candidates, whatever the page says about being sure.
- **Named:** the page says "This card shows …". **Named, wrong** is the number that matters most.
- **Not sure:** the page says "Not sure" and offers candidates, or that it found no name (36 of the 400 cards).
- **ms:** decoding the photo, text recognition (one or two looks) and matching, inside the page. Load above the number of cores inflates it.

First download: 4.7–7.0 MB depending on the language (Tesseract.js 7.0.0, its WebAssembly core and one language's data).

Wrong answers:

- eval-en-47: shows Centiskorch (851), answered 906, the species on its "evolves from" line.

## The cards

400 images, 50 per language, drawn by packages/pokedex/scripts/card-render.mjs (seed 20262) from our own plain template: name, HP, number, invented attacks, and on about a third of them a smaller "evolves from" line with another species' name. Random font, blur, glare, tilt (perspective), turn, light and JPEG quality. No real card, scan or photo is in the set, so this measures reading under those distortions, not real cards: real layouts, foil and hands will be harder.

The language on the card is set correctly before each read, as the page asks the person to do. Fonts: Georgia, Trebuchet MS, Helvetica Neue, Gill Sans, Verdana, Avenir Next, Futura, Hiragino Maru Gothic ProN, Hiragino Mincho ProN, Hiragino Sans, AppleMyungjo, Apple SD Gothic Neo, Heiti SC, Songti SC, PingFang SC (macOS).

Tuning: the two looks at the photo, the line-height rule and skipping "evolves from" lines were chosen on a separate set (--set tune, 96 cards, seed 20261) that shares no species with this one. Nothing was changed after this set was read.

Repeat: `node scripts/vision-cache.mjs && pnpm e2e:camera:build && node scripts/card-eval.mjs` in packages/pokedex.
