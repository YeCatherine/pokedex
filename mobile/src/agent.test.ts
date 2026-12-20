import { AGENT_STREAM_START, applyAgentEvent, stopAgent } from "@pokedex/core";
import { describe, expect, test } from "vitest";
import { agentAnnouncement, agentAnswerText } from "./agent";

const call = { id: "c1", step: 1, tool: "search", args: { q: "water" } };
const result = {
  id: "c1",
  step: 1,
  tool: "search",
  ok: true,
  data: {},
  error: null,
  cited: ["reefray"],
  latencyMs: 12,
};
const final = {
  answer: {
    text: "Reefray is the fastest water type.",
    cited: ["reefray"],
    source: "facts",
    provider: null,
    model: null,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: 1,
  },
  answerStatus: "ok",
  planner: "rules" as const,
  fallback: null,
  stoppedBy: null,
  refusal: null,
  steps: 1,
  usage: { inputTokens: 0, outputTokens: 0 },
  traceId: null,
};

describe("agent announcements", () => {
  test("each new step and its outcome, once; not every word of the draft", () => {
    const started = applyAgentEvent(AGENT_STREAM_START, { event: "tool_call", data: call });
    expect(agentAnnouncement(AGENT_STREAM_START, started)).toBe("Step 1: search");
    const done = applyAgentEvent(started, { event: "tool_result", data: result });
    expect(agentAnnouncement(started, done)).toBe("Step 1 done");
    const typing = applyAgentEvent(done, { event: "delta", data: { text: "Reef" } });
    expect(agentAnnouncement(done, typing)).toBeNull();
    const finished = applyAgentEvent(typing, { event: "final", data: final });
    expect(agentAnnouncement(typing, finished)).toBe("Answer: Reefray is the fastest water type.");
  });

  test("a failed step and a refusal are said too", () => {
    const started = applyAgentEvent(AGENT_STREAM_START, { event: "tool_call", data: call });
    const failed = applyAgentEvent(started, {
      event: "tool_result",
      data: { ...result, ok: false, error: "timeout" },
    });
    expect(agentAnnouncement(started, failed)).toBe("Step 1 failed: timeout");
    const refused = applyAgentEvent(failed, {
      event: "final",
      data: { ...final, answer: null, answerStatus: "refused", refusal: { reason: "off_topic", message: "I only answer about creatures." } },
    });
    expect(agentAnnouncement(failed, refused)).toBe("I only answer about creatures.");
    expect(agentAnswerText(refused)).toBe("I only answer about creatures.");
  });

  test("the answer shown: the checked one, else the draft, else why there is none", () => {
    const typing = applyAgentEvent(AGENT_STREAM_START, { event: "delta", data: { text: "Partial" } });
    expect(agentAnswerText(typing)).toBe("Partial");
    expect(agentAnswerText(AGENT_STREAM_START)).toBe("Planning…");
    expect(agentAnswerText(stopAgent(typing))).toBe("Stopped before an answer.");
    const finished = applyAgentEvent(typing, { event: "final", data: final });
    expect(agentAnswerText(finished)).toBe("Reefray is the fastest water type.");
    const none = applyAgentEvent(typing, { event: "final", data: { ...final, answer: null, answerStatus: "no-matches" } });
    expect(agentAnswerText(none)).toBe("No answer this time.");
  });
});
