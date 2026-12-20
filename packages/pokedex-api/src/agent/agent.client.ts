import { Injectable } from '@nestjs/common';
import { Json, SearchAnswerText, SearchClient, toAnswerText } from '../search/search.client';

/** One planned step; `args` is null when it uses an earlier step's results (`uses`). */
export interface AgentPlanStep {
  tool: string;
  args: Json | null;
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
  /** The tool's output as the service returned it (snake_case field names). */
  data: Json;
  error: string | null;
  /** The creatures this result gives facts for: what the answer may cite. */
  cited: string[];
  latencyMs: number;
}

export interface AgentFinal {
  answer: SearchAnswerText | null;
  /** ok, refused, no-matches, or why a model answer was replaced (ungrounded, invalid_tool_call, max_steps, ...). */
  answerStatus: string;
  planner: 'rules' | 'model';
  /** "rules" when the model's run was replaced by the rules' plan. */
  fallback: string | null;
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

/** Ends a stream that broke after its first event: no answer, and the reason. */
export const agentUnavailable = (planner: 'rules' | 'model' = 'rules'): AgentFinal => ({
  answer: null,
  answerStatus: 'unavailable',
  planner,
  fallback: null,
  stoppedBy: null,
  refusal: null,
  steps: 0,
  usage: { inputTokens: 0, outputTokens: 0 },
  traceId: null
});

const planner = (raw: unknown): 'rules' | 'model' => (raw === 'model' ? 'model' : 'rules');

export const toAgentEvent = (event: string, d: Json, traceId: string): AgentStreamEvent | null => {
  switch (event) {
    case 'plan':
      return {
        event,
        data: {
          question: String(d.question ?? ''),
          planner: planner(d.planner),
          model: d.model ?? null,
          intent: String(d.intent ?? ''),
          confidence: Number(d.confidence ?? 0),
          steps: (Array.isArray(d.steps) ? d.steps : []).map((s: Json) => ({
            tool: String(s.tool),
            args: s.args ?? null,
            uses: typeof s.uses === 'number' ? s.uses : null,
            why: String(s.why ?? '')
          })),
          limits: { maxSteps: Number(d.limits?.max_steps ?? 0), maxTimeMs: Number(d.limits?.max_time_ms ?? 0), maxTokens: Number(d.limits?.max_tokens ?? 0) },
          traceId: typeof d.trace_id === 'string' ? d.trace_id : traceId
        }
      };
    case 'tool_call':
      return { event, data: { id: String(d.id), step: Number(d.step), tool: String(d.tool), args: d.args ?? null } };
    case 'tool_result':
      return {
        event,
        data: {
          id: String(d.id),
          step: Number(d.step),
          tool: String(d.tool),
          ok: Boolean(d.ok),
          data: (d.data ?? {}) as Json,
          error: d.error ?? null,
          cited: Object.keys(d.facts ?? {}),
          latencyMs: Number(d.latency_ms ?? 0)
        }
      };
    case 'delta':
      return { event, data: { text: String(d.text ?? '') } };
    case 'final':
      return {
        event,
        data: {
          answer: d.answer ? toAnswerText(d.answer) : null,
          answerStatus: String(d.answer_status ?? 'ok'),
          planner: planner(d.planner),
          fallback: d.fallback ?? null,
          stoppedBy: d.stopped_by ?? null,
          refusal: d.refusal ? { reason: String(d.refusal.reason), message: String(d.refusal.message) } : null,
          steps: Number(d.steps ?? 0),
          usage: { inputTokens: Number(d.usage?.input_tokens ?? 0), outputTokens: Number(d.usage?.output_tokens ?? 0) },
          traceId: typeof d.trace_id === 'string' ? d.trace_id : traceId
        }
      };
    default:
      return null;
  }
};

/** The search service's agent mode (POST /agent/stream), relayed with the search stream's limits. */
@Injectable()
export class AgentClient {
  constructor(private readonly search: SearchClient) {}

  async *stream(q: string, incomingTraceparent: unknown, abort?: AbortController): AsyncGenerator<AgentStreamEvent> {
    for await (const { event, data, traceId } of this.search.relayEvents('/agent/stream', { q }, incomingTraceparent, { abort })) {
      const mapped = toAgentEvent(event, data, traceId);
      if (mapped) yield mapped;
    }
  }
}
