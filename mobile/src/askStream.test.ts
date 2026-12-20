import type { StreamFetch } from "@pokedex/core";
import { describe, expect, it } from "vitest";
import { runAskStream, stopped, type StreamedAsk } from "./askStream";

const hits = {
  hits: [{ id: 7, name: "tidewhisk", why: ["type water"] }],
  facets: [],
  answer: null,
  answerStatus: "pending",
  filter: { types: ["water"], move: null, ability: null, minStats: [], sortBy: "speed", evolvesFrom: null, evolvesInto: null, evolvesWithItem: false, names: [] },
  traceId: "a".repeat(32),
};
const model = { text: "tidewhisk is the fastest.", cited: ["tidewhisk"], source: "model", model: "qwen3:1.7b" };

/** A response body the test writes to, piece by piece. */
function scripted() {
  const encoder = new TextEncoder();
  let push!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (push = c) });
  const calls: { url: string; body: unknown }[] = [];
  const fetchFn: StreamFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    init.signal?.addEventListener("abort", () => push.error(new Error("aborted")));
    return { ok: true, status: 200, body };
  };
  const send = (event: string, data: unknown) =>
    push.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  return { fetchFn, calls, send, end: () => push.close(), fail: () => push.error(new TypeError("connection reset")) };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const request = { q: "fastest water", first: 12, filter: null };

describe("streamed Ask on the phone", () => {
  it("reports the matches, the growing draft and the checked answer", async () => {
    const s = scripted();
    const seen: StreamedAsk[] = [];
    const done = runAskStream("http://10.0.2.2:5232/graphql", request, s.fetchFn, new AbortController().signal, (x) => seen.push(x));
    s.send("hits", hits);
    s.send("delta", { text: "tidewhisk is " });
    s.send("delta", { text: "the fastest." });
    await tick();
    const mid = seen.at(-1);
    expect(mid?.status === "streaming" && mid.stream.draft).toBe("tidewhisk is the fastest.");
    s.send("final", { answer: model, answerStatus: "ok" });
    s.end();
    await done;
    expect(s.calls[0]).toEqual({ url: "http://10.0.2.2:5232/search/stream", body: request });
    const last = seen.at(-1);
    expect(last?.status).toBe("streaming");
    if (last?.status !== "streaming") return;
    expect(last.stream).toMatchObject({ streaming: false, draft: "", replaced: false });
    expect(last.stream.result?.answer?.text).toBe(model.text);
  });

  it("Stop aborts the request and keeps the matches", async () => {
    const s = scripted();
    const controller = new AbortController();
    let state = { status: "idle" } as StreamedAsk;
    const done = runAskStream("http://api/graphql", request, s.fetchFn, controller.signal, (x) => (state = x));
    s.send("hits", hits);
    s.send("delta", { text: "tide" });
    await tick();
    controller.abort();
    state = stopped(state);
    await done;
    expect(state.status === "streaming" && state.stream).toMatchObject({ stopped: true, streaming: false, draft: "" });
    expect(state.status === "streaming" && state.stream.result?.hits).toHaveLength(1);
  });

  it("keeps the matches and marks the answer unavailable when the connection drops", async () => {
    const s = scripted();
    let state = { status: "idle" } as StreamedAsk;
    const done = runAskStream("http://api/graphql", request, s.fetchFn, new AbortController().signal, (x) => (state = x));
    s.send("hits", hits);
    s.send("delta", { text: "tide" });
    await tick();
    s.fail();
    await done;
    expect(state.status).toBe("streaming");
    if (state.status !== "streaming") return;
    expect(state.stream).toMatchObject({ streaming: false, draft: "" });
    expect(state.stream.result?.hits).toHaveLength(1);
    expect(state.stream.result?.answerStatus).toBe("unavailable");
  });

  it("explains a refused request", async () => {
    let state = { status: "idle" } as StreamedAsk;
    await runAskStream("http://api/graphql", request, async () => ({ ok: false, status: 503, body: null }), new AbortController().signal, (x) => (state = x));
    expect(state.status).toBe("error");
    expect(state.status === "error" && state.message).toMatch(/unavailable|try again/i);
  });
});
