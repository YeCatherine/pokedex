import { test } from "node:test";
import assert from "node:assert/strict";
import { plan } from "./dev.mjs";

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
