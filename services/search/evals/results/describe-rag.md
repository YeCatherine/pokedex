# Describe it: grounded answers from a local model

2026-12-19, ollama:qwen3:1.7b through Ollama on this Mac, index `fixtures`, 45 hand-written queries (`hand`).

| Measure | Value |
| --- | --- |
| Retrieval recall@5 (what the model reads) | 100% |
| Answers returned (passed the grounding check) | 100% |
| Answer cites the expected species | 93% |
| Answer cites it first | 93% |
| Answer latency p50 / p95 | 427.9 / 581.2 ms |
| Mean tokens in / out | 290.0 / 29.1 |
| Status counts | ok 45 |

An answer is dropped (status `ungrounded`) when it cites a species it was not shown or
names another catalogue species in its text; the hits are still returned. One run, no retries.
