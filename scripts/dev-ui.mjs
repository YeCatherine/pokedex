/**
 * The terminal panel `pnpm dev` / `pnpm start` shows (Ink, React for the
 * command line): what is starting, what is ready, where to open it, and
 * one key per action. React 18 like the web app, so the monorepo keeps
 * one React.
 */
import React, { useEffect, useState } from "react";
import { Box, Text, useApp, useInput } from "ink";
import { join } from "node:path";

const h = React.createElement;

const MARK = { starting: "…", ready: "✔", down: "✘" };
const COLOR = { starting: "yellow", ready: "green", down: "red" };

/** One row per service: name, role, state, the URL it answers on. */
function ServiceRow({ service, state }) {
  return h(
    Box,
    null,
    h(Box, { width: 3 }, h(Text, { color: COLOR[state] }, MARK[state])),
    h(Box, { width: 10 }, h(Text, { bold: true }, service.name)),
    h(Box, { width: 46 }, h(Text, { dimColor: true }, service.role)),
    h(Text, { color: "cyan" }, service.url),
  );
}

/**
 * Renders the panel. Ink's own Ctrl-C handling only unmounts the panel and
 * leaves the services running; in raw mode Ctrl-C is a key, not SIGINT, so
 * the panel takes it and quits through `onQuit` like q.
 */
export function renderPanel(tree, render) {
  return render(tree, { exitOnCtrlC: false });
}

/**
 * `states` maps a service name to starting / ready / down. `building`
 * names the build step running now (e.g. "api"), shown as its own row.
 * Keys: a app, o Ops dashboard, g GraphQL, l logs, q / Ctrl-C quit.
 * `onOpen(url)` opens a URL, `onQuit()` stops everything.
 */
export function DevPanel({
  title,
  subtitle,
  services,
  states,
  links,
  logs,
  onOpen,
  onQuit,
  message,
  building,
}) {
  const { exit } = useApp();
  const ready = services.every((s) => states[s.name] === "ready");
  const [note, setNote] = useState("");
  useEffect(() => setNote(message || ""), [message]);
  useInput((input, key) => {
    const link = links.find((l) => l.key === input);
    if (link) {
      if (!ready)
        return setNote(
          `Not ready yet: wait for every ✔ before opening ${link.label}.`,
        );
      onOpen(link.url);
      return setNote(`Opened ${link.label}: ${link.url}`);
    }
    if (input === "l") return setNote(`Logs: ${logs}`);
    if (input === "q" || (key.ctrl && input === "c")) {
      onQuit();
      exit();
    }
  });
  return h(
    Box,
    { flexDirection: "column", paddingX: 1 },
    h(Text, { bold: true, color: "magentaBright" }, title),
    h(Text, { dimColor: true }, subtitle),
    h(
      Box,
      { flexDirection: "column", marginTop: 1 },
      building
        ? h(
            Box,
            { key: "building" },
            h(Box, { width: 3 }, h(Text, { color: "yellow" }, MARK.starting)),
            h(
              Box,
              { width: 56 },
              h(Text, { bold: true }, `building ${building}`),
            ),
            h(Text, { dimColor: true }, join(logs, `${building}-build.log`)),
          )
        : null,
      ...services.map((s) =>
        h(ServiceRow, {
          key: s.name,
          service: s,
          state: states[s.name] || "starting",
        }),
      ),
    ),
    h(
      Box,
      { marginTop: 1, flexDirection: "column" },
      h(
        Text,
        { color: ready ? "green" : "yellow" },
        ready
          ? "Everything is running."
          : "Starting… the first run can take a few minutes (Rust build, Python environment).",
      ),
      h(
        Box,
        { marginTop: 1 },
        ...links.map((l) =>
          h(
            Box,
            { key: l.key, marginRight: 3 },
            h(Text, { inverse: true }, ` ${l.key} `),
            h(Text, null, ` ${l.label}`),
          ),
        ),
        h(
          Box,
          { marginRight: 3 },
          h(Text, { inverse: true }, " l "),
          h(Text, null, " logs"),
        ),
        h(Text, { inverse: true }, " q "),
        h(Text, null, " quit"),
      ),
      note ? h(Text, { color: "cyan" }, note) : null,
    ),
  );
}
