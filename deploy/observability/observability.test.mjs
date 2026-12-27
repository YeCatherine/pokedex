// Checks the observability stack's files against each other and against the
// code whose spans they read: the collector's dimensions are the attributes
// services/search sets, every metric the rules and the dashboard query is one
// the collector produces, every port and host name lines up, and the stack
// stays behind its compose profile. Run: node --test deploy/observability/observability.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OBS = dirname(fileURLToPath(import.meta.url));
const ROOT = join(OBS, "..", "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const { parse } = createRequire(import.meta.url)("yaml");

const compose = parse(read("deploy/observability/compose.yaml"), {
  merge: true,
});
const collector = parse(read("deploy/observability/otel-collector.yaml"));
const tempo = parse(read("deploy/observability/tempo.yaml"));
const prometheus = parse(
  read("deploy/observability/prometheus/prometheus.yml"),
);
const rules = parse(read("deploy/observability/prometheus/rules/llm.yml"));
const datasources = parse(
  read(
    "deploy/observability/grafana/provisioning/datasources/datasources.yaml",
  ),
);
const dashboard = JSON.parse(
  read("deploy/observability/grafana/dashboards/pokedex-llm.json"),
);

/** The span attributes every model call carries, read from the code that sets them. */
function modelCallAttributes() {
  const telemetry = read(
    "services/search/src/pokedex_search/gateway/telemetry.py",
  );
  const names = new Set(
    [...telemetry.matchAll(/set_attribute\("([^"]+)"/g)].map((m) => m[1]),
  );
  const fallback = telemetry.match(/^FALLBACK = "([^"]+)"/m);
  assert.ok(fallback, "telemetry.py defines FALLBACK");
  names.add(fallback[1]);
  return names;
}

/** Prometheus label for an OpenTelemetry attribute (the exporter's underscore escaping). */
const label = (attribute) => attribute.replace(/[^a-zA-Z0-9_]/g, "_");

/** The token and cost totals, and the span attribute each one adds up. */
const totals = collector.connectors.signal_to_metrics?.spans ?? [];
const sourceOf = (spec) =>
  spec.sum.value.match(/^Double\(attributes\["([^"]+)"\]\)$/)?.[1];

/** Metric names the collector exports, derived from its connector config. */
function exportedMetrics() {
  const span = collector.connectors.spanmetrics;
  assert.equal(span.histogram.unit, "ms");
  const base = label(span.namespace);
  const metrics = new Set([`${base}_calls_total`]);
  for (const suffix of ["bucket", "sum", "count"])
    metrics.add(`${base}_duration_milliseconds_${suffix}`);
  for (const { name } of totals) metrics.add(`${label(name)}_total`);
  return metrics;
}

const recorded = new Set(
  rules.groups.flatMap((g) =>
    g.rules.filter((r) => r.record).map((r) => r.record),
  ),
);

/** Every metric name a PromQL expression uses (identifiers followed by a selector, range or end). */
function metricsIn(expr) {
  const functions = new Set([
    "sum",
    "rate",
    "increase",
    "histogram_quantile",
    "by",
    "or",
    "vector",
    "and",
    "on",
    "without",
  ]);
  const names = new Set();
  const stripped = expr
    .replace(/\{[^}]*\}/g, (m) => m.replace(/[a-z_:]+/g, " "))
    .replace(/"[^"]*"/g, "");
  for (const [, name] of stripped.matchAll(
    /([a-zA-Z_:][a-zA-Z0-9_:]*)\s*(?=[\s[{)]|$)/g,
  )) {
    if (
      !functions.has(name) &&
      !/^\$__/.test(name) &&
      !/^(le|gen_ai_\w+|pokedex_fallback|status_code)$/.test(name)
    )
      names.add(name);
  }
  return names;
}

/** Labels a PromQL expression filters or groups on. */
function labelsIn(expr) {
  const labels = new Set();
  for (const [, inner] of expr.matchAll(/\{([^}]*)\}/g))
    for (const [, l] of inner.matchAll(/([a-zA-Z_]\w*)\s*(?:=~|!~|!=|=)/g))
      labels.add(l);
  for (const [, inner] of expr.matchAll(/\bby\s*\(([^)]*)\)/g))
    for (const l of inner.split(",")) labels.add(l.trim());
  return labels;
}

