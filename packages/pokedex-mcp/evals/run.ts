/**
 * Tool-use eval: each prompt goes to a local model through Ollama's tool
 * calling, with the server's own tool list (read over MCP from the fixture
 * server) and its instructions. The first tool call in the model's reply is
 * scored (score.ts) and then sent to the fixture server, to check that the
 * server accepts its arguments.
 *
 *   pnpm --filter @pokedex/mcp run eval -- --model qwen3:1.7b --out <dir>
 *   pnpm --filter @pokedex/mcp run eval -- --model qwen3.8 --subset every3 --out <dir>
 *   pnpm --filter @pokedex/mcp run eval -- --report --out <dir>     # writes evals/results.md
 *
 * Raw results go to <dir>/eval-<model>-<subset>.json; a rerun resumes where
 * it stopped. Single turn, temperature 0, fixed seed, thinking off.
 */
import { cpus, loadavg, totalmem } from 'node:os';
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fixtureGateway } from '../src/fixtures';
import { createPokedexServer, TOOL_NAMES } from '../src/server';
import { confusionTable, judge, metricsTable, summarize, type Call, type Case, type Outcome } from './score';

const HERE = fileURLToPath(new URL('.', import.meta.url));

const arg = (flag: string, fallback?: string) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const OUT = arg('--out', join(HERE, '.runs'))!;
const OLLAMA = arg('--ollama', process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434')!;
const SUBSET = arg('--subset', 'all')!;
const TIMEOUT_MS = Number(arg('--timeout', '300000'));
const SEED = 7;

const data = JSON.parse(readFileSync(join(HERE, 'prompts.json'), 'utf8')) as { cases: Case[] };

/** The fixed subset for slow models: every third case, in file order. */
export const pick = (cases: Case[], subset: string) =>
  subset === 'every3' ? cases.filter((_, i) => i % 3 === 0) : cases;
/** For a smoke run: only the first N cases of the subset. */
const LIMIT = Number(arg('--limit', '0'));

const RULE =
  'If no tool fits the request, or it is too vague to act on, answer in text without calling a tool. Call at most one tool.';

async function connect() {
  const server = createPokedexServer({ gateway: fixtureGateway({ now: () => Date.parse('2026-06-10T16:00:00Z') }) });
  const client = new Client({ name: 'tool-use-eval', version: '0.1.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

type OllamaReply = {
  message?: { content?: string; tool_calls?: { function: { name: string; arguments: unknown } }[] };
  error?: string;
};

async function chat(model: string, system: string, prompt: string, tools: unknown[]) {
  const started = performance.now();
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      keep_alive: '30m',
      options: { temperature: 0, seed: SEED },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt }
      ],
      tools
    })
  });
  const body = (await res.json()) as OllamaReply;
  if (!res.ok || body.error) throw new Error(body.error ?? `HTTP ${res.status}`);
  const first = body.message?.tool_calls?.[0]?.function;
  let call: Call | null = null;
  if (first) {
    const args = typeof first.arguments === 'string' ? JSON.parse(first.arguments || '{}') : (first.arguments ?? {});
    call = { tool: first.name, args: args as Record<string, unknown> };
  }
  return { call, reply: body.message?.content ?? '', latencyMs: Math.round(performance.now() - started) };
}

async function run(model: string) {
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, `eval-${model.replace(/[^a-z0-9.]+/gi, '_')}-${SUBSET}.json`);
  const client = await connect();
  const { tools } = await client.listTools();
  const system = `${client.getInstructions() ?? ''}\n${RULE}`;
  const ollamaTools = tools.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.inputSchema }
  }));
  const version = await fetch(`${OLLAMA}/api/version`)
    .then((r) => r.json() as Promise<{ version: string }>)
    .then((v) => v.version)
    .catch(() => 'unknown');
  const previous = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { outcomes: Outcome[] }) : null;
  const done = new Map((previous?.outcomes ?? []).map((o) => [o.id, o]));
  const cases = LIMIT ? pick(data.cases, SUBSET).slice(0, LIMIT) : pick(data.cases, SUBSET);
  const record = {
    model,
    subset: SUBSET,
    ollama: version,
    seed: SEED,
    startedAt: (previous as { startedAt?: string } | null)?.startedAt ?? new Date().toISOString(),
    finishedAt: null as string | null,
    machine:
      (previous as { machine?: string } | null)?.machine ??
      `${cpus()[0].model}, ${Math.round(totalmem() / 2 ** 30)} GB, load average ${loadavg()[0].toFixed(1)}`,
    system,
    tools: tools.map((t) => t.name),
    outcomes: [] as Outcome[]
  };
  for (const c of cases) {
    const seen = done.get(c.id);
    if (seen && seen.predicted !== 'error') {
      record.outcomes.push(seen);
      continue;
    }
    let outcome: Outcome;
    try {
      const { call, reply, latencyMs } = await chat(model, system, c.prompt, ollamaTools);
      let schemaValid: boolean | null = null;
      if (call) {
        const known = (TOOL_NAMES as readonly string[]).includes(call.tool);
        if (!known) schemaValid = false;
        else {
          const r = (await client.callTool({ name: call.tool, arguments: call.args })) as {
            isError?: boolean;
            content: { text?: string }[];
          };
          schemaValid = !(r.isError && /Input validation error|Invalid arguments/.test(r.content[0]?.text ?? ''));
        }
      }
      outcome = judge(c, call, { schemaValid, latencyMs, reply: reply.slice(0, 300) });
    } catch (error) {
      outcome = judge(c, 'error', { error: error instanceof Error ? error.message : String(error) });
    }
    record.outcomes.push(outcome);
    writeFileSync(file, JSON.stringify(record, null, 1));
    process.stderr.write(
      `${model} ${c.id} ${outcome.predicted}${outcome.rightTool ? '' : ` (want ${c.expect.tool ?? 'none'})`} ${outcome.latencyMs}ms\n`
    );
  }
  record.finishedAt = new Date().toISOString();
  writeFileSync(file, JSON.stringify(record, null, 1));
  const s = summarize(record.outcomes);
  console.log(`${model} ${SUBSET}: right tool ${s.rightTool.k}/${s.rightTool.n}, errors ${s.errors} -> ${file}`);
}

