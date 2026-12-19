"""LoRA fine-tune of a small re-ranker with Unsloth, exported to GGUF for llama.cpp / Ollama.

NOT RUN in this repository: Unsloth training needs an NVIDIA GPU (CUDA), which
the machine these results come from does not have. Run it where one is
available, e.g. a rented GPU, after the owner has approved the cost.

    uv run python -m pokedex_search.finetune_data finetune/data/rerank.jsonl
    pip install unsloth          # on the GPU machine
    python finetune/train_unsloth.py finetune/data/rerank.jsonl

Then serve and compare it like any other provider:

    llama-server -m pokedex-reranker/unsloth.Q4_K_M.gguf --port 5321
    LLAMACPP_URL=http://127.0.0.1:5321/v1 uv run python -m pokedex_search.compare \\
        ollama:nomic-embed-text --rerank llamacpp:pokedex-reranker
"""

import json
import sys

from datasets import Dataset
from trl import SFTConfig, SFTTrainer
from unsloth import FastLanguageModel

BASE = "unsloth/Qwen3-1.7B"  # the model the un-tuned re-ranker row uses (qwen3:1.7b)


def main(path: str) -> None:
    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=BASE, max_seq_length=4096, load_in_4bit=True
    )
    model = FastLanguageModel.get_peft_model(
        model,
        r=16,
        lora_alpha=16,
        lora_dropout=0,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        use_gradient_checkpointing="unsloth",
        random_state=7,
    )
    with open(path) as f:
        rows = [json.loads(line) for line in f]
    texts = [
        # Same prompt the service sends; no thinking, the answer is the JSON ranking.
        tokenizer.apply_chat_template(r["messages"], tokenize=False, enable_thinking=False)
        for r in rows
    ]
    trainer = SFTTrainer(
        model=model,
        tokenizer=tokenizer,
        train_dataset=Dataset.from_dict({"text": texts}),
        args=SFTConfig(
            dataset_text_field="text",
            per_device_train_batch_size=2,
            gradient_accumulation_steps=4,
            num_train_epochs=3,
            learning_rate=2e-4,
            seed=7,
            output_dir="finetune/outputs",
        ),
    )
    trainer.train()
    model.save_pretrained_gguf("pokedex-reranker", tokenizer, quantization_method="q4_k_m")


if __name__ == "__main__":
    main(sys.argv[1])
