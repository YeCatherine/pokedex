#!/usr/bin/env node
/**
 * One command to see the Pokédex running, and the browser opens on it.
 *
 *   pnpm dev            real data (PokeAPI), every service, the web app in
 *                       development mode, then opens the app and the Ops
 *                       dashboard. Uses the local model when Ollama has it.
 *   pnpm dev:offline    the same on the 30 invented fixture creatures
 *                       (no network needed).
 *   pnpm start          production build of the web app, served locally,
 *                       on the same services (real data).
 *
 * In a terminal it shows a live panel (scripts/dev-ui.mjs, Ink): every
 * service with its state and URL, and keys to open the app (a), the Ops
 * dashboard (o), GraphQL (g), see logs (l) or quit (q). Service output
 * goes to .stack/logs/. --plain prints lines instead (CI, pipes).
 *
 * Flags: --offline, --prod, --no-open, --no-llm, --plain. Ctrl-C stops everything.
 * Services: scripts/stack.mjs (pnpm stack). Ports: scripts/ports.mjs, shared
 * with pnpm stack; move any with STACK_<NAME>_PORT (e.g. STACK_DROPS_PORT).
 */
import { spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stackPorts } from "./ports.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const LOCAL_MODEL = "qwen3:1.7b";

/** What to run for the given flags; pure, so it is tested without starting anything. */
export function plan(argv, { ollamaModels = [], env = process.env } = {}) {
  const PORTS = stackPorts(env);
  const has = (f) => argv.includes(`--${f}`);
  const offline = has("offline");
  const prod = has("prod");
  const llm =
    !has("no-llm") && ollamaModels.includes(LOCAL_MODEL)
      ? `ollama:${LOCAL_MODEL}`
      : null;
  const webPort = prod ? PORTS.prod : PORTS.web;
  const api = `http://127.0.0.1:${PORTS.api}`;
  const app = `http://localhost:${webPort}/pokedex/`;
  const webEnv = {
    REACT_APP_GRAPHQL_URL: `${api}/graphql`,
    REACT_APP_POKEAPI_BASE_URL: `${api}/api/v2/`,
    REACT_APP_DROPS: "1",
    // Offline, everything about the catalogue comes from the fixtures server,
    // like the e2e builds: never the real tables the dev server ships.
    ...(offline
      ? {
          REACT_APP_SPRITE_BASE_URL: `http://127.0.0.1:${PORTS.fixtures}/sprites/pokemon`,
          REACT_APP_LOGO_URL: `http://127.0.0.1:${PORTS.fixtures}/fixtures/logo.svg`,
          REACT_APP_VISUAL_INDEX_URL: `http://127.0.0.1:${PORTS.fixtures}/fixtures/visual-index.json`,
          REACT_APP_SPECIES_NAMES_URL: `http://127.0.0.1:${PORTS.fixtures}/fixtures/species-names.json`,
        }
      : {}),
  };
  const local = (p) => `http://127.0.0.1:${p}`;
  const services = [
    ...(offline
      ? [
          {
            name: "fixtures",
            role: "30 invented creatures (offline catalogue)",
            url: `${local(PORTS.fixtures)}/api/v2/`,
            health: `${local(PORTS.fixtures)}/api/v2/pokemon-species?limit=1`,
          },
        ]
      : []),
    {
      name: "search",
      role: `Python: retrieval + grounded answers${llm ? ` (${llm})` : ""}`,
      url: `${local(PORTS.search)}/health`,
      health: `${local(PORTS.search)}/health`,
    },
    {
      name: "drops",
      role: "Rust: drops nearby",
      url: `${local(PORTS.drops)}/health`,
      health: `${local(PORTS.drops)}/health`,
    },
    {
      name: "api",
      role: "NestJS gateway: GraphQL + REST",
      url: `${api}/graphql`,
      health: `${api}/health/ready`,
    },
    {
      name: "web",
      role: prod ? "web app (production build)" : "web app (Vite dev server)",
      url: app,
      health: app,
    },
  ];
  return {
    mode: prod ? "production build" : "development",
    data: offline ? "fixtures (30 invented creatures)" : "PokeAPI (real data)",
    llm,
    stackArgs: [...(offline ? [] : ["--live"]), ...(llm ? ["--llm", llm] : [])],
    stackEnv: {
      CORS_ORIGINS: [webPort]
        .flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`])
        .join(","),
    },
    webPort,
    webEnv,
    web: prod
      ? {
          build: [
            "pnpm",
            ["--filter", "@monorepo/pokemon-app", "exec", "vite", "build"],
          ],
          serve: [
            "pnpm",
            [
              "--filter",
              "@monorepo/pokemon-app",
              "exec",
              "vite",
              "preview",
              "--port",
              String(webPort),
              "--strictPort",
            ],
          ],
        }
      : {
          serve: [
            "pnpm",
            [
              "--filter",
              "@monorepo/pokemon-app",
              "exec",
              "vite",
              "--port",
              String(webPort),
              "--strictPort",
            ],
          ],
        },
    open: has("no-open") ? [] : [app, `${app}ops`],
    plain: has("plain"),
    services,
    links: [
      { key: "a", label: "app", url: app },
      { key: "o", label: "Ops dashboard", url: `${app}ops` },
      { key: "g", label: "GraphQL", url: `${api}/graphql` },
    ],
    urls: { app, ops: `${app}ops`, api: `${api}/graphql` },
  };
}

/**
 * Runs a build step to its end without blocking the event loop, so the Ink
 * panel keeps drawing and answering q / Ctrl-C while it runs. Resolves true
 * on exit code 0, false on any other exit, a signal or a missing command.
 * `onSpawn(child)` hands the child over so quitting can stop it.
 */
export function runToExit(cmd, args, { onSpawn, ...options } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, options);
    onSpawn?.(child);
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url, ms, ok = (res) => res.status === 200) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (ok(await fetch(url, { signal: AbortSignal.timeout(2000) })))
        return true;
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  return false;
}

async function ollamaModels() {
  try {
    const res = await fetch("http://127.0.0.1:11434/api/tags", {
      signal: AbortSignal.timeout(1500),
    });
    return ((await res.json()).models || []).map((m) => m.name);
  } catch {
    return [];
  }
}

const openUrl = (u) => {
  const opener =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "start"
        : "xdg-open";
  spawn(opener, [u], {
    stdio: "ignore",
    detached: true,
    shell: process.platform === "win32",
  }).unref();
};

async function probe(url) {
  try {
    return (
      (await fetch(url, { signal: AbortSignal.timeout(1500) })).status === 200
    );
  } catch {
    return false;
  }
}

async function main() {
  const p = plan(process.argv.slice(2), { ollamaModels: await ollamaModels() });
  const ui = process.stdout.isTTY && !p.plain;
  const answers = p.llm
    ? `local model ${p.llm}`
    : "catalogue facts (start Ollama with qwen3:1.7b for model answers)";
  const subtitle = `${p.mode} · data: ${p.data} · answers: ${answers}`;
  const logs = join(ROOT, ".stack/logs");
  mkdirSync(logs, { recursive: true });
  const children = [];
  let failed = "";
  const stop = (code) => {
    for (const c of children.reverse())
      if (c.exitCode === null) c.kill("SIGTERM");
    process.exit(code);
  };
  process.on("SIGINT", () => stop(0));
  process.on("SIGTERM", () => stop(0));
  const say = (line) => {
    if (!ui) console.log(line);
  };
  // In the panel, child output goes to log files so it cannot tear the screen.
  const io = (name) =>
    ui
      ? [
          "ignore",
          openSync(join(logs, `${name}.log`), "w"),
          openSync(join(logs, `${name}.log`), "a"),
        ]
      : "inherit";
  // The build step running now; the panel shows it as a row the moment it
  // starts and drops it when it ends.
  let building = "";
  let showBuilding = () => {};
  const setBuilding = (label) => {
    building = label;
    showBuilding(label);
  };
  const runBuild = async (name, cmd, args, env = {}) => {
    setBuilding(name);
    const ok = await runToExit(cmd, args, {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: io(`${name}-build`),
      onSpawn: (child) => children.push(child),
    });
    setBuilding("");
    return ok;
  };
  const run = (name, cmd, args, env = {}) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: io(name),
    });
    children.push(child);
    child.on("exit", (code) => {
      if (code && code !== 0) {
        failed = `${name} exited with ${code}; see ${join(logs, `${name}.log`)}`;
        if (!ui) {
          console.error(`✘ ${failed}`);
          stop(code);
        }
      }
    });
  };

  let panel = null;
  if (ui) {
    const [
      { default: React, useEffect, useState },
      { render },
      { DevPanel, renderPanel },
    ] = await Promise.all([
      import("react"),
      import("ink"),
      import("./dev-ui.mjs"),
    ]);
    const App = () => {
      const [states, setStates] = useState({});
      const [message, setMessage] = useState("");
      const [step, setStep] = useState(building);
      useEffect(() => {
        showBuilding = setStep;
        setStep(building);
        let opened = false;
        const id = setInterval(async () => {
          const next = {};
          for (const s of p.services)
            next[s.name] = (await probe(s.health))
              ? "ready"
              : failed.startsWith(s.name)
                ? "down"
                : "starting";
          setStates(next);
          if (failed) setMessage(`✘ ${failed}`);
          if (!opened && p.services.every((s) => next[s.name] === "ready")) {
            opened = true;
            p.open.forEach(openUrl);
            if (p.open.length)
              setMessage(
                "Opened the app and the Ops dashboard in your browser.",
              );
          }
        }, 1000);
        return () => clearInterval(id);
      }, []);
      return React.createElement(DevPanel, {
        title: "Pokédex",
        subtitle,
        services: p.services,
        states,
        links: p.links,
        logs,
        building: step,
        onOpen: openUrl,
        onQuit: () => stop(0),
        message,
      });
    };
    panel = renderPanel(React.createElement(App), render);
  } else {
    console.log(`Pokédex — ${subtitle}`);
  }

  say("… building the API gateway");
  if (
    !(await runBuild("api", "pnpm", [
      "--filter",
      "@monorepo/pokedex-api",
      "run",
      "build",
    ]))
  ) {
    failed = "api build failed; see .stack/logs/api-build.log";
    if (!ui) stop(1);
    return;
  }
  run(
    "stack",
    process.execPath,
    ["scripts/stack.mjs", ...p.stackArgs],
    p.stackEnv,
  );
  if (
    !(await waitFor(
      `${p.urls.api.replace("/graphql", "")}/health/ready`,
      15 * 60_000,
    ))
  ) {
    failed = failed || "the services did not become ready; see .stack/logs/";
    if (!ui) stop(1);
    return;
  }
  if (p.web.build) {
    say("… building the web app");
    if (!(await runBuild("web", p.web.build[0], p.web.build[1], p.webEnv))) {
      failed = "web build failed; see .stack/logs/web-build.log";
      if (!ui) stop(1);
      return;
    }
  }
  run("web", p.web.serve[0], p.web.serve[1], p.webEnv);
  if (ui) return panel;
  if (!(await waitFor(p.urls.app, 120_000))) {
    console.error(`✘ the web app did not answer at ${p.urls.app}`);
    stop(1);
  }
  console.log(
    `\n✔ App        ${p.urls.app}\n✔ Dashboard  ${p.urls.ops}\n✔ GraphQL    ${p.urls.api}\nCtrl-C stops everything.\n`,
  );
  p.open.forEach(openUrl);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