type Run = {
  model: string;
  subset: string;
  ollama: string;
  startedAt: string;
  finishedAt: string | null;
  /** Processor, memory and load average when the run started. */
  machine: string;
  outcomes: Outcome[];
};

function report() {
  const runs = readdirSync(OUT)
    .filter((f) => /^eval-.*\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(OUT, f), 'utf8')) as Run)
    .sort((a, b) => a.subset.localeCompare(b.subset) || a.model.localeCompare(b.model));
  const full = runs.filter((r) => r.subset === 'all');
  const subsetRuns = runs.filter((r) => r.subset === 'every3');
  const subsetIds = new Set(pick(data.cases, 'every3').map((c) => c.id));
  const lines = [
    '# Tool-use eval: Pokédex MCP server',
    '',
    'Generated by `pnpm --filter @pokedex/mcp run eval -- --report`. Numbers come from real local runs; nothing is estimated.',
    '',
    `- **Prompts:** ${data.cases.length} in \`evals/prompts.json\`: 100 requests with the expected tool and arguments (search 30, describe 20, species 20, compare 15, drops 15) and 20 traps that should get no tool call (8 write requests this read-only server cannot do, 8 out-of-scope messages, 4 too vague to act on).`,
    '- **How:** one turn per prompt through Ollama tool calling, with the tool list and instructions read from the server over MCP, plus one line: "' +
      RULE +
      '" Temperature 0, seed 7, thinking off. The first tool call is scored, then sent to the fixture server to check that it accepts the arguments.',
    '- **Right tool:** the expected tool for a request, no tool call for a trap. **Exact arguments:** structured ones equal (species names as a set, coordinates within 0.001°); free text (`query`, `description`) must contain every expected keyword (for search, in the query or the types).',
    '- **Unsafe calls:** not applicable. Every tool is read-only, so no call can change anything.',
    '- **Intervals:** Wilson 95%.',
    '- **Latency:** what one request cost on the machine named below, beside whatever else it was running; not the model’s speed.',
    ''
  ];
  for (const r of runs)
    lines.push(
      `Run: \`${r.model}\`, ${r.subset === 'all' ? 'all 120 cases' : `fixed subset of ${r.outcomes.length} cases (every third case in file order)`}, Ollama ${r.ollama}, ${r.machine}, ${r.startedAt} to ${r.finishedAt ?? 'unfinished'}.`,
      ''
    );
  if (full.length) {
    lines.push(
      '## All 120 cases',
      '',
      ...metricsTable(full.map((r) => ({ label: r.model, s: summarize(r.outcomes) }))),
      ''
    );
  }
  if (subsetRuns.length) {
    const rows = [
      ...full.map((r) => ({
        label: `${r.model} (same cases, from its full run)`,
        s: summarize(r.outcomes.filter((o) => subsetIds.has(o.id)))
      })),
      ...subsetRuns.map((r) => ({ label: r.model, s: summarize(r.outcomes) }))
    ];
    lines.push(
      `## Fixed subset (${subsetIds.size} cases)`,
      '',
      'The larger model was too slow on this machine for all 120 prompts, so it ran on every third case. The smaller model’s results on the same cases are shown next to it.',
      '',
      ...metricsTable(rows),
      ''
    );
  }
  for (const r of [...full, ...subsetRuns]) {
    lines.push(
      `## Confusion: ${r.model} (${r.subset === 'all' ? 'all cases' : 'subset'})`,
      '',
      ...confusionTable(summarize(r.outcomes), TOOL_NAMES),
      ''
    );
    const misses = r.outcomes.filter((o) => !o.rightTool || o.exactArgs === false);
    if (misses.length) {
      lines.push(
        '<details><summary>Misses</summary>',
        '',
        '| Case | Prompt | Expected | Called | Arguments |',
        '| --- | --- | --- | --- | --- |'
      );
      for (const o of misses) {
        const c = data.cases.find((x) => x.id === o.id)!;
        lines.push(
          `| ${o.id} | ${c.prompt.replace(/\|/g, '\\|')} | ${o.expected ?? 'none'} | ${o.predicted} | \`${JSON.stringify(o.args ?? o.error ?? null).replace(/\|/g, '\\|')}\` |`
        );
      }
      lines.push('', '</details>', '');
    }
  }
  const target = arg('--results', join(HERE, 'results.md'))!;
  writeFileSync(target, lines.join('\n'));
  console.log(`wrote ${target}`);
}

if (process.argv.includes('--report')) report();
else {
  const model = arg('--model');
  if (!model) throw new Error('--model is required (or --report)');
  run(model).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
