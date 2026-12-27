// Architecture rules for the Nx project graph. Run: node --test scripts/workspace.test.mjs
// Every project carries a type:* tag (app, service, lib) and a platform:* tag;
// these tests read the graph Nx builds from imports, package.json and
// project.json, so a new import that breaks a rule fails here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function projectGraph() {
  const out = join(mkdtempSync(join(tmpdir(), "nx-graph-")), "graph.json");
  execFileSync("pnpm", ["exec", "nx", "graph", `--file=${out}`], {
    cwd: ROOT,
    stdio: "ignore",
    env: { ...process.env, NX_DAEMON: "false", NX_NO_CLOUD: "true" },
  });
  return JSON.parse(readFileSync(out, "utf8")).graph;
}

const graph = projectGraph();
const tag = (name, prefix) =>
  graph.nodes[name].data.tags
    .find((t) => t.startsWith(prefix + ":"))
    ?.slice(prefix.length + 1);
const edges = Object.entries(graph.dependencies).flatMap(([source, deps]) =>
  deps
    .filter((d) => graph.nodes[d.target])
    .map((d) => ({ source, target: d.target })),
);

test("every client, service and library is one Nx project", () => {
  assert.deepEqual(Object.keys(graph.nodes).sort(), [
    "@monorepo/pokedex-api",
    "@monorepo/pokemon-app",
    "@pokedex/core",
    "@pokedex/mcp",
    "pokedex-desktop",
    "pokedex-drops-rs",
    "pokedex-mobile",
    "pokedex-search",
    "pokedex-search-rs",
  ]);
});

test("every project is tagged with its kind and platform", () => {
  for (const name of Object.keys(graph.nodes)) {
    assert.match(
      tag(name, "type") ?? "",
      /^(app|service|lib)$/,
      `${name} has a type:* tag`,
    );
    assert.ok(tag(name, "platform"), `${name} has a platform:* tag`);
  }
});

test("libraries depend only on libraries", () => {
  for (const { source, target } of edges) {
    if (tag(source, "type") === "lib")
      assert.equal(tag(target, "type"), "lib", `${source} -> ${target}`);
  }
});

test("services never depend on apps", () => {
  for (const { source, target } of edges) {
    if (tag(source, "type") === "service")
      assert.notEqual(tag(target, "type"), "app", `${source} -> ${target}`);
  }
});

test("apps are peers: only the desktop shell embeds another app (the web build)", () => {
  for (const { source, target } of edges) {
    if (tag(source, "type") !== "app" || tag(target, "type") !== "app")
      continue;
    assert.equal(tag(source, "platform"), "desktop", `${source} -> ${target}`);
    assert.equal(tag(target, "platform"), "web", `${source} -> ${target}`);
  }
});

test("web and mobile share rules only through @pokedex/core", () => {
  const deps = (name) =>
    edges.filter((e) => e.source === name).map((e) => e.target);
  assert.ok(deps("@monorepo/pokemon-app").includes("@pokedex/core"));
  assert.ok(deps("pokedex-mobile").includes("@pokedex/core"));
  assert.ok(
    !deps("pokedex-mobile").includes("@monorepo/pokemon-app"),
    "mobile does not import web sources",
  );
});
