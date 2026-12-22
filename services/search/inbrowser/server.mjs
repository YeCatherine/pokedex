// Transformers.js embeddings behind the OpenAI-compatible POST /v1/embeddings,
// so the search service compares the in-browser model like any other provider.
//
//   MODEL   Hugging Face id (default Xenova/all-MiniLM-L6-v2, the ONNX export of all-MiniLM-L6-v2)
//   DTYPE   weights: q8 (default, what a browser would download) | fp32
//   DEVICE  cpu (onnxruntime-node, default) | coreml | webgpu (Node offers no WASM backend)
//   PORT    default 5330
//
// Runs in Node: the same library and model files a browser loads, but not a
// browser; latency in a real browser (WASM or WebGPU) is a separate measurement.
import { createServer } from "node:http";
import { pipeline } from "@huggingface/transformers";

const MODEL = process.env.MODEL || "Xenova/all-MiniLM-L6-v2";
const DTYPE = process.env.DTYPE || "q8";
const DEVICE = process.env.DEVICE || "cpu";
const PORT = Number(process.env.PORT || 5330);

const extract = await pipeline("feature-extraction", MODEL, {
  dtype: DTYPE,
  device: DEVICE,
});

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health")
    return send(res, 200, { model: MODEL, dtype: DTYPE, device: DEVICE });
  // OpenAI-compatible model list: the gateway's availability check calls it, as for llama.cpp and vLLM.
  if (req.method === "GET" && req.url === "/v1/models")
    return send(res, 200, {
      object: "list",
      data: [{ id: MODEL, object: "model", owned_by: "transformers.js" }],
    });
  if (req.method !== "POST" || req.url !== "/v1/embeddings")
    return send(res, 404, { error: "not found" });
  let raw = "";
  for await (const chunk of req) raw += chunk;
  let input;
  try {
    input = JSON.parse(raw).input;
  } catch {
    return send(res, 400, { error: "invalid JSON" });
  }
  const texts = typeof input === "string" ? [input] : input;
  if (!Array.isArray(texts) || !texts.every((t) => typeof t === "string"))
    return send(res, 400, { error: "input must be strings" });
  const output = await extract(texts, { pooling: "mean", normalize: true });
  const vectors = output.tolist();
  send(res, 200, {
    object: "list",
    model: MODEL,
    data: vectors.map((embedding, index) => ({
      object: "embedding",
      index,
      embedding,
    })),
    usage: { prompt_tokens: 0, total_tokens: 0 },
  });
}).listen(PORT, "127.0.0.1", () =>
  console.log(
    `transformers.js ${MODEL} (${DTYPE}, ${DEVICE}) on http://127.0.0.1:${PORT}/v1`,
  ),
);
