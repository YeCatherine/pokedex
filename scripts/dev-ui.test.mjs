import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render } from "ink-testing-library";
import { DevPanel } from "./dev-ui.mjs";

const services = [
  {
    name: "api",
    role: "GraphQL gateway",
    url: "http://127.0.0.1:5204/graphql",
  },
  { name: "web", role: "the app", url: "http://localhost:5201/pokedex/" },
];
const links = [
  { key: "a", label: "app", url: "http://localhost:5201/pokedex/" },
  {
    key: "o",
    label: "Ops dashboard",
    url: "http://localhost:5201/pokedex/ops",
  },
];
const panel = (states, extra = {}) =>
  React.createElement(DevPanel, {
    title: "Pokédex",
    subtitle: "dev",
    services,
    states,
    links,
    logs: ".stack/logs",
    onOpen: () => {},
    onQuit: () => {},
    ...extra,
  });
const tick = () => new Promise((r) => setTimeout(r, 20));

test("shows every service, its state and URL, and the keys", () => {
  const { lastFrame, unmount } = render(
    panel({ api: "ready", web: "starting" }),
  );
  const frame = lastFrame();
  assert.match(
    frame,
    /✔ +api +GraphQL gateway +http:\/\/127\.0\.0\.1:5204\/graphql/,
  );
  assert.match(frame, /… +web/);
  assert.match(frame, /Starting…/);
  assert.match(frame, / a  app/);
  assert.match(frame, / o  Ops dashboard/);
  unmount();
});

test("a key opens its link only once everything is ready", async () => {
  const opened = [];
  const view = render(
    panel({ api: "ready", web: "starting" }, { onOpen: (u) => opened.push(u) }),
  );
  await tick();
  view.stdin.write("a");
  await tick();
  assert.deepEqual(opened, []);
  assert.match(view.lastFrame(), /Not ready yet/);
  view.rerender(
    panel({ api: "ready", web: "ready" }, { onOpen: (u) => opened.push(u) }),
  );
  await tick();
  view.stdin.write("o");
  await tick();
  assert.deepEqual(opened, ["http://localhost:5201/pokedex/ops"]);
  assert.match(view.lastFrame(), /Everything is running/);
  view.unmount();
});

test("q stops everything; a failed service shows ✘", async () => {
  let quit = 0;
  const view = render(
    panel({ api: "down", web: "ready" }, { onQuit: () => quit++ }),
  );
  assert.match(view.lastFrame(), /✘ +api/);
  await tick();
  view.stdin.write("q");
  await tick();
  assert.equal(quit, 1);
});
