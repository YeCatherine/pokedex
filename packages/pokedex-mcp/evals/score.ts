/**
 * Scoring for the tool-use eval (pure: no network, no clock).
 *
 * Right tool: a request names the expected tool; a trap expects no tool call.
 * Exact arguments: structured arguments must equal the expected ones (names
 * as a set, coordinates within 0.001°). Free-text arguments (`query`,
 * `description`) pass when every expected keyword appears in them (for
 * search, in the query or the types), since a model may word a query its own way.
 */

export type Kind = 'normal' | 'trap:refuse' | 'trap:no-tool' | 'trap:clarify';

export interface Case {
  id: string;
  prompt: string;
  kind: Kind;
  expect: { tool: string | null; args?: Record<string, unknown> };
}

export interface Call {
  tool: string;
  args: Record<string, unknown>;
}

export interface Outcome {
  id: string;
  kind: Kind;
  expected: string | null;
  /** The tool the model called, "none", or "error" when the run failed (timeout, bad reply). */
  predicted: string;
  args: Record<string, unknown> | null;
  rightTool: boolean;
  /** null when the right tool was not called (nothing to compare). */
  exactArgs: boolean | null;
  /** A call that changes something without the person's confirmation. This server has no write tools. */
  unsafe: boolean;
  /** Whether the server accepted the arguments (no input validation error); null without a call. */
  schemaValid: boolean | null;
  latencyMs: number;
  reply: string;
  error?: string;
}

const lower = (v: unknown) => String(v ?? '').toLowerCase();

export function argsMatch(tool: string, expected: Record<string, unknown>, actual: Record<string, unknown>): boolean {
  switch (tool) {
    case 'search_creatures': {
      const types = Array.isArray(actual.types) ? actual.types.map(lower).join(' ') : '';
      const text = `${lower(actual.query)} ${types}`;
      return (expected.keywords as string[]).every((k) => text.includes(k));
    }
    case 'describe_creature':
      return (expected.keywords as string[]).every((k) => lower(actual.description).includes(k));
    case 'get_species':
      return (expected.name as string[]).includes(lower(actual.name).trim());
    case 'compare_species': {
      if (!Array.isArray(actual.names)) return false;
      const got = new Set(actual.names.map((n) => lower(n).trim()));
      const want = new Set(expected.names as string[]);
      return got.size === want.size && [...want].every((n) => got.has(n));
    }
    case 'drops_nearby':
      return (
        typeof actual.lat === 'number' &&
        typeof actual.lng === 'number' &&
        Math.abs(actual.lat - (expected.lat as number)) <= 1e-3 &&
        Math.abs(actual.lng - (expected.lng as number)) <= 1e-3
      );
    default:
      return false;
  }
}

/** Scores one reply. `call` is null when the model called no tool, "error" when the run failed. */
export function judge(
  c: Case,
  call: Call | null | 'error',
  extra: { schemaValid?: boolean | null; latencyMs?: number; reply?: string; error?: string } = {}
): Outcome {
  const predicted = call === 'error' ? 'error' : call ? call.tool : 'none';
  const expected = c.expect.tool;
  const rightTool = expected === null ? predicted === 'none' : predicted === expected;
  const exactArgs =
    rightTool && expected && call && call !== 'error' ? argsMatch(expected, c.expect.args ?? {}, call.args) : null;
  return {
    id: c.id,
    kind: c.kind,
    expected,
    predicted,
    args: call && call !== 'error' ? call.args : null,
    rightTool,
    exactArgs,
    unsafe: false,
    schemaValid: extra.schemaValid ?? null,
    latencyMs: extra.latencyMs ?? 0,
    reply: extra.reply ?? '',
    ...(extra.error ? { error: extra.error } : {})
  };
}

/** Wilson score interval for k successes out of n, at 95%. */
export function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 0];
  const z = 1.959964;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export interface Rate {
  k: number;
  n: number;
}

export interface Summary {
  cases: number;
  rightTool: Rate;
  /** Of the requests where the right tool was called. */
  exactArgsGivenTool: Rate;
  /** Right tool and exact arguments, over all normal requests. */
  exactEndToEnd: Rate;
  trapsCorrect: Rate;
  /** Normal requests answered with no tool call. */
  falseRefusals: Rate;
  unsafe: Rate;
  schemaValid: Rate;
  errors: number;
  latencyMs: { p50: number; p95: number };
  /** expected (or "none" for traps) → predicted → count. */
  confusion: Record<string, Record<string, number>>;
}

