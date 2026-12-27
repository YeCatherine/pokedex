// Measures the Rust search against the JavaScript search inside the app.
//
//   EXPO_PUBLIC_SEARCH_BENCH_URL=http://127.0.0.1:7240 npx expo run:ios --configuration Release
//   node scripts/bench-search.mjs "iPhone 17 Pro simulator, iOS 26.4"    # then start the app again
//
// Serves the questions, waits for the app's timings, checks the Rust answers
// against Python's golden files and writes bench/native-search.{json,md}.
// The label says where the app ran; the script cannot know it.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import os from "node:os";

const PORT = Number(process.env.PORT ?? 7240);
const ROUNDS = 20;
const K = 10;
const where = process.argv[2];
if (!where) {
  console.error('Say where the app runs: node scripts/bench-search.mjs "iPhone 17 Pro simulator, iOS 26.4"');
  process.exit(2);
}

const search = new URL("../../services/search/", import.meta.url);
const read = (path) => readFileSync(new URL(path, search), "utf8");
const goldenReal = JSON.parse(read("evals/golden/top10-real.json"));
const goldenFixtures = JSON.parse(read("evals/golden/top10.json"));
const questions = (golden) => golden.map((g) => g.q);
const same = (golden, names) =>
  golden.filter((g, i) => JSON.stringify(g.names.slice(0, K)) === JSON.stringify(names[i])).length;

const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.round(((sorted.length - 1) * p) / 100)];
};
const round = (n) => Math.round(n * 1000) / 1000;
const summary = ({ loadMs, ms }) => ({
  loadMs: round(loadMs),
  p50Ms: round(percentile(ms, 50)),
  p95Ms: round(percentile(ms, 95)),
  searches: ms.length,
});

function report(run) {
  const load = os.loadavg().map((n) => n.toFixed(2)).join(" / ");
  const chip = process.platform === "darwin" ? execFileSync("sysctl", ["-n", "machdep.cpu.brand_string"]).toString().trim() : os.cpus()[0].model;
  const result = {
    where,
    machine: `${chip}, ${os.cpus().length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GB`,
    loadAverage: load,
    date: new Date().toISOString().slice(0, 10),
    build: run.dev ? "development" : "release",
    hermes: run.hermes,
    species: run.species,
    questions: goldenReal.length,
    rounds: ROUNDS,
    k: K,
    native: summary(run.native),
    js: summary(run.js),
    sameTop10AsPython: {
      real: `${same(goldenReal, run.native.names)} of ${goldenReal.length}`,
      fixtures: `${same(goldenFixtures, run.fixtureNames)} of ${goldenFixtures.length}`,
    },
  };
  const row = (name, r) => `| ${name} | ${r.loadMs} | ${r.p50Ms} | ${r.p95Ms} |`;
  writeFileSync(new URL("../bench/native-search.json", import.meta.url), `${JSON.stringify(result, null, 2)}\n`);
  writeFileSync(
    new URL("../bench/native-search.md", import.meta.url),
    `# Rust search against JavaScript search, in the app

Written by \`node scripts/bench-search.mjs\`. Do not edit by hand.

- Where: ${where}, on ${result.machine}. **A simulator runs on the Mac's processor: these are not phone numbers.**
- Build: ${result.build}${result.hermes ? ", Hermes" : ""}; ${result.date}; load average ${load} (1 / 5 / 15 min), other work running.
- Work: ${goldenReal.length} questions × ${ROUNDS} rounds over ${run.species.native} species, top ${K}, after a warm-up.

| Search | Index ready, ms | p50, ms | p95, ms |
| --- | --- | --- | --- |
${row("Rust (TurboModule)", result.native)}
${row("JavaScript (`exploreSearch`)", result.js)}

The two do different work. The Rust search is the service's hybrid ranking
(filter, BM25, hashing vectors, fusion) over full catalogue entries; the
JavaScript search reads facets and words over the smaller visual index, and is
the fallback. The Rust times include the crossing from JavaScript and back.

Same top ${K} as the Python service, in the app: ${result.sameTop10AsPython.real} questions
over the real species, ${result.sameTop10AsPython.fixtures} over the offline fixtures.
`,
  );
  console.log(JSON.stringify(result, null, 2));
}

const server = createServer((req, res) => {
  if (req.url === "/job") {
    res.end(
      JSON.stringify({
        real: questions(goldenReal),
        fixtures: questions(goldenFixtures),
        fixtureCatalogue: read("data/creatures.json"),
        rounds: ROUNDS,
        k: K,
      }),
    );
    return;
  }
  if (req.url === "/result" && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      res.end();
      report(JSON.parse(body));
      server.close();
      server.closeAllConnections();
    });
    return;
  }
  res.writeHead(404).end();
});
server.listen(PORT, "127.0.0.1", () => console.log(`Waiting for the app on http://127.0.0.1:${PORT}`));
