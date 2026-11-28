// Nur für den Image-Bau: lädt das Embedding-Modell in TRANSFORMERS_CACHE_DIR,
// damit der Container zur Laufzeit nichts aus dem Netz holt
// (TRANSFORMERS_OFFLINE=1). Rechnet einmal zur Probe ein Embedding.
//
//   TRANSFORMERS_CACHE_DIR=/opt/models node docker/fetch-model.mjs
import { env, pipeline } from "@huggingface/transformers";

const model = process.env.EMBEDDING_MODEL || "Xenova/multilingual-e5-small";
const dir = process.env.TRANSFORMERS_CACHE_DIR;
if (!dir) {
  console.error("TRANSFORMERS_CACHE_DIR fehlt.");
  process.exit(1);
}
env.cacheDir = dir;

const extractor = await pipeline("feature-extraction", model, { dtype: "q8" });
const out = await extractor("passage: Probe", { pooling: "mean", normalize: true });
console.log(`[fetch-model] ${model} in ${dir} geladen, Dimension ${out.dims.at(-1)}.`);
if (out.dims.at(-1) !== 384) process.exit(1);
