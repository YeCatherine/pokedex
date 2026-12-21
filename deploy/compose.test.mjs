// Checks deploy/compose.yaml and the four Dockerfiles against the code they ship.
// Every health check must probe an endpoint the service really serves, on the
// port it really listens on, and every image must be multi-stage, pinned and
// non-root. Run: node --test deploy/compose.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

test("the web image's build context has every repository file the web source imports", () => {
  // The web build runs inside the image, so a file outside packages/ that the
  // source imports (the sample shop CSV) must survive Dockerfile.dockerignore.
  const ignore = read("packages/pokedex/Dockerfile.dockerignore")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  const excluded = (path) => {
    let out = false;
    for (const rule of ignore) {
      const negate = rule.startsWith("!");
      const pattern = (negate ? rule.slice(1) : rule).replace(/\/$/, "");
      if (path === pattern || path.startsWith(`${pattern}/`)) out = !negate;
    }
    return out;
  };
  const walk = (dir) =>
    readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
    );
  const imported = walk("packages/pokedex/src")
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f))
    .flatMap((f) =>
      [...read(f).matchAll(/['"]((?:\.\.\/)+[^'"?]+)/g)]
        .map((m) => join(dirname(f), m[1]))
        .filter((p) => !p.startsWith("packages/")),
    );
  assert.ok(
    imported.length > 0,
    "the source imports at least one repository file",
  );
  for (const path of imported)
    assert.equal(excluded(path), false, `${path} is in the web build context`);
});

test("the catalogue image copies every file its fixture server requires", () => {
  // server.js starts with require() of sibling and scripts/ files; one left out
  // of the image crashes the container at start (MODULE_NOT_FOUND).
  const dockerfile = read("deploy/catalogue/Dockerfile");
  const ignore = read("deploy/catalogue/Dockerfile.dockerignore");
  const copied = [...dockerfile.matchAll(/^COPY\s+(\S+)\s+/gm)].map(
    (m) => m[1],
  );
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const m of read(file).matchAll(/require\('(\.{1,2}\/[^']+)'\)/g)) {
      let target = join(dirname(file), m[1]);
      if (!/\.c?js$/.test(target)) target += ".js";
      if (existsSync(join(ROOT, target))) visit(target);
    }
  };
  visit("packages/pokedex/e2e/fixtures/server.js");
  for (const file of seen) {
    const by = copied.find((src) => file === src || file.startsWith(`${src}/`));
    assert.ok(by, `${file} is copied by deploy/catalogue/Dockerfile`);
    assert.match(
      ignore,
      new RegExp(`^!${by.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"),
      `${by} is in the build context`,
    );
  }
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

/**
 * nginx.conf as a tree: { directives: [[name, ...args]], locations: [{ mod,
 * path, parent, ...block }] }. Enough of the grammar for this file.
 */
function parseNginx(text) {
  const tokens = text
    .replace(/#[^\n]*/g, "")
    .match(/\{|\}|;|"[^"]*"|[^\s{};]+/g);
  let i = 0;
  const block = (parent) => {
    const node = { directives: [], locations: [], parent };
    let words = [];
    while (i < tokens.length) {
      const t = tokens[i++];
      if (t === ";") {
        node.directives.push(words);
        words = [];
      } else if (t === "{") {
        const child = block(node);
        if (words[0] === "location") {
          const [mod, path] =
            words.length === 3 ? [words[1], words[2]] : ["", words[1]];
          node.locations.push(Object.assign(child, { mod, path }));
        } else node.locations.push(...child.locations);
        words = [];
      } else if (t === "}") return node;
      else words.push(t);
    }
    return node;
  };
  return block(null);
}

/** The location nginx picks for a URI: exact, else longest prefix (its nested ones first), else the first regex. */
function locationFor(node, uri) {
  const exact = node.locations.find((l) => l.mod === "=" && l.path === uri);
  if (exact) return exact;
  const prefix = node.locations
    .filter((l) => (l.mod === "" || l.mod === "^~") && uri.startsWith(l.path))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (prefix) {
    const inner = prefix.locations.length ? locationFor(prefix, uri) : null;
    if (inner && inner !== prefix) return inner;
    if (prefix.mod === "^~") return prefix;
  }
  const regex = node.locations.find(
    (l) =>
      (l.mod === "~" || l.mod === "~*") &&
      new RegExp(l.path, l.mod === "~*" ? "i" : "").test(uri),
  );
  return regex ?? prefix ?? node;
}

const own = (node, name) =>
  node.directives.find((d) => d[0] === name)?.slice(1);
/** A directive that inherits: the location's own value, else its parents'. */
const inherited = (node, name) => {
  for (let n = node; n; n = n.parent) {
    const v = own(n, name);
    if (v) return v;
  }
  return undefined;
};
const bytes = (size) => {
  const m = String(size).match(/^(\d+)([kKmMgG]?)$/);
  return (
    Number(m[1]) *
    { "": 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3 }[m[2].toLowerCase()]
  );
};
const seconds = (t) => {
  const m = String(t).match(/^(\d+)(ms|s|m)?$/);
  return Number(m[1]) * { ms: 0.001, s: 1, m: 60, undefined: 1 }[m[2]];
};

/**
 * Every request the web build sends to the API on its own origin, read from
 * the code that builds the URLs: features/*\/api.ts and the stream helpers in
 * pokedex-core, on top of the GraphQL URL the web image is built with.
 */
function webApiCalls() {
  const dockerfile = read("packages/pokedex/Dockerfile");
  const graphqlUrl = dockerfile.match(/^ARG GRAPHQL_URL=(\S+)/m)[1];
  assert.ok(
    graphqlUrl.startsWith("/"),
    "the web image calls the API on its own origin",
  );
  const base = graphqlUrl.replace(/\/graphql\/?$/, "");
  const calls = [{ path: graphqlUrl, method: "POST", from: "GRAPHQL_URL" }];

  const featuresDir = join(ROOT, "packages/pokedex/src/features");
  for (const feature of readdirSync(featuresDir)) {
    const file = join(featuresDir, feature, "api.ts");
    if (!existsSync(file)) continue;
    const text = readFileSync(file, "utf8");
    // `${base}/catalogues/${encodeURIComponent(id)}` with the code up to the next blank line (method, etc.).
    for (const m of text.matchAll(
      /`\$\{base\}(\/[^`]*)`([\s\S]*?)(?:\n\n|$)/g,
    )) {
      const path = base + m[1].replace(/\$\{[^}]+\}/g, "x");
      const stream = path.endsWith("/stream");
      const method = stream || /method: 'POST'/.test(m[2]) ? "POST" : "GET";
      calls.push({ path, method, stream, from: `features/${feature}/api.ts` });
    }
  }
  for (const [file, fn] of [
    ["packages/pokedex-core/src/askStream.ts", "askStreamUrl"],
    ["packages/pokedex-core/src/agentStream.ts", "agentStreamUrl"],
  ]) {
    const m = read(file).match(
      new RegExp(`export const ${fn}[^\\n]*\\+ '(/[^']+)'`),
    );
    assert.ok(m, `${fn} builds its URL from the GraphQL URL`);
    calls.push({ path: base + m[1], method: "POST", stream: true, from: fn });
  }
  return calls;
}

/** The body limit pokedex-api applies to uploads, at the largest CATALOGUE_MAX_BYTES it accepts. */
function apiUploadLimit() {
  const createApp = read("packages/pokedex-api/src/create-app.ts");
  const m = createApp.match(
    /app\.use\('\/catalogues', catalogueBody\((\d+) \* config\.catalogueMaxBytes \+ ([\d_]+)\)\)/,
  );
  assert.ok(m, "create-app.ts sets the /catalogues body limit");
  const max = read("packages/pokedex-api/src/config.ts").match(
    /int\(env, 'CATALOGUE_MAX_BYTES', [\d_]+, \d+, ([\d_]+)\)/,
  );
  assert.ok(max, "config.ts bounds CATALOGUE_MAX_BYTES");
  const n = (s) => Number(s.replace(/_/g, ""));
  return n(m[1]) * n(max[1]) + n(m[2]);
}

test("nginx proxies every endpoint the web app calls to the api", () => {
  const server = parseNginx(read("deploy/web/nginx.conf"));
  const calls = webApiCalls();
  // The endpoints this test must find; a regex that silently matched nothing would pass every check below.
  for (const path of [
    "/graphql",
    "/search/stream",
    "/agent/stream",
    "/catalogues",
    "/catalogues/x",
    "/catalogues/x/search/stream",
    "/ops/summary",
  ])
    assert.ok(
      calls.some((c) => c.path === path),
      `the web app calls ${path}`,
    );

  const limit = apiUploadLimit();
  for (const call of calls) {
    const loc = locationFor(server, call.path);
    const where = `${call.method} ${call.path} (${call.from}) -> location ${loc.mod ?? ""} ${loc.path ?? "(server)"}`;
    assert.deepEqual(
      own(loc, "proxy_pass"),
      ["$api"],
      `${where} is proxied to the api`,
    );
    if (
      call.method === "POST" &&
      call.path.startsWith("/catalogues") &&
      !call.stream
    ) {
      const max = bytes(inherited(loc, "client_max_body_size")?.[0] ?? "1m");
      assert.ok(
        max >= limit,
        `${where} accepts ${max} bytes; the api accepts ${limit}`,
      );
    }
    if (call.stream) {
      assert.deepEqual(
        inherited(loc, "proxy_buffering"),
        ["off"],
        `${where} streams (proxy_buffering off)`,
      );
      assert.deepEqual(
        inherited(loc, "proxy_cache"),
        ["off"],
        `${where} is not cached`,
      );
      assert.ok(
        seconds(inherited(loc, "proxy_read_timeout")?.[0] ?? "60s") >= 60,
        `${where} waits long enough between events`,
      );
    }
  }
  // The pages themselves stay with the SPA: /data, /ops and /ask are client routes, not API calls.
  for (const page of ["/data", "/ops", "/ask", "/nearby"])
    assert.equal(
      own(locationFor(server, page), "proxy_pass"),
      undefined,
      `${page} is served by the SPA`,
    );
});

test("the nginx location matcher follows nginx's rules", () => {
  const server = parseNginx(`server {
    location = /a { proxy_pass $x; }
    location /b/ { location ~ ^/b/[^/]+/s$ { proxy_pass $s; } proxy_pass $b; }
    location ~ ^/r { proxy_pass $r; }
    location / { try_files $uri /index.html; }
  }`);
  assert.deepEqual(own(locationFor(server, "/a"), "proxy_pass"), ["$x"]);
  assert.deepEqual(own(locationFor(server, "/b/1"), "proxy_pass"), ["$b"]);
  assert.deepEqual(own(locationFor(server, "/b/1/s"), "proxy_pass"), ["$s"]);
  assert.deepEqual(own(locationFor(server, "/r1"), "proxy_pass"), ["$r"]);
  assert.equal(own(locationFor(server, "/a/b"), "proxy_pass"), undefined);
  assert.equal(bytes("2064000"), 2064000);
  assert.equal(bytes("64k"), 65536);
});

/**
 * Every URL setting the web bundle reads, the source file holding its default,
 * and the CSP directive a browser checks it against. Sprites and the logo are
 * also fetched by the service worker (connect-src).
 */
const WEB_URL_SETTINGS = [
  {
    env: "VITE_GRAPHQL_URL",
    arg: "GRAPHQL_URL",
    file: "packages/pokedex/src/config.ts",
    directives: ["connect-src"],
  },
  {
    env: "VITE_POKEAPI_BASE_URL",
    arg: "POKEAPI_BASE_URL",
    file: "packages/pokedex/src/config.ts",
    directives: ["connect-src"],
  },
  {
    env: "VITE_SPRITE_BASE_URL",
    arg: "SPRITE_BASE_URL",
    file: "packages/pokedex/src/config.ts",
    directives: ["img-src", "connect-src"],
  },
  {
    env: "VITE_LOGO_URL",
    arg: "LOGO_URL",
    file: "packages/pokedex/src/config.ts",
    directives: ["img-src", "connect-src"],
  },
  {
    env: "VITE_VISUAL_INDEX_URL",
    arg: "VISUAL_INDEX_URL",
    file: "packages/pokedex/src/config.ts",
    directives: ["connect-src"],
  },
  {
    env: "VITE_COMPARE_REMOTE_URL",
    arg: "COMPARE_REMOTE_URL",
    file: "packages/pokedex/src/config.ts",
    directives: ["script-src"],
  },
  {
    env: "VITE_MAP_TILE_URL",
    arg: "MAP_TILE_URL",
    file: "packages/pokedex/src/features/nearby/nearbyConfig.ts",
    directives: ["img-src"],
  },
  {
    env: "VITE_GEOCODER_URL",
    arg: "GEOCODER_URL",
    file: "packages/pokedex/src/features/nearby/nearbyConfig.ts",
    directives: ["connect-src"],
  },
];

/** The default the source falls back to: a literal in the export that reads the setting, or a constant it names. */
function sourceDefault(file, env) {
  const text = read(file);
  const at = text.indexOf(env, text.indexOf("\n", text.indexOf("*/")));
  assert.ok(at > 0, `${file} reads ${env}`);
  const end = text.indexOf("\nexport ", at);
  const statement = text.slice(at, end < 0 ? undefined : end);
  const literal = statement.match(/'(https?:\/\/[^']+)'/);
  if (literal) return literal[1];
  for (const [, name] of statement.matchAll(/\b([A-Z][A-Z0-9_]+)\b/g)) {
    const c = text.match(new RegExp(`const ${name}\\s*=\\s*'([^']+)'`));
    if (c) return c[1];
  }
  return "";
}

