/**
 * ANDOCKSTELLE RAG: Einstellungen für @huggingface/transformers aus der
 * Umgebung. Vor dem ersten `pipeline(...)` aufrufen.
 *
 *  - TRANSFORMERS_CACHE_DIR: Ordner mit dem Modell (im Image eingebacken,
 *    lokal ./data/models).
 *  - TRANSFORMERS_OFFLINE=1: nie aus dem Netz laden (im Image gesetzt).
 *
 * Dieselbe Logik nutzt docker/fetch-model.mjs beim Image-Bau.
 */
export const EMBEDDING_MODEL = "Xenova/multilingual-e5-small";
export const EMBEDDING_DIMENSIONS = 384;

type TransformersEnv = { cacheDir: string | null; allowRemoteModels: boolean; allowLocalModels: boolean };

export function applyTransformersEnv(env: TransformersEnv, vars: NodeJS.ProcessEnv = process.env): void {
  if (vars.TRANSFORMERS_CACHE_DIR) env.cacheDir = vars.TRANSFORMERS_CACHE_DIR;
  if (vars.TRANSFORMERS_OFFLINE === "1" || vars.TRANSFORMERS_OFFLINE === "true") env.allowRemoteModels = false;
}
