// Checks deploy/compose.yaml and the four Dockerfiles against the code they ship.
// Every health check must probe an endpoint the service really serves, on the
// port it really listens on, and every image must be multi-stage, pinned and
// non-root. Run: node --test deploy/compose.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DEPLOY = dirname(fileURLToPath(import.meta.url));
const ROOT = join(DEPLOY, "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const { parse } = createRequire(import.meta.url)("yaml");

const compose = () => parse(read("deploy/compose.yaml"));

/** Health endpoints and listen ports, read from each service's own code. */
function servedByCode() {
  const controller = read(
    "packages/pokedex-api/src/pokedex/pokedex.controller.ts",
  );
  const health = controller.slice(controller.indexOf("@Controller('health')"));
  assert.ok(
    controller.includes("@Controller('health')"),
    "api has a health controller",
  );
  const apiPaths = new Set();
  if (/@Get\(\)/.test(health)) apiPaths.add("/health");
  for (const [, sub] of health.matchAll(/@Get\('([^']+)'\)/g))
    apiPaths.add("/health/" + sub);
  const apiConfig = read("packages/pokedex-api/src/config.ts");
  const apiPort = Number(apiConfig.match(/int\(env, 'PORT', (\d+)/)[1]);

  const app = read("services/search/src/pokedex_search/app.py");
  const searchPaths = new Set(
    [...app.matchAll(/@app\.get\("([^"]+)"\)/g)].map((m) => m[1]),
  );

  const main = read("services/drops-rs/src/main.rs");
  const dropsPaths = new Set(
    [...main.matchAll(/\.route\("([^"]+)",\s*get\(/g)].map((m) => m[1]),
  );
  const dropsPort = Number(main.match(/\.unwrap_or\((\d+)\);/)[1]);
  const dropsLoopbackOnly = /bind\(\("127\.0\.0\.1", port\)\)/.test(main);

  const fixtures = read("packages/pokedex/e2e/fixtures/server.js");
  const catalogueServes = (path) =>
    path.startsWith("/api/v2/") &&
    fixtures.includes("pathname.startsWith('/api/v2/')");

  const nginx = read("deploy/web/nginx.conf");
  const webPaths = new Set(
    [...nginx.matchAll(/location = (\/\S+)/g)].map((m) => m[1]),
  );
  const webPort = Number(nginx.match(/listen (\d+);/)[1]);

  return {
    apiPaths,
    apiPort,
    searchPaths,
    dropsPaths,
    dropsPort,
    dropsLoopbackOnly,
    catalogueServes,
    webPaths,
    webPort,
  };
}

/**
 * "http://127.0.0.1:3100/health?x" -> { port: 3100, path: "/health" }; also the
 * curl-less form "/dev/tcp/127.0.0.1/5350 ... GET /health HTTP/1.0".
 */
function probeOf(text) {
  const tcp = String(text).match(
    /\/dev\/tcp\/127\.0\.0\.1\/(\d+)[\s\S]*?GET (\/\S*) HTTP/,
  );
  if (tcp) return { port: Number(tcp[1]), path: tcp[2] };
  const m = String(text).match(
    /http:\/\/(?:127\.0\.0\.1|localhost):(\d+)(\/[^\s'"?)]*)/,
  );
  assert.ok(m, `no http://127.0.0.1:<port>/<path> probe in: ${text}`);
  return { port: Number(m[1]), path: m[2] };
}

const healthText = (service) =>
  [].concat(service.healthcheck?.test ?? []).join(" ");

test("every service has a health check", () => {
  const { services } = compose();
  for (const name of ["web", "api", "search", "drops", "catalogue", "ollama"]) {
    assert.ok(services[name], `service ${name} is defined`);
    assert.ok(services[name].healthcheck?.test, `${name} has a healthcheck`);
  }
});

test("health checks probe endpoints and ports that exist in the code", () => {
  const code = servedByCode();
  const { services } = compose();
  const expect = {
    api: [code.apiPaths, code.apiPort],
    search: [
      code.searchPaths,
      Number(services.search.environment?.PORT ?? 5310),
    ],
    drops: [
      code.dropsPaths,
      Number(services.drops.environment?.PORT ?? code.dropsPort),
    ],
    web: [code.webPaths, code.webPort],
  };
  for (const [name, [paths, port]] of Object.entries(expect)) {
    const probe = probeOf(healthText(services[name]));
    assert.ok(
      paths.has(probe.path),
      `${name} probes ${probe.path}; the code serves ${[...paths].join(", ")}`,
    );
    assert.equal(
      probe.port,
      port,
      `${name} probes port ${probe.port}; it listens on ${port}`,
    );
  }
  const catalogue = probeOf(healthText(services.catalogue));
  assert.ok(
    code.catalogueServes(catalogue.path),
    `catalogue probes ${catalogue.path}`,
  );
  assert.equal(catalogue.port, Number(services.catalogue.environment.PORT));
  // The search CMD and the compose port agree.
  assert.match(
    read("services/search/Dockerfile"),
    new RegExp(`"--port", "${expect.search[1]}"`),
  );
});

test("the api reaches search and drops where they really listen", () => {
  const code = servedByCode();
  const { services } = compose();
  const env = services.api.environment;
  assert.equal(
    env.HOST,
    "0.0.0.0",
    "the api listens on every interface inside its container",
  );
  assert.match(env.SEARCH_SERVICE_URL, /^http:\/\/search:5310$/);
  if (code.dropsLoopbackOnly) {
    // drops-rs binds 127.0.0.1 only, so it must share the api's network namespace.
    assert.equal(services.drops.network_mode, "service:api");
    assert.equal(env.DROPS_SERVICE_URL, `http://127.0.0.1:${code.dropsPort}`);
  } else {
    assert.match(env.DROPS_SERVICE_URL, /^http:\/\/drops:\d+$/);
  }
  assert.match(
    env.POKEAPI_UPSTREAM_URL,
    /\$\{POKEAPI_UPSTREAM_URL:-http:\/\/catalogue:5203\/api\/v2\/\}/,
  );
});

test("start order waits on health, and nothing runs without limits or a restart policy", () => {
  const { services } = compose();
  for (const [name, s] of Object.entries(services)) {
    for (const [dep, cond] of Object.entries(s.depends_on ?? {})) {
      assert.ok(
        ["service_healthy", "service_completed_successfully"].includes(
          cond.condition,
        ),
        `${name} -> ${dep} waits on ${cond.condition}`,
      );
    }
    assert.ok(s.restart, `${name} has a restart policy`);
    assert.ok(
      s.deploy?.resources?.limits?.memory,
      `${name} has a memory limit`,
    );
    assert.ok(s.deploy?.resources?.limits?.cpus, `${name} has a cpu limit`);
  }
  assert.deepEqual(services.ollama.profiles, ["local-llm"]);
});

test("every ${VAR} in compose.yaml is documented in .env.example, which holds no secrets", () => {
  const yaml = read("deploy/compose.yaml");
  const example = read("deploy/.env.example");
  const documented = new Set(
    [...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]),
  );
  const used = new Set(
    [...yaml.matchAll(/\$\{([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]),
  );
  for (const v of used)
    assert.ok(
      documented.has(v),
      `${v} is used in compose.yaml but not in .env.example`,
    );
  for (const [, key, value] of example.matchAll(
    /^([A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD)[A-Z0-9_]*)=(.*)$/gm,
  )) {
    assert.equal(value.trim(), "", `${key} must be empty in .env.example`);
  }
});

const DOCKERFILES = [
  "services/search/Dockerfile",
  "services/drops-rs/Dockerfile",
  "packages/pokedex-api/Dockerfile",
  "packages/pokedex/Dockerfile",
  "deploy/catalogue/Dockerfile",
];

test("images are multi-stage, pinned, non-root and health-checked", () => {
  const code = servedByCode();
  const served = {
    "services/search/Dockerfile": code.searchPaths,
    "services/drops-rs/Dockerfile": code.dropsPaths,
    "packages/pokedex-api/Dockerfile": code.apiPaths,
    "packages/pokedex/Dockerfile": code.webPaths,
  };
  for (const file of DOCKERFILES) {
    const text = read(file);
    const args = Object.fromEntries(
      [...text.matchAll(/^ARG (\w+)=(\S+)/gm)].map((m) => [m[1], m[2]]),
    );
    const froms = [...text.matchAll(/^FROM\s+(\S+)/gm)].map((m) =>
      m[1].replace(/\$\{(\w+)\}/, (_, a) => args[a] ?? ""),
    );
    if (file !== "deploy/catalogue/Dockerfile")
      assert.ok(froms.length >= 2, `${file} is multi-stage`);
    const stages = new Set(
      [...text.matchAll(/^FROM\s+\S+\s+AS\s+(\S+)/gim)].map((m) => m[1]),
    );
    for (const image of froms.filter((f) => !stages.has(f))) {
      assert.match(
        image,
        /:[^:]*\d[^:]*$/,
        `${file}: ${image} is pinned to a version tag`,
      );
      assert.doesNotMatch(
        image,
        /:latest$/,
        `${file}: ${image} is not :latest`,
      );
    }
    const finalStage = text.slice(text.lastIndexOf("\nFROM "));
    const user = finalStage.match(/^USER\s+(\S+)/m);
    assert.ok(user, `${file}: the final stage sets USER`);
    assert.doesNotMatch(user[1], /^(root|0)(:|$)/, `${file}: runs as non-root`);
    const hc = finalStage.match(/^HEALTHCHECK[\s\S]*?CMD (.*)$/m);
    assert.ok(hc, `${file}: has a HEALTHCHECK`);
    if (served[file]) {
      const probe = probeOf(hc[1]);
      assert.ok(served[file].has(probe.path), `${file} probes ${probe.path}`);
    }
  }
});

test("each build context has an ignore file that keeps build output and secrets out", () => {
  const ignores = [
    "services/search/.dockerignore",
    "services/drops-rs/.dockerignore",
    "packages/pokedex-api/Dockerfile.dockerignore",
    "packages/pokedex/Dockerfile.dockerignore",
    "deploy/catalogue/Dockerfile.dockerignore",
  ];
  for (const file of ignores) {
    assert.ok(existsSync(join(ROOT, file)), `${file} exists`);
    const text = read(file);
    assert.match(text, /\.env/, `${file} excludes .env files`);
  }
  assert.match(read("services/drops-rs/.dockerignore"), /^target\/?$/m);
  assert.match(read("services/search/.dockerignore"), /^\.venv\/?$/m);
  assert.match(
    read("packages/pokedex/Dockerfile.dockerignore"),
    /node_modules/,
  );
});

test("the web CSP allows exactly the inline scripts of index.html", async () => {
  const { createHash } = await import("node:crypto");
  const { inlineScriptHashes, policy, snippet } = await import("./web/csp.mjs");
  const body =
    "\n      try { document.documentElement.dataset.x = '1'; } catch (e) {}\n    ";
  const html = `<html><head><script>${body}</script><script type="module" src="/assets/a.js"></script></head></html>`;
  const expected = `'sha256-${createHash("sha256").update(body).digest("base64")}'`;
  assert.deepEqual(inlineScriptHashes(html), [expected]);
  const scriptSrc = policy(html)
    .split("; ")
    .find((d) => d.startsWith("script-src"));
  assert.ok(scriptSrc.includes(expected));
  assert.doesNotMatch(scriptSrc, /'unsafe-inline'|'unsafe-eval'/);
  assert.match(policy(html), /frame-ancestors 'none'/);
  for (const header of [
    "Content-Security-Policy",
    "X-Content-Type-Options",
    "Referrer-Policy",
  ]) {
    assert.ok(snippet(html).includes(`add_header ${header} `), header);
  }
  // nginx drops inherited add_header lines in a location that sets its own, so each such location re-includes them.
  const nginx = read("deploy/web/nginx.conf");
  for (const block of nginx.split(/\n  location /).slice(1)) {
    if (/add_header/.test(block))
      assert.match(
        block,
        /include \/etc\/nginx\/snippets\/security-headers\.conf;/,
        block.split("\n")[0],
      );
  }
  assert.match(nginx, /try_files \$uri \$uri\/ \/index\.html;/, "SPA fallback");
});

test("the runbook covers the operations it promises", () => {
  const runbook = read("docs/runbook.md");
  for (const heading of [
    "Start",
    "Health and readiness",
    "Logs and traces",
    "Rollback",
    "Rotating configuration",
    "Scaling",
    "Common failures",
    "What to watch",
  ]) {
    assert.match(
      runbook,
      new RegExp(`^## ${heading}`, "m"),
      `runbook has "${heading}"`,
    );
  }
  for (const path of ["/health/ready", "/healthz"])
    assert.ok(runbook.includes(path), `runbook mentions ${path}`);
});
