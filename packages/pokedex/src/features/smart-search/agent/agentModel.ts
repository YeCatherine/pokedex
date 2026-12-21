import type { AgentStep, AgentStreamState } from '@pokedex/core';

/**
 * What the Agent mode shows and says, on top of the stream state that
 * @pokedex/core keeps (applyAgentEvent, stopAgent).
 */

const STATUS: Record<AgentStep['status'], string> = {
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped'
};

export const stepStatus = (step: AgentStep): string => STATUS[step.status];

/** One line per finished step: the error, or how many creatures it found and how long it took. */
export const stepSummary = (step: AgentStep): string => {
  const result = step.result;
  if (!result) return '';
  if (!result.ok) return result.error ?? 'The tool failed.';
  const found = result.cited.length;
  const creatures = found === 1 ? '1 creature' : `${found} creatures`;
  return `${creatures} · ${Math.round(result.latencyMs)} ms`;
};

/** What a screen reader hears: each new step once, and the end; never every word. */
export function agentAnnouncement(before: AgentStreamState, after: AgentStreamState): string | null {
  if (after.steps.length > before.steps.length) {
    const step = after.steps[after.steps.length - 1];
    return `Step ${after.steps.length}: ${step.tool}`;
  }
  if (before.streaming && !after.streaming) {
    if (after.stopped) return 'Agent stopped.';
    if (after.final?.refusal) return after.final.refusal.message;
    return after.final?.answer ? 'Answer ready.' : 'The agent finished without an answer.';
  }
  return null;
}

/** Why there is no answer, in plain words, for the statuses the service reports. */
export const finalNote = (state: AgentStreamState): string | null => {
  const final = state.final;
  if (!final) return null;
  if (final.refusal) return final.refusal.message;
  if (final.stoppedBy)
    return `The agent reached its ${final.stoppedBy.replace('max_', '')} limit; this is what it found so far.`;
  if (state.replaced)
    return "The model's draft did not match the catalogue, so this answer is built from the tool results.";
  if (!final.answer && final.answerStatus === 'no-matches') return 'Nothing in the catalogue matches.';
  if (!final.answer) return 'The answer could not be written this time. The steps above are complete.';
  return null;
};