const dashboardExprs = () =>
  dashboard.panels.flatMap((p) =>
    p.targets.filter((t) => t.expr).map((t) => t.expr),
  );
const ruleExprs = () => rules.groups.flatMap((g) => g.rules.map((r) => r.expr));

test("every service is behind the observability profile, pinned, limited, and published on loopback only", () => {
  const services = Object.entries(compose.services);
  assert.deepEqual(services.map(([n]) => n).sort(), [
    "grafana",
    "otel-collector",
    "prometheus",
    "tempo",
  ]);
  const hostPorts = [];
  for (const [name, service] of services) {
    assert.deepEqual(
      service.profiles,
      ["observability"],
      `${name} is not behind the profile`,
    );
    assert.match(
      service.image,
      /:v?[0-9][\w.-]*$/,
      `${name} image is not pinned to a version`,
    );
    assert.ok(service.restart, `${name} has no restart policy`);
    assert.ok(
      service.deploy?.resources?.limits?.memory,
      `${name} has no memory limit`,
    );
    assert.deepEqual(service.cap_drop, ["ALL"], `${name} keeps capabilities`);
    for (const port of service.ports ?? []) {
      const m = String(port).match(/^127\.0\.0\.1:\$\{(\w+):-(\d+)\}:(\d+)$/);
      assert.ok(
        m,
        `${name} publishes ${port} beyond loopback or without a default`,
      );
      hostPorts.push(Number(m[2]));
    }
  }
  assert.equal(
    new Set(hostPorts).size,
    hostPorts.length,
    "two services share a host port",
  );
  for (const port of hostPorts)
    assert.ok(port >= 7270 && port <= 7279, `${port} is outside 7270-7279`);
  assert.equal(
    compose.name,
    undefined,
    "a top-level name would rename the main stack when the files are merged",
  );
});

test("every file a container mounts is in the repository", () => {
  for (const [name, service] of Object.entries(compose.services)) {
    for (const volume of service.volumes ?? []) {
      const source = String(volume).split(":")[0];
      if (!source.startsWith(".")) continue; // a named volume
      assert.ok(
        existsSync(join(OBS, source)),
        `${name} mounts ${source}, which does not exist`,
      );
    }
  }
});

test("the collector receives OTLP where compose and the services send it", () => {
  const ports = compose.services["otel-collector"].ports.map((p) =>
    Number(String(p).split(":").pop()),
  );
  assert.equal(
    Number(collector.receivers.otlp.protocols.grpc.endpoint.split(":").pop()),
    4317,
  );
  assert.equal(
    Number(collector.receivers.otlp.protocols.http.endpoint.split(":").pop()),
    4318,
  );
  assert.deepEqual(ports.sort(), [4317, 4318]);
  // deploy/.env.example tells the main stack where to send spans: this service, this port.
  const example = read("deploy/.env.example").match(
    /e\.g\. (http:\/\/[\w-]+:\d+)/,
  );
  assert.ok(example, ".env.example names a collector");
  const url = new URL(example[1]);
  assert.ok(
    compose.services[url.hostname],
    `${url.hostname} is not a service here`,
  );
  assert.equal(Number(url.port), 4318);
});

test("traces go from the collector to Tempo, and Prometheus scrapes the collector's metrics", () => {
  const [host, port] = collector.exporters["otlp/tempo"].endpoint.split(":");
  assert.ok(
    compose.services[host],
    `the collector sends traces to ${host}, which is not a service`,
  );
  assert.equal(
    Number(
      tempo.distributor.receivers.otlp.protocols.grpc.endpoint.split(":").pop(),
    ),
    Number(port),
  );
  const tempoHttp = tempo.server.http_listen_port;
  assert.equal(
    Number(compose.services.tempo.ports[0].split(":").pop()),
    tempoHttp,
  );
  const promPort = collector.exporters.prometheus.endpoint.split(":").pop();
  const targets = prometheus.scrape_configs.flatMap((s) =>
    s.static_configs.flatMap((c) => c.targets),
  );
  assert.ok(
    targets.includes(`otel-collector:${promPort}`),
    `Prometheus does not scrape otel-collector:${promPort}`,
  );
  const ds = Object.fromEntries(datasources.datasources.map((d) => [d.uid, d]));
  assert.equal(new URL(ds.tempo.url).port, String(tempoHttp));
  assert.equal(new URL(ds.prometheus.url).hostname, "prometheus");
});