/** The value the web image builds with: compose's build arg, else the Dockerfile's ARG; empty, the source default. */
function builtValue({ env, arg, file }) {
  const dockerfile = read("packages/pokedex/Dockerfile");
  if (!dockerfile.includes(`${env}="\${${arg}}"`))
    return sourceDefault(file, env);
  const composeArg = compose().services.web.build.args?.[arg];
  const value =
    composeArg !== undefined
      ? String(composeArg).replace(/^\$\{\w+:-(.*)\}$/, "$1")
      : (dockerfile
          .match(new RegExp(`^ARG ${arg}=(\\S*)`, "m"))?.[1]
          ?.replace(/^"(.*)"$/, "$1") ?? "");
  // The app treats an empty setting as unset (`|| default`).
  return value || sourceDefault(file, env);
}

/** VITE_* the web build stage sets with ENV, so the build and csp.mjs both see them. */
function webBuildEnv() {
  const dockerfile = read("packages/pokedex/Dockerfile");
  const build = dockerfile.slice(0, dockerfile.lastIndexOf("\nFROM "));
  const envText = [...build.matchAll(/^ENV (?:[^\n]*\\\n)*[^\n]*/gm)]
    .map((m) => m[0])
    .join("\n");
  return Object.fromEntries(
    WEB_URL_SETTINGS.filter((s) =>
      envText.includes(`${s.env}="\${${s.arg}}"`),
    ).map((s) => [s.env, builtValue(s)]),
  );
}

