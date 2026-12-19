# Smart search answers (RAG over the search hits)

Run on 2026-12-19, arm64 Darwin 27.2.0, over the 142 questions in `evals/queries.jsonl`:

    uv run python -m pokedex_search.answer_eval                         # facts writer
    uv run python -m pokedex_search.answer_eval --llm ollama:qwen3:1.7b # local model

| Writer | Answered | Passed the grounding check | Fell back to facts | Cites a relevant creature | Latency p50 / p95 | Tokens in / out (mean) |
|---|---|---|---|---|---|---|
| facts (no model) | 142/142 | 142/142 | — | 137/142 | under 1 ms | — |
| ollama qwen3:1.7b (local) | 142/142 | 133/142 | 9 | 137/142 | 675.7 / 1223.1 ms | 344.3 / 60.6 |

The grounding check (`answer.grounded`): every cited creature is one of the
hits, no other catalogue creature is named unless the question named it, and
every number in the answer appears in the cited creatures' facts or in the
question's own filter. A model answer that fails it is replaced by the facts
answer and reported as `answer_status: "ungrounded"`; nothing unchecked reaches
the page. The 9 fallbacks were typo, type, paraphrase, evolution, composite questions.

"Cites a relevant creature" counts answers whose citations include at least one
creature the eval marks relevant. It is the same 137 for both writers
because both cite from the same top hits.

Not measured: a hosted model (paid calls are out of scope here).
