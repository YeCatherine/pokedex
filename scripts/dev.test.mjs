import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, sep } from "node:path";
import { plan, runToExit } from "./dev.mjs";

test("pnpm dev: real data, dev server, opens the app and the Ops dashboard", () => {
  const p = plan([]);
  assert.equal(p.data, "PokeAPI (real data)");
  assert.deepEqual(p.stackArgs, ["--live"]);
  assert.equal(p.webPort, 5201);
  assert.deepEqual(p.open, [
    "http://localhost:5201/pokedex/",
    "http://localhost:5201/pokedex/ops",
  ]);
  assert.equal(p.webEnv.REACT_APP_GRAPHQL_URL, "http://127.0.0.1:5204/graphql");
  assert.equal(
    p.webEnv.REACT_APP_SPRITE_BASE_URL,
    undefined,
    "real artwork from PokeAPI",
  );
  assert.match(p.stackEnv.CORS_ORIGINS, /http:\/\/localhost:5201/);
  assert.equal(p.web.build, undefined);
});

test("lists every service the panel watches, with the fixtures only offline", () => {
  assert.deepEqual(
    plan([]).services.map((s) => s.name),
    ["search", "drops", "api", "web"],
  );
  assert.deepEqual(
    plan(["--offline"]).services.map((s) => s.name),
    ["fixtures", "search", "drops", "api", "web"],
  );
  assert.equal(
    plan([]).services.find((s) => s.name === "api").health,
    "http://127.0.0.1:5204/health/ready",
  );
  assert.deepEqual(
    plan([]).links.map((l) => l.key),
    ["a", "o", "g"],
  );
  assert.equal(plan(["--plain"]).plain, true);
});

test("the local model is used only when Ollama has it, and can be turned off", () => {
  assert.equal(plan([]).llm, null);
  assert.deepEqual(plan([], { ollamaModels: ["qwen3:1.7b"] }).stackArgs, [
    "--live",
    "--llm",
    "ollama:qwen3:1.7b",
  ]);
  assert.equal(plan(["--no-llm"], { ollamaModels: ["qwen3:1.7b"] }).llm, null);
});

test("pnpm dev:offline uses the fixtures and their pictures", () => {
  const p = plan(["--offline"]);
  assert.deepEqual(p.stackArgs, []);
  assert.equal(
    p.webEnv.REACT_APP_SPRITE_BASE_URL,
    "http://127.0.0.1:5203/sprites/pokemon",
  );
  // The logo, the "describe it" index and the names per language all come
  // from the fixture catalogue, not the real tables the dev server ships.
  assert.equal(
    p.webEnv.REACT_APP_LOGO_URL,
    "http://127.0.0.1:5203/fixtures/logo.svg",
  );
  assert.equal(
    p.webEnv.REACT_APP_VISUAL_INDEX_URL,
    "http://127.0.0.1:5203/fixtures/visual-index.json",
  );
  assert.equal(
    p.webEnv.REACT_APP_SPECIES_NAMES_URL,
    "http://127.0.0.1:5203/fixtures/species-names.json",
  );
  const online = plan([]).webEnv;
  for (const key of [
    "REACT_APP_LOGO_URL",
    "REACT_APP_VISUAL_INDEX_URL",
    "REACT_APP_SPECIES_NAMES_URL",
  ]) {
    assert.equal(
      online[key],
      undefined,
      `${key} stays the real default online`,
    );
  }
});

test("pnpm start builds and serves the production web app on its own port", () => {
  const p = plan(["--prod"]);
  assert.equal(p.mode, "production build");
  assert.equal(p.webPort, 5200);
  assert.ok(p.web.build);
  assert.ok(p.web.serve[1].includes("preview"));
  assert.match(p.stackEnv.CORS_ORIGINS, /localhost:5200/);
  assert.deepEqual(plan(["--prod", "--no-open"]).open, []);
});

const MOVED = {
  STACK_FIXTURES_PORT: "7400",
  STACK_SEARCH_PORT: "7401",
  STACK_DROPS_PORT: "7402",
  STACK_API_PORT: "7403",
  STACK_WEB_PORT: "7404",
  STACK_PROD_PORT: "7405",
};

test("the panel probes the ports STACK_<NAME>_PORT moves the services to", () => {
  const p = plan(["--offline"], { env: MOVED });
  const health = Object.fromEntries(p.services.map((s) => [s.name, s.health]));
  assert.equal(
    health.fixtures,
    "http://127.0.0.1:7400/api/v2/pokemon-species?limit=1",
  );
  assert.equal(health.search, "http://127.0.0.1:7401/health");
  assert.equal(health.drops, "http://127.0.0.1:7402/health");
  assert.equal(health.api, "http://127.0.0.1:7403/health/ready");
  assert.equal(health.web, "http://localhost:7404/pokedex/");
  assert.equal(p.webEnv.REACT_APP_GRAPHQL_URL, "http://127.0.0.1:7403/graphql");
  assert.equal(
    p.webEnv.REACT_APP_SPRITE_BASE_URL,
    "http://127.0.0.1:7400/sprites/pokemon",
  );
  assert.equal(
    p.webEnv.REACT_APP_SPECIES_NAMES_URL,
    "http://127.0.0.1:7400/fixtures/species-names.json",
  );
  assert.ok(p.web.serve[1].includes("7404"));
  assert.match(p.stackEnv.CORS_ORIGINS, /localhost:7404/);
  assert.equal(plan(["--prod"], { env: MOVED }).webPort, 7405);
});

