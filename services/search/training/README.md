# Fine-tuning a small model for Ask (MLX LoRA)

The Ask task for a model: a question in, the search filter as JSON out (the
fields of `ParsedQuery` without the free text), the job the rule parser
(`pokedex_search.query.parse`) does today. This folder trains a LoRA adapter
for `Qwen3-1.7B` on it and measures base against tuned on the 142 eval
questions. Results: [`../evals/results/finetune.md`](../evals/results/finetune.md).

**MLX was used, not Unsloth.** The training ran with
[MLX-LM](https://github.com/ml-explore/mlx-lm) on Apple Silicon (this Mac).
Unsloth needs an NVIDIA GPU (CUDA), which this machine does not have, so it
was not used; the older recipe in `../finetune/` (Unsloth, for the re-ranker)
is still not run.

| File | What it does |
| --- | --- |
| `ask.py` | The task: the system prompt, the catalogue card the model reads (types with everyday words, moves with effects, abilities, names), reply parsing, the gold filter of each eval question, Wilson and bootstrap intervals |
| `build_data.py` | Training data: 260 fixture questions in phrasings the evals never use plus 360 from random 30-species slices of the 1,025 real species, each slice with its own card; labels from the catalogue data, not from the rule parser |
| `lora.yaml` | MLX-LM LoRA settings (rank 8 on the attention projections of the last 16 blocks, 300 iterations, batch 2) |
| `to_gguf.py` | Fused MLX weights to a GGUF file Ollama loads (see below why not llama.cpp's converter) |
| `eval_ask.py` | The eval: rules, base and tuned models through the Model Gateway client, exact-filter accuracy, valid-JSON rate, latency, 95% intervals |
| `tests/` | `uv run pytest training`: every gold filter selects exactly the eval's expected creatures; no training or validation question equals an eval question; the eval scores replies strictly |

## Rebuild

Weights, adapters and GGUF files are not committed (the fused model is 3.4 GB,
the GGUF 4.1 GB, the quantized Ollama model 1.3 GB). On the machine that ran
it they live outside the repository in `~/Work/Catherine/.cache/pokedex-ft/`
(`run1/adapters`, `run1/fused`, `run1/*.gguf`), the base weights in the
Hugging Face cache next to it, and the models in Ollama as
`pokedex-ask-lora` and `pokedex-ask-base-control`. To rebuild from scratch
(about 30 minutes of training on an M3 Max, peak memory 6.7 GB):

```sh
# a virtual environment outside the repository
uv venv --python 3.13 ~/ft/venv && VIRTUAL_ENV=~/ft/venv uv pip install mlx-lm gguf
cd services/search
uv run python -m training.build_data ~/ft/data                     # train.jsonl 556, valid.jsonl 62
~/ft/venv/bin/mlx_lm.lora -c training/lora.yaml --data ~/ft/data --adapter-path ~/ft/run1/adapters
~/ft/venv/bin/mlx_lm.fuse --model Qwen/Qwen3-1.7B --adapter-path ~/ft/run1/adapters --save-path ~/ft/run1/fused
# reference GGUF: the blob of Ollama's own qwen3:1.7b (the FROM line of `ollama show qwen3:1.7b --modelfile`)
~/ft/venv/bin/python training/to_gguf.py ~/ft/run1/fused <qwen3:1.7b blob> ~/ft/run1/pokedex-ask-lora-f16.gguf
# a Modelfile: FROM the GGUF, then the TEMPLATE and PARAMETER lines of `ollama show qwen3:1.7b --modelfile`
ollama create pokedex-ask-lora -f Modelfile --quantize q4_K_M
uv run python -m training.eval_ask --out ~/ft/ask-eval.json --timing 30 \
  rules ollama:qwen3:1.7b ollama:qwen3:1.7b@fewshot ollama:pokedex-ask-lora ollama:pokedex-ask-base-control
```

`pokedex-ask-base-control` is the untuned Hugging Face weights through the
same `to_gguf.py` and `--quantize q4_K_M` path: if it scores like Ollama's own
`qwen3:1.7b`, the conversion is not what changed the tuned model's score.

## Why a converter of its own

`ollama create` from the fused safetensors stops with `unsupported
architecture "Qwen3ForCausalLM"`, and llama.cpp's `convert_hf_to_gguf.py`
imports PyTorch, which this setup does not install. A LoRA fine-tune changes
weights only, so `to_gguf.py` copies every metadata key (sizes, tokenizer,
chat template) from the GGUF of the same base model that Ollama already has,
writes the fused weights under the same tensor names in F16 (norms in F32, as
in the reference), and checks every name and shape against the reference
before writing. Ollama then quantizes it to Q4_K_M like its own model.
