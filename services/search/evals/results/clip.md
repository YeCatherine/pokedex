# "Who is this?" photo search: CLIP in the browser

2026-12-27, Chromium 160.0.8195.19, headless. Machine: MacBookPro17,1, Apple M1, 8 cores, 16 GB, macOS 26.6.2. Other jobs were running; the load average is beside each latency.

Model: Xenova/clip-vit-base-patch32, image tower, q8 weights on both backends. Index: one embedding of the official artwork for each of the 1,025 species.

## Accuracy

| Runtime               | Queries      | n    | Top-1             | Top-5             |
| --------------------- | ------------ | ---- | ----------------- | ----------------- |
| ONNX Runtime, Node    | Game sprites | 1025 | 55.7% (52.7–58.7) | 73.6% (70.8–76.2) |
| ONNX Runtime, Node    | HOME renders | 1025 | 93.9% (92.2–95.2) | 99.2% (98.5–99.6) |
| Chromium, WebGPU      | Game sprites | 100  | 56.0% (46.2–65.3) | 76.0% (66.8–83.3) |
| Chromium, WebGPU      | HOME renders | 100  | 94.0% (87.5–97.2) | 98.0% (93.0–99.4) |
| Chromium, WebAssembly | Game sprites | 100  | 58.0% (48.2–67.2) | 76.0% (66.8–83.3) |
| Chromium, WebAssembly | HOME renders | 100  | 95.0% (88.8–97.8) | 99.0% (94.6–99.8) |

95% Wilson intervals. The queries are different pictures from the ones in the index: the default game sprite (96 px, transparent) and the HOME render of each species, from the same public PokeAPI sprite set. No species was left out. The Node run asks for every species; the browser runs ask for an even spread over the national dex, through the app's own file input. Same first answer as Node on the same queries: WebGPU 167 of 200, WebAssembly 167 of 200. The two browser backends agree with each other on 185 of 200.

These are clean pictures of the creature alone on white. Photos of toys, drawings or screens were not measured and should do worse. No setting was tuned, on these pictures or others.

## Speed, memory, download

| Backend     | Queries | ms p50 | ms p95 | First query, ms | Download, start and load | Page process | GPU process | Load average |
| ----------- | ------- | ------ | ------ | --------------- | ------------------------ | ------------ | ----------- | ------------ |
| WebGPU      | 200     | 304    | 326    | 415             | 1.5 s                    | 311 → 539 MB | 95 → 105 MB | 3.6–4.9      |
| WebAssembly | 200     | 238    | 254    | 307             | 1.7 s                    | 279 → 617 MB | 92 → 91 MB  | 3.6–5.4      |

- **WebGPU** ran on a real GPU adapter (apple metal-3). With these q8 weights it was slower than WebAssembly (p50 304 against 238 ms); other weights (fp16, twice the download) were not measured.
- **ms:** inside the worker, from pixels to the ranked list (preprocessing, model, comparison with 1,025 rows).
- **Download, start and load:** from a local server, so the network costs nothing here.
- **Memory:** resident size of Chromium's processes before the opt-in and after the last query.
- **WebAssembly** runs on one thread: GitHub Pages does not send the headers that threads need.
- **First download:** 118 MB uncompressed: model 89.1, ONNX Runtime and the worker 27.4, index 1.1. Later visits load from the browser's caches, offline too.

Repeat, in packages/pokedex: `node scripts/vision-cache.mjs && node scripts/clip-index.mjs && pnpm e2e:camera:build`, then `node scripts/clip-eval.mjs` with `node`, `browser` and `report`.