test("pnpm stack starts the services on the same ports the panel probes", () => {
  const stackHealth = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "const { SERVICES } = await import('./scripts/stack.mjs'); console.log(JSON.stringify(Object.fromEntries(SERVICES.map((s) => [s.name, s.health]))));",
      ],
      {
        cwd: new URL("..", import.meta.url),
        env: { ...process.env, ...MOVED },
      },
    ).toString(),
  );
  for (const s of plan(["--offline"], { env: MOVED }).services)
    if (s.name !== "web") assert.equal(stackHealth[s.name], s.health, s.name);
});

test("pnpm dev (live) points search and drops at the real catalogue; offline keeps the fixtures", () => {
  const envOf = (extra) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          "const { SERVICES } = await import('./scripts/stack.mjs'); console.log(JSON.stringify(Object.fromEntries(SERVICES.map((s) => [s.name, s.env]))));",
          // node -e puts the first argument where a script path would be.
          "--",
          "stack.mjs",
          ...extra,
        ],
        { cwd: new URL("..", import.meta.url) },
      ).toString(),
    );
  const live = envOf(["--live"]);
  assert.match(
    live.search.SEARCH_CORPUS,
    /services\/search\/data\/pokeapi-corpus\.json$/,
  );
  assert.match(
    live.search.DESCRIBE_INDEX,
    /packages\/pokedex\/public\/visual-index\.json$/,
  );
  assert.equal(live.drops.CATALOGUE_PATH, live.search.SEARCH_CORPUS);
  for (const file of [live.search.SEARCH_CORPUS, live.search.DESCRIBE_INDEX])
    assert.ok(existsSync(file), `${file} is committed`);
  const offline = envOf([]);
  assert.equal(offline.search.SEARCH_CORPUS, undefined);
  assert.equal(offline.search.DESCRIBE_INDEX, undefined);
  assert.equal(offline.drops.CATALOGUE_PATH, undefined);
});

test("a build step runs without blocking the event loop, so the panel keeps answering keys", async () => {
  let ticks = 0;
  const id = setInterval(() => ticks++, 20);
  const ok = await runToExit(
    process.execPath,
    ["-e", "setTimeout(() => {}, 400)"],
    {
      stdio: "ignore",
    },
  );
  clearInterval(id);
  assert.equal(ok, true);
  assert.ok(ticks >= 5, `timers ran ${ticks} times during the build`);
});

test("a build step reports failure for a non-zero exit and for a missing command", async () => {
  assert.equal(
    await runToExit(process.execPath, ["-e", "process.exit(3)"], {
      stdio: "ignore",
    }),
    false,
  );
  assert.equal(
    await runToExit("pokedex-no-such-command", [], { stdio: "ignore" }),
    false,
  );
});

test("a build step hands its child to the caller, so quitting can stop it", async () => {
  const started = [];
  const done = runToExit(
    process.execPath,
    ["-e", "setTimeout(() => {}, 30000)"],
    {
      stdio: "ignore",
      onSpawn: (child) => started.push(child),
    },
  );
  assert.equal(started.length, 1);
  started[0].kill("SIGTERM");
  assert.equal(await done, false);
});

test("pnpm stack starts the prebuilt drops binary that cargo build --release makes", () => {
  const cargo = readFileSync(
    new URL("../services/drops-rs/Cargo.toml", import.meta.url),
    "utf8",
  );
  const bin = cargo.match(/\[\[bin\]\]\s*\nname\s*=\s*"([^"]+)"/)?.[1];
  assert.ok(bin, "Cargo.toml names a [[bin]]");
  const { dropsBin, dropsCmd } = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "const { DROPS_BIN, SERVICES } = await import('./scripts/stack.mjs'); console.log(JSON.stringify({ dropsBin: DROPS_BIN, dropsCmd: SERVICES.find((s) => s.name === 'drops').cmd[0] }));",
      ],
      { cwd: new URL("..", import.meta.url) },
    ).toString(),
  );
  assert.equal(basename(dropsBin), bin);
  assert.equal(
    dirname(dropsBin).split(sep).slice(-4).join("/"),
    "services/drops-rs/target/release",
  );
  assert.equal(
    dropsCmd,
    existsSync(dropsBin) ? dropsBin : "cargo",
    "the prebuilt binary when it exists, cargo run otherwise",
  );
});
