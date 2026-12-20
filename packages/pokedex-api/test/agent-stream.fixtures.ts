import { TRACE } from './search-stream.fixtures';

/** The search service's agent events (snake_case), as services/search sends them. */
export const plan = {
  question: 'compare the two fastest water types',
  planner: 'rules',
  model: null,
  intent: 'filter',
  confidence: 0.91,
  steps: [
    { tool: 'search', args: { types: ['water'], sort_by: 'speed', limit: 2 }, uses: null, why: 'Find the top 2 for the filter' },
    { tool: 'compare', args: null, uses: 0, why: 'Compare them stat by stat' }
  ],
  limits: { max_steps: 6, max_time_ms: 20000, max_tokens: 4000 },
  trace_id: TRACE
};

export const toolCall = { id: 'rules_1', step: 1, tool: 'search', args: { types: ['water'], sort_by: 'speed', limit: 2 } };

export const toolResult = {
  id: 'rules_1',
  step: 1,
  tool: 'search',
  ok: true,
  data: { results: [{ name: 'reefray', types: ['water'], speed: 95 }, { name: 'ripplet', types: ['water'], speed: 94 }] },
  error: null,
  facts: { reefray: 'reefray: water type; speed 95.', ripplet: 'ripplet: water type; speed 94.' },
  latency_ms: 1.4
};

export const final = {
  answer: { text: 'reefray has the highest speed among water types (95), then ripplet (94).', cited: ['reefray', 'ripplet'], source: 'facts', provider: null, model: null, input_tokens: 0, output_tokens: 0, latency_ms: 0 },
  answer_status: 'ok',
  planner: 'rules',
  fallback: null,
  stopped_by: null,
  refusal: null,
  steps: 2,
  usage: { input_tokens: 0, output_tokens: 0 },
  trace_id: TRACE
};