test("the pipelines use only components that are defined, and every component is used", () => {
  const defined = {
    receivers: new Set([
      ...Object.keys(collector.receivers),
      ...Object.keys(collector.connectors),
    ]),
    processors: new Set(Object.keys(collector.processors)),
    exporters: new Set([
      ...Object.keys(collector.exporters),
      ...Object.keys(collector.connectors),
    ]),
  };
  const used = new Set();
  for (const [name, pipeline] of Object.entries(collector.service.pipelines)) {
    for (const kind of ["receivers", "processors", "exporters"]) {
      for (const component of pipeline[kind] ?? []) {
        assert.ok(
          defined[kind].has(component),
          `${name} uses undefined ${kind} ${component}`,
        );
        used.add(component);
      }
    }
  }
  for (const component of [
    ...Object.keys(collector.receivers),
    ...Object.keys(collector.processors),
    ...Object.keys(collector.exporters),
    ...Object.keys(collector.connectors),
  ])
    assert.ok(
      used.has(component),
      `${component} is defined but no pipeline uses it`,
    );
});

test("the LLM metrics are built from the agreed GenAI attributes, which the search service sets", () => {
  const attributes = modelCallAttributes();
  const agreed = [
    "gen_ai.operation.name",
    "gen_ai.provider.name",
    "gen_ai.request.model",
    "pokedex.fallback",
  ];
  const dimensions = collector.connectors.spanmetrics.dimensions.map(
    (d) => d.name,
  );
  assert.deepEqual(dimensions, agreed);
  for (const name of [
    ...dimensions,
    "gen_ai.usage.input_tokens",
    "gen_ai.usage.output_tokens",
    "pokedex.llm.cost_usd",
  ])
    assert.ok(attributes.has(name), `services/search never sets ${name}`);
  for (const spec of totals) {
    assert.ok(
      attributes.has(sourceOf(spec)),
      `${spec.name} sums ${sourceOf(spec)}, which no span has`,
    );
    for (const a of spec.attributes)
      assert.ok(attributes.has(a.key), `${spec.name} groups by unset ${a.key}`);
  }
  // Only model-call spans feed the metrics: the filter drops spans without a provider.
  assert.match(
    collector.processors["filter/model-calls"].traces.span[0],
    /attributes\["gen_ai\.provider\.name"\] == nil/,
  );
  assert.ok(
    collector.service.pipelines["traces/model-calls"].processors.includes(
      "filter/model-calls",
    ),
  );
});

test("every metric and label the rules and the dashboard query exists", () => {
  const exported = exportedMetrics();
  const dimensionLabels = new Set(
    collector.connectors.spanmetrics.dimensions.map((d) => label(d.name)),
  );
  const known = new Set([...dimensionLabels, "le", "status_code"]);
  for (const expr of [...ruleExprs(), ...dashboardExprs()]) {
    for (const metric of metricsIn(expr))
      assert.ok(
        exported.has(metric) || recorded.has(metric),
        `${metric} (in ${expr.trim()}) is neither exported nor recorded`,
      );
    for (const l of labelsIn(expr))
      assert.ok(
        known.has(l),
        `label ${l} (in ${expr.trim()}) is not on any exported metric`,
      );
  }
});

