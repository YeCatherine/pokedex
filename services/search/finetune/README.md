# Fine-tuning the re-ranker (recipe, not run here)

The service already re-ranks descriptive questions with an off-the-shelf
`qwen3:1.7b`. This folder is the path to a model tuned for this one job,
served through the same `llamacpp:` connector and measured on the same
evals, so a tuned model has to beat the un-tuned row in
`evals/results/providers.md` to be worth keeping.

| Step | Command | Status |
|---|---|---|
| 1. Build training data | `uv run python -m pokedex_search.finetune_data finetune/data/rerank.jsonl` | runs here; tested (`tests/test_finetune_data.py`) |
| 2. LoRA fine-tune + GGUF export | `python finetune/train_unsloth.py finetune/data/rerank.jsonl` | **not run**: needs an NVIDIA GPU |
| 3. Serve | `llama-server -m pokedex-reranker/unsloth.Q4_K_M.gguf --port 5321` | not run |
| 4. Compare | `LLAMACPP_URL=http://127.0.0.1:5321/v1 uv run python -m pokedex_search.compare ollama:nomic-embed-text --rerank llamacpp:pokedex-reranker` | not run |

**Data.** 40 examples: 8 moves × 5 phrasings of what the move does, in the
exact system and user prompt the service sends; the answer ranks every
creature that knows the move first, then the rest in retrieval order. Moves
that 8 or more creatures know are left out (every candidate would be right).
No training question equals an eval question (tested).

**Known limits.** 40 examples from one fictional catalogue is enough to teach
the output format and the task, not much more; the eval's paraphrase cases
use different words on purpose, so they measure whether the model learned the
task or memorised the effects. The training run would cost GPU time, which
needs the owner's approval first.
