import { readServerEvents, type StreamFetch } from './askStream';

/**
 * Agent mode (POST /agent/stream on pokedex-api): a question answered by a
 * bounded loop of catalogue tools in the search service. The plan comes
 * first, then each tool call and its result, then the draft answer, then
 * the checked one. Platform-free, like askStream: the web app passes the
 * browser's fetch, the Expo app expo/fetch.
 */

/** One planned step; `args` is null when it uses an earlier step's results (`uses`). */
export interface AgentPlanStep {
  tool: string;
  args: Record<string, unknown> | null;
  uses: number | null;
  why: string;
}

export interface AgentPlan {
  question: string;
  /** rules: the parser and decision model plan; model: a local model picks each tool call. */
  planner: 'rules' | 'model';
  model: string | null;
  intent: string;
  confidence: number;
  steps: AgentPlanStep[];
  limits: { maxSteps: number; maxTimeMs: number; maxTokens: number };
  traceId: string;
}

export interface AgentToolCall {
  id: string;
  step: number;
  tool: string;
  /** The tool's arguments as sent (the service's snake_case field names). */
  args: unknown;
}

export interface AgentToolResult {
  id: string;
  step: number;
  tool: string;
  ok: boolean;
  /** The tool's output (the service's snake_case field names). */
  data: Record<string, unknown>;
  error: string | null;
  /** The creatures this result gives facts for: what the answer may cite. */
  cited: string[];
  latencyMs: number;
}

export interface AgentAnswer {
  text: string;
  cited: string[];
  /** facts: built from the tool results; model: written by the local model and checked. */
  source: string;
  provider: string | null;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

export interface AgentFinal {
  answer: AgentAnswer | null;
  /** ok, refused, no-matches, unavailable, or why a model answer was replaced (ungrounded, invalid_tool_call, max_steps, ...). */
  answerStatus: string;
  planner: 'rules' | 'model';
  /** "rules" when the model's run was replaced by the rules' plan. */
  fallback: string | null;
  /** max_steps, max_time or max_tokens when a limit ended the loop. */
  stoppedBy: string | null;
  refusal: { reason: string; message: string } | null;
  steps: number;
  usage: { inputTokens: number; outputTokens: number };
  traceId: string | null;
}

export type AgentStreamEvent =
  | { event: 'plan'; data: AgentPlan }
  | { event: 'tool_call'; data: AgentToolCall }
  | { event: 'tool_result'; data: AgentToolResult }
  | { event: 'delta'; data: { text: string } }
  | { event: 'final'; data: AgentFinal };

export interface AgentStep {
  id: string;
  step: number;
  tool: string;
  args: unknown;
  status: 'running' | 'done' | 'failed' | 'stopped';
  result: Omit<AgentToolResult, 'id' | 'step' | 'tool'> | null;
}

export interface AgentStreamState {
  plan: AgentPlan | null;
  steps: AgentStep[];
  /** The answer so far; cleared when the checked answer arrives. */
  draft: string;
  final: AgentFinal | null;
  streaming: boolean;
  /** A model's draft did not pass the check and the facts answer is shown instead. */
  replaced: boolean;
  stopped: boolean;
}

export const AGENT_STREAM_START: AgentStreamState = {
  plan: null,
  steps: [],
  draft: '',
  final: null,
  streaming: true,
  replaced: false,
  stopped: false
};

export function applyAgentEvent(state: AgentStreamState, e: AgentStreamEvent): AgentStreamState {
  switch (e.event) {
    case 'plan':
      return { ...state, plan: e.data };
    case 'tool_call': {
      const { id, step, tool, args } = e.data;
      return { ...state, steps: [...state.steps, { id, step, tool, args, status: 'running', result: null }] };
    }
    case 'tool_result': {
      const { id, step, tool, ...result } = e.data;
      const known = state.steps.some((s) => s.id === id);
      const steps = known
        ? state.steps.map((s) =>
            s.id === id ? { ...s, status: result.ok ? ('done' as const) : ('failed' as const), result } : s
          )
        : [
            ...state.steps,
            { id, step, tool, args: null, status: result.ok ? ('done' as const) : ('failed' as const), result }
          ];
      return { ...state, steps };
    }
    case 'delta':
      return { ...state, draft: state.draft + e.data.text };
    case 'final': {
      const answer = e.data.answer;
      // A model's draft swapped for the facts answer; the rules' own draft is the facts answer.
      const replaced = e.data.planner === 'model' && state.draft.length > 0 && answer?.source !== 'model';
      return { ...state, final: e.data, draft: '', streaming: false, replaced };
    }
  }
}

/** The person pressed Stop: keep the steps so far, drop the unfinished draft. */
export const stopAgent = (state: AgentStreamState): AgentStreamState =>
  state.streaming
    ? {
        ...state,
        steps: state.steps.map((s) => (s.status === 'running' ? { ...s, status: 'stopped' as const } : s)),
        draft: '',
        streaming: false,
        stopped: true
      }
    : state;

/** pokedex-api serves the agent stream next to /graphql. */
export const agentStreamUrl = (graphqlUrl: string): string => graphqlUrl.replace(/\/graphql\/?$/, '') + '/agent/stream';

export class AgentStreamError extends Error {
  constructor(readonly status: number) {
    super(`Agent answered ${status}`);
  }
}

const KINDS = new Set(['plan', 'tool_call', 'tool_result', 'delta', 'final']);

export async function* agentStream(
  url: string,
  request: { q: string },
  fetchFn: StreamFetch,
  signal?: AbortSignal
): AsyncGenerator<AgentStreamEvent> {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify(request),
    signal
  });
  if (!res.ok || !res.body) throw new AgentStreamError(res.status);
  for await (const e of readServerEvents(res.body)) {
    if (KINDS.has(e.event)) yield e as AgentStreamEvent;
  }
}
