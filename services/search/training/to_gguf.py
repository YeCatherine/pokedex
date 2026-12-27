"""Write a fused MLX Qwen3 model as a GGUF file Ollama can load.

  python training/to_gguf.py <fused dir> <reference.gguf> <out.gguf>

Ollama cannot import Qwen3 safetensors ("unsupported architecture
Qwen3ForCausalLM"), and llama.cpp's convert_hf_to_gguf.py needs PyTorch. A LoRA
fine-tune changes weights, not the architecture or the tokenizer, so this
copies every metadata key (architecture sizes, tokenizer, chat template) from
the reference GGUF of the same base model (Ollama's own qwen3:1.7b blob) and
writes the fused weights under the same tensor names, in F16 (norms in F32,
as the reference has them). `ollama create --quantize q4_K_M` then quantizes
it like the reference.

Runs in the MLX virtual environment (mlx, numpy, gguf); not part of the service.
"""

from __future__ import annotations

import sys
from pathlib import Path

import gguf
import mlx.core as mx
import numpy as np

SKIP_KEYS = {"general.file_type", "general.quantization_version"}


def hf_to_gguf_name(name: str) -> str:
    """Qwen3 Hugging Face tensor names to llama.cpp's GGUF names."""
    if name == "model.embed_tokens.weight":
        return "token_embd.weight"
    if name == "model.norm.weight":
        return "output_norm.weight"
    if name == "lm_head.weight":
        return "output.weight"
    parts = name.split(".")
    assert parts[:2] == ["model", "layers"], name
    block, rest = parts[2], ".".join(parts[3:])
    table = {
        "input_layernorm.weight": "attn_norm.weight",
        "post_attention_layernorm.weight": "ffn_norm.weight",
        "self_attn.q_proj.weight": "attn_q.weight",
        "self_attn.k_proj.weight": "attn_k.weight",
        "self_attn.v_proj.weight": "attn_v.weight",
        "self_attn.o_proj.weight": "attn_output.weight",
        "self_attn.q_norm.weight": "attn_q_norm.weight",
        "self_attn.k_norm.weight": "attn_k_norm.weight",
        "mlp.gate_proj.weight": "ffn_gate.weight",
        "mlp.up_proj.weight": "ffn_up.weight",
        "mlp.down_proj.weight": "ffn_down.weight",
    }
    return f"blk.{block}.{table[rest]}"


def load_fused(directory: Path) -> dict[str, np.ndarray]:
    weights: dict[str, mx.array] = {}
    for file in sorted(directory.glob("*.safetensors")):
        weights.update(mx.load(str(file)))
    out = {}
    for name, value in weights.items():
        target = hf_to_gguf_name(name)
        dtype = mx.float32 if target.endswith("norm.weight") else mx.float16
        out[target] = np.array(value.astype(dtype))
    if "output.weight" not in out:  # tied embeddings: the output layer is the embedding matrix
        out["output.weight"] = out["token_embd.weight"]
    return out


def copy_metadata(reader: gguf.GGUFReader, writer: gguf.GGUFWriter) -> None:
    for key, field in reader.fields.items():
        if key.startswith("GGUF.") or key in SKIP_KEYS or key == "general.architecture":
            continue
        kind = field.types[0]
        if kind == gguf.GGUFValueType.ARRAY:
            writer.add_key_value(key, field.contents(), kind, sub_type=field.types[-1])
        else:
            writer.add_key_value(key, field.contents(), kind)
    writer.add_file_type(gguf.LlamaFileType.MOSTLY_F16)
    writer.add_quantization_version(gguf.GGML_QUANT_VERSION)


def main(argv: list[str]) -> int:
    fused, reference, out = Path(argv[0]), Path(argv[1]), Path(argv[2])
    reader = gguf.GGUFReader(reference)
    expected = {t.name: tuple(int(d) for d in reversed(t.shape)) for t in reader.tensors}
    tensors = load_fused(fused)
    if set(tensors) != set(expected):
        missing, extra = sorted(set(expected) - set(tensors)), sorted(set(tensors) - set(expected))
        raise SystemExit(f"tensor names differ from the reference: missing {missing[:5]}, extra {extra[:5]}")
    for name, value in tensors.items():
        if tuple(value.shape) != expected[name]:
            raise SystemExit(f"{name}: shape {value.shape} but the reference has {expected[name]}")
    arch = reader.fields["general.architecture"].contents()
    writer = gguf.GGUFWriter(out, arch)
    copy_metadata(reader, writer)
    for t in reader.tensors:  # the reference's order
        writer.add_tensor(t.name, tensors[t.name])
    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()
    print(f"wrote {out} ({out.stat().st_size / 1e9:.2f} GB, {len(tensors)} tensors, F16)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