test("one alert: p95 model-call latency above a budget, for long enough not to flap", () => {
  const alerts = rules.groups.flatMap((g) => g.rules.filter((r) => r.alert));
  assert.equal(alerts.length, 1);
  const [alert] = alerts;
  const p95 = rules.groups
    .flatMap((g) => g.rules)
    .find((r) => r.record === alert.expr.split(">")[0].trim());
  assert.ok(p95, "the alert reads a recorded series");
  assert.match(p95.expr, /histogram_quantile\(0\.95,/);
  const budget = Number(alert.expr.split(">")[1]);
  assert.ok(
    budget > 0 && budget < 20000,
    `budget ${budget} ms must be below the api's 20 s answer timeout`,
  );
  assert.match(alert.for, /^\d+m$/);
  assert.match(alert.annotations.summary, new RegExp(`${budget}`));
});

test("the dashboard shows requests, p50/p95 per provider, tokens, fallback, errors and an estimated cost", () => {
  const titles = dashboard.panels.map((p) => p.title.toLowerCase());
  for (const needed of [
    "requests",
    "p50 / p95 by provider",
    "tokens per call",
    "fallback rate",
    "error rate",
    "estimated cost",
  ])
    assert.ok(
      titles.some((t) => t.includes(needed)),
      `no panel for ${needed}`,
    );
  const latency = dashboard.panels.find((p) =>
    p.title.toLowerCase().includes("p50 / p95"),
  );
  const exprs = latency.targets.map((t) => t.expr).join(" ");
  assert.match(exprs, /histogram_quantile\(0\.50/);
  assert.match(exprs, /histogram_quantile\(0\.95/);
  assert.match(exprs, /by \(le, gen_ai_provider_name\)/);
  const cost = dashboard.panels.find((p) => p.title === "Estimated cost");
  assert.match(cost.description, /estimate/i);
  assert.match(cost.description, /\$0/);
  // Datasources referenced by the panels are the provisioned ones.
  const uids = new Set(datasources.datasources.map((d) => d.uid));
  for (const p of dashboard.panels)
    assert.ok(
      uids.has(p.datasource.uid),
      `${p.title} uses an unknown datasource`,
    );
  // The home dashboard Grafana opens is this file.
  const home =
    compose.services.grafana.environment
      .GF_DASHBOARDS_DEFAULT_HOME_DASHBOARD_PATH;
  assert.equal(home.split("/").pop(), "pokedex-llm.json");
});

test("the estimated cost uses the service's price table, where local models are free", () => {
  const telemetry = read(
    "services/search/src/pokedex_search/gateway/telemetry.py",
  );
  assert.match(
    telemetry,
    /LOCAL_PROVIDERS = frozenset\(\{"ollama", "llamacpp", "vllm", "transformersjs"\}\)/,
  );
  assert.equal(
    sourceOf(totals.find((t) => t.name === "pokedex.llm.cost_usd")),
    "pokedex.llm.cost_usd",
  );
});

test("tokens and cost reach Prometheus as running totals", () => {
  // The connector emits what each batch added; without these two settings the
  // exporter shows the last batch as the total, or a gauge without _total.
  const pipelines = Object.values(collector.service.pipelines).filter((p) =>
    p.receivers.includes("signal_to_metrics"),
  );
  assert.ok(pipelines.length, "no pipeline takes the totals to Prometheus");
  for (const p of pipelines) {
    assert.ok(p.exporters.includes("prometheus"));
    assert.equal(p.processors[0], "delta_to_cumulative");
  }
  for (const spec of totals)
    assert.equal(spec.sum.monotonic, true, `${spec.name} is not a counter`);
  // The sum connector counts a value once per attribute it groups by.
  assert.ok(!("sum" in collector.connectors), "the sum connector doubles");
});

test("a healthy provider has a fallback and an error rate of 0, not an empty panel", () => {
  // Without a single failure the numerator has no series, and nothing / n is nothing.
  const ratios = [...ruleExprs(), ...dashboardExprs()].filter(
    (e) =>
      /pokedex_fallback="true"|STATUS_CODE_ERROR"/.test(e) &&
      !/status_code!=/.test(e),
  );
  assert.ok(ratios.length >= 4, "the rate expressions were not found");
  for (const expr of ratios)
    assert.match(expr, /\bor\b/, `empty when nothing failed: ${expr}`);
});