/** Whether a CSP directive (or default-src) lets the page reach this URL. */
function cspAllows(csp, directive, url) {
  const directives = Object.fromEntries(
    csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]),
  );
  const sources = directives[directive] ?? directives["default-src"];
  if (!/^https?:\/\//.test(url)) return sources.includes("'self'");
  const { protocol, host } = new URL(url.replace(/\{[^}]+\}/g, "x"));
  return sources.some((s) => {
    const m = s.match(/^(https?:)\/\/(\*\.)?([^/]+)\/?$/);
    if (!m || m[1] !== protocol) return false;
    return m[2] ? host.endsWith("." + m[3]) : host === m[3];
  });
}

test("the web CSP allows every external origin the web build uses", async () => {
  const { policy } = await import("./web/csp.mjs");
  // csp.mjs runs in the build stage after the build, seeing only the VITE_* set there with ENV.
  const csp = policy("<html></html>", webBuildEnv());
  for (const setting of WEB_URL_SETTINGS) {
    const url = builtValue(setting);
    if (!url || url === "none") continue;
    for (const directive of setting.directives)
      assert.ok(
        cspAllows(csp, directive, url),
        `${setting.env}=${url} is blocked by ${directive}: ${csp}`,
      );
  }
  // A new external default in these files needs a row above (and a CSP source); comments and links in markup are not fetched.
  for (const file of new Set(WEB_URL_SETTINGS.map((s) => s.file))) {
    const known = WEB_URL_SETTINGS.filter((s) => s.file === file).map((s) =>
      sourceDefault(file, s.env),
    );
    const code = read(file)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|\s)\/\/[^\n]*/g, "$1");
    for (const [, url] of code.matchAll(/(?<!href=")(https?:\/\/[^\s'"`]+)/g))
      assert.ok(
        known.some(
          (k) =>
            k &&
            new URL(k.replace(/\{[^}]+\}/g, "x")).origin ===
              new URL(url.replace(/\{[^}]+\}/g, "x")).origin,
        ),
        `${file} uses ${url}; add its setting to WEB_URL_SETTINGS`,
      );
  }
});

test("the web CSP follows the map and geocoder settings the build is given", async () => {
  const { policy } = await import("./web/csp.mjs");
  const custom = policy("<html></html>", {
    VITE_MAP_TILE_URL: "https://{s}.tiles.example.com/{z}/{x}/{y}.png",
    VITE_GEOCODER_URL: "https://geo.example.org/search/",
  });
  assert.ok(
    cspAllows(custom, "img-src", "https://a.tiles.example.com/1/2/3.png"),
  );
  assert.ok(
    cspAllows(custom, "connect-src", "https://geo.example.org/search?q=x"),
  );
  assert.ok(
    !cspAllows(custom, "img-src", "https://tile.openstreetmap.org/1/2/3.png"),
  );
  assert.ok(
    !cspAllows(
      custom,
      "connect-src",
      "https://nominatim.openstreetmap.org/search",
    ),
  );
  // Same-origin settings and "none" add nothing.
  const local = policy("<html></html>", {
    VITE_MAP_TILE_URL: "none",
    VITE_GEOCODER_URL: "/geocoder",
  });
  assert.doesNotMatch(local, /openstreetmap|geocoder/);
});

test("the web CSP still takes the old REACT_APP_ names for one release, and VITE_ wins", async () => {
  const { policy } = await import("./web/csp.mjs");
  const legacy = policy("<html></html>", {
    REACT_APP_MAP_TILE_URL: "https://{s}.tiles.example.com/{z}/{x}/{y}.png",
    REACT_APP_GEOCODER_URL: "https://geo.example.org/search/",
  });
  assert.ok(
    cspAllows(legacy, "img-src", "https://a.tiles.example.com/1/2/3.png"),
  );
  assert.ok(
    cspAllows(legacy, "connect-src", "https://geo.example.org/search?q=x"),
  );
  const both = policy("<html></html>", {
    VITE_MAP_TILE_URL: "https://tiles.new.example/{z}/{x}/{y}.png",
    REACT_APP_MAP_TILE_URL: "https://tiles.old.example/{z}/{x}/{y}.png",
    VITE_GEOCODER_URL: "",
    REACT_APP_GEOCODER_URL: "https://geo.old.example/",
  });
  assert.ok(cspAllows(both, "img-src", "https://tiles.new.example/1/2/3.png"));
  assert.ok(!cspAllows(both, "img-src", "https://tiles.old.example/1/2/3.png"));
  // An empty VITE_ setting is set: the default applies, not the old name.
  assert.ok(
    cspAllows(
      both,
      "connect-src",
      "https://nominatim.openstreetmap.org/search",
    ),
  );
  assert.ok(!cspAllows(both, "connect-src", "https://geo.old.example/x"));
});

test("the settings csp.mjs reads are build args the web build and csp.mjs both get", () => {
  const csp = read("deploy/web/csp.mjs");
  const dockerfile = read("packages/pokedex/Dockerfile");
  const args = compose().services.web.build.args;
  const read_ = [
    ...new Set([...csp.matchAll(/env\.(VITE_\w+)/g)].map((m) => m[1])),
  ];
  assert.ok(read_.length >= 2, "csp.mjs reads the map and geocoder settings");
  const env = webBuildEnv();
  for (const name of read_) {
    const setting = WEB_URL_SETTINGS.find((s) => s.env === name);
    assert.ok(setting, `${name} is in WEB_URL_SETTINGS`);
    assert.match(
      dockerfile,
      new RegExp(`^ARG ${setting.arg}=`, "m"),
      `the Dockerfile has ARG ${setting.arg}`,
    );
    assert.ok(
      name in env,
      `the build stage sets ${name} with ENV, so csp.mjs sees it too`,
    );
    assert.match(
      String(args?.[setting.arg] ?? ""),
      new RegExp(`^\\$\\{WEB_${setting.arg}:-`),
      `compose passes ${setting.arg} from WEB_${setting.arg}`,
    );
  }
});

/** Every environment variable pokedex-api reads, with its default when it is an integer. */
function apiSettings() {
  const config = read("packages/pokedex-api/src/config.ts");
  const body = config.slice(config.indexOf("export function loadConfig"));
  const names = new Map();
  for (const [, name] of body.matchAll(/env\.([A-Z][A-Z0-9_]+)/g))
    names.set(name, undefined);
  for (const [, name, fallback] of body.matchAll(
    /int\(env, '([A-Z0-9_]+)', ([^,]+),/g,
  ))
    names.set(name, Function(`return (${fallback.replace(/_/g, "")})`)());
  return names;
}

test("compose passes every setting pokedex-api reads, with the code's own defaults", () => {
  const settings = apiSettings();
  assert.ok(
    settings.size >= 25 &&
      settings.has("TRUST_PROXY_HOPS") &&
      settings.has("OPS_TOKEN"),
    "found the api's settings",
  );
  const env = compose().services.api.environment;
  for (const [name, fallback] of settings) {
    assert.ok(
      name in env,
      `${name} is read by the api but not set in compose.yaml (so deploy/.env cannot change it)`,
    );
    const m = String(env[name]).match(/^\$\{(\w+):-(.*)\}$/);
    if (m && fallback !== undefined && name !== "TRUST_PROXY_HOPS")
      assert.equal(
        Number(m[2]),
        fallback,
        `${name} defaults to ${fallback} in the api, ${m[2]} in compose`,
      );
  }
  // nginx is one proxy in front of the api: its X-Forwarded-For entry is the real client.
  assert.match(String(env.TRUST_PROXY_HOPS), /^\$\{TRUST_PROXY_HOPS:-1\}$|^1$/);
  assert.match(
    read("deploy/web/nginx.conf"),
    /proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;/,
  );
  for (const secret of ["CLIENT_ID_SECRET", "OPS_TOKEN"])
    assert.equal(
      env[secret],
      `\${${secret}:-}`,
      `${secret} comes only from deploy/.env`,
    );
});

test("the Ops page can be built out, and .env.example says to when OPS_TOKEN is set", () => {
  // The web app reads VITE_OPS (config.ts: "0" hides the Ops nav and route).
  assert.match(
    read("packages/pokedex/src/config.ts"),
    /OPS_AVAILABLE[^\n]*import\.meta\.env\.VITE_OPS !== '0'/,
  );
  const dockerfile = read("packages/pokedex/Dockerfile");
  assert.match(
    dockerfile,
    /^ARG OPS=1$/m,
    "the Dockerfile has ARG OPS, on by default",
  );
  assert.match(
    dockerfile,
    /VITE_OPS="\$\{OPS\}"/,
    "the build passes OPS to the app as VITE_OPS",
  );
  assert.equal(
    compose().services.web.build.args.OPS,
    "${WEB_OPS:-1}",
    "compose passes OPS from WEB_OPS, on by default",
  );
  const example = read("deploy/.env.example");
  assert.match(example, /^WEB_OPS=1$/m);
  // Compose cannot derive one setting from another: the OPS_TOKEN notes tell the operator.
  const tokenBlock = example.slice(
    example.lastIndexOf("\n\n", example.indexOf("\nOPS_TOKEN=")),
    example.indexOf("\nOPS_TOKEN=") + 1,
  );
  assert.match(
    tokenBlock,
    /WEB_OPS=0/,
    "the OPS_TOKEN notes say to set WEB_OPS=0 with it",
  );
});