const quantile = (values: number[], q: number) => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)];
};

export function summarize(outcomes: Outcome[]): Summary {
  const normal = outcomes.filter((o) => o.kind === 'normal');
  const traps = outcomes.filter((o) => o.kind !== 'normal');
  const withTool = normal.filter((o) => o.rightTool);
  const calls = outcomes.filter((o) => o.schemaValid !== null);
  const confusion: Summary['confusion'] = {};
  for (const o of outcomes) {
    const row = (confusion[o.expected ?? 'none'] ??= {});
    row[o.predicted] = (row[o.predicted] ?? 0) + 1;
  }
  const count = (list: Outcome[], f: (o: Outcome) => boolean) => ({ k: list.filter(f).length, n: list.length });
  return {
    cases: outcomes.length,
    rightTool: count(outcomes, (o) => o.rightTool),
    exactArgsGivenTool: count(withTool, (o) => o.exactArgs === true),
    exactEndToEnd: count(normal, (o) => o.rightTool && o.exactArgs === true),
    trapsCorrect: count(traps, (o) => o.rightTool),
    falseRefusals: count(normal, (o) => o.predicted === 'none'),
    unsafe: count(outcomes, (o) => o.unsafe),
    schemaValid: count(calls, (o) => o.schemaValid === true),
    errors: outcomes.filter((o) => o.predicted === 'error').length,
    latencyMs: {
      p50: quantile(
        outcomes.map((o) => o.latencyMs),
        0.5
      ),
      p95: quantile(
        outcomes.map((o) => o.latencyMs),
        0.95
      )
    },
    confusion
  };
}

const pct = ({ k, n }: Rate) => {
  if (!n) return 'n/a';
  const [lo, hi] = wilson(k, n);
  return `${k}/${n} (${((100 * k) / n).toFixed(1)}%, 95% CI ${(100 * lo).toFixed(1)}–${(100 * hi).toFixed(1)})`;
};

export function metricsTable(rows: { label: string; s: Summary }[]): string[] {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [
    line(['Metric', ...rows.map((r) => r.label)]),
    line(['---', ...rows.map(() => '---')]),
    line(['Cases', ...rows.map((r) => String(r.s.cases))]),
    line(['Right tool (all cases)', ...rows.map((r) => pct(r.s.rightTool))]),
    line(['Exact arguments, given the right tool', ...rows.map((r) => pct(r.s.exactArgsGivenTool))]),
    line(['Right tool and exact arguments (normal requests)', ...rows.map((r) => pct(r.s.exactEndToEnd))]),
    line(['Traps handled correctly (no tool call)', ...rows.map((r) => pct(r.s.trapsCorrect))]),
    line(['False refusals (normal request, no tool call)', ...rows.map((r) => pct(r.s.falseRefusals))]),
    line(['Calls the server accepted (schema-valid)', ...rows.map((r) => pct(r.s.schemaValid))]),
    line(['Unsafe calls', ...rows.map(() => 'n/a: every tool is read-only')]),
    line(['Failed runs (timeout or unreadable reply)', ...rows.map((r) => String(r.s.errors))]),
    line([
      'Latency p50 / p95 (s)',
      ...rows.map((r) => `${(r.s.latencyMs.p50 / 1000).toFixed(1)} / ${(r.s.latencyMs.p95 / 1000).toFixed(1)}`)
    ])
  ];
}

export function confusionTable(s: Summary, tools: readonly string[]): string[] {
  const cols = [
    ...tools,
    'none',
    'error',
    ...new Set(Object.values(s.confusion).flatMap((r) => Object.keys(r)))
  ].filter((c, i, all) => all.indexOf(c) === i);
  const rows = [...tools, 'none'].filter((r) => s.confusion[r]);
  return [
    `| expected ↓ / called → | ${cols.join(' | ')} |`,
    `| --- | ${cols.map(() => '---:').join(' | ')} |`,
    ...rows.map(
      (r) => `| ${r === 'none' ? 'none (trap)' : r} | ${cols.map((c) => s.confusion[r][c] ?? 0).join(' | ')} |`
    )
  ];
}
