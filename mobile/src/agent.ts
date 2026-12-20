import type { AgentStreamState } from "@pokedex/core";

/**
 * Agent mode on the phone: @pokedex/core owns the stream client and the
 * reducer (agentStream, applyAgentEvent, stopAgent); these are the words a
 * screen reader hears and the answer text shown.
 */

/** What changed between two states, once per step and at the end; not each word. */
export function agentAnnouncement(
  before: AgentStreamState,
  after: AgentStreamState,
): string | null {
  if (after.steps.length > before.steps.length) {
    const step = after.steps[after.steps.length - 1];
    if (step.status === "running") return `Step ${after.steps.length}: ${step.tool}`;
  }
  for (let i = 0; i < after.steps.length; i++) {
    const was = before.steps[i]?.status;
    const now = after.steps[i];
    if (was === now.status) continue;
    if (now.status === "done") return `Step ${i + 1} done`;
    if (now.status === "failed")
      return `Step ${i + 1} failed${now.result?.error ? `: ${now.result.error}` : ""}`;
  }
  if (!before.final && after.final) {
    const { answer, refusal } = after.final;
    if (answer) return `Answer: ${answer.text}`;
    return refusal ? refusal.message : "The agent finished without an answer.";
  }
  return null;
}

/** The answer to show: the checked one, else the draft, else why there is none. */
export function agentAnswerText(s: AgentStreamState): string {
  if (s.final?.answer) return s.final.answer.text;
  if (s.final?.refusal) return s.final.refusal.message;
  if (s.draft) return s.draft;
  if (s.stopped) return "Stopped before an answer.";
  if (s.final) return "No answer this time.";
  return "Planning…";
}
