import type { AgentStep, AgentStreamState } from '@pokedex/core';
import { EN, type MessageKey, type Wording } from '../../../i18n';

/**
 * What the Agent mode shows and says, on top of the stream state that
 * @pokedex/core keeps (applyAgentEvent, stopAgent), in the chosen language
 * (English by default). Tool names and the service's own sentences (a
 * refusal, a tool error) arrive as the service wrote them.
 */
type T = Wording['t'];

export const stepStatus = (step: AgentStep, t: T = EN.t): string => t(`agent.status.${step.status}`);

/** One line per finished step: the error, or how many creatures it found and how long it took. */
export const stepSummary = (step: AgentStep, w: Wording = EN): string => {
  const result = step.result;
  if (!result) return '';
  if (!result.ok) return result.error ?? w.t('agent.toolFailed');
  return w.t('agent.stepSummary', {
    creatures: w.plural('agent.creatures', result.cited.length),
    ms: Math.round(result.latencyMs)
  });
};

/** What a screen reader hears: each new step once, and the end; never every word. */
export function agentAnnouncement(before: AgentStreamState, after: AgentStreamState, t: T = EN.t): string | null {
  if (after.steps.length > before.steps.length) {
    const step = after.steps[after.steps.length - 1];
    return t('agent.step', { n: after.steps.length, tool: step.tool });
  }
  if (before.streaming && !after.streaming) {
    if (after.stopped) return t('agent.stopped');
    if (after.final?.refusal) return after.final.refusal.message;
    return t(after.final?.answer ? 'agent.answerReady' : 'agent.noAnswer');
  }
  return null;
}

const LIMITS: Record<string, MessageKey> = {
  max_steps: 'agent.limit.steps',
  max_time: 'agent.limit.time',
  max_tokens: 'agent.limit.tokens'
};

/** Why there is no answer, in plain words, for the statuses the service reports. */
export const finalNote = (state: AgentStreamState, t: T = EN.t): string | null => {
  const final = state.final;
  if (!final) return null;
  if (final.refusal) return final.refusal.message;
  if (final.stoppedBy) {
    const key = LIMITS[final.stoppedBy];
    return key ? t(key) : t('agent.limit.other', { limit: final.stoppedBy.replace('max_', '') });
  }
  if (state.replaced) return t('agent.replaced');
  if (!final.answer && final.answerStatus === 'no-matches') return t('agent.noMatches');
  if (!final.answer) return t('agent.notWritten');
  return null;
};
