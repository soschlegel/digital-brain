/**
 * Gemeinsamer Embedder (multilingual-e5-small, 384 Dimensionen, q8 wie im
 * Image eingebacken — docker/fetch-model.mjs). Wird beim ersten Aufruf
 * geladen und danach je Prozess wiederverwendet: im Worker für Passagen,
 * im Web-Prozess für Suchanfragen.
 *
 * e5 erwartet Präfixe: "passage: " für Inhalte, "query: " für Anfragen.
 * Vektoren sind normalisiert — Kosinus-Abstand = 1 − Skalarprodukt.
 */
import { computeThreadsEnabled, embedInThread } from "@/lib/compute/host";

import { applyTransformersEnv, EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "./transformers-env";

type Extractor = (
  texts: string | string[],
  opts: { pooling: "mean"; normalize: boolean },
) => Promise<{ dims: number[]; tolist(): unknown }>;

const globalForEmbedder = globalThis as unknown as { __dbEmbedder?: Promise<Extractor> };

async function loadExtractor(): Promise<Extractor> {
  const t = await import("@huggingface/transformers");
  applyTransformersEnv(t.env);
  const pipe = await t.pipeline("feature-extraction", EMBEDDING_MODEL, { dtype: "q8" });
  return pipe as unknown as Extractor;
}

/** Lädt das Modell (einmal je Prozess). Fehlschlag wird nicht gemerkt — nächster Aufruf versucht es erneut. */
export function getExtractor(): Promise<Extractor> {
  if (!globalForEmbedder.__dbEmbedder) {
    globalForEmbedder.__dbEmbedder = loadExtractor().catch((err) => {
      globalForEmbedder.__dbEmbedder = undefined;
      throw err;
    });
  }
  return globalForEmbedder.__dbEmbedder;
}

/**
 * Stapelgröße: gemessen (Issue #60) waren 4 Abschnitte je Aufruf am
 * schnellsten — größere Stapel bringen kaum Durchsatz, weil kürzere Texte auf
 * die Länge des längsten aufgefüllt werden, und blockieren länger.
 */
export const EMBED_BATCH_SIZE = 4;
/** Abschnitte je Nachricht an den Einbett-Thread (Abbruch greift zwischen den Nachrichten). */
const THREAD_GROUP = 32;

/** Bettet Texte ein, die das Präfix schon tragen ("passage: …"/"query: …"). */
export async function embedTexts(texts: string[], opts: { batchSize?: number; signal?: AbortSignal } = {}): Promise<number[][]> {
  if (texts.length === 0) return [];
  // Im Worker-Prozess rechnet ein eigener Thread (lib/compute/host.ts) — die
  // Ereignisschleife bleibt frei für andere Jobs.
  if (computeThreadsEnabled() && opts.batchSize === undefined) {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += THREAD_GROUP) {
      opts.signal?.throwIfAborted();
      const part = await embedInThread(texts.slice(i, i + THREAD_GROUP), opts.signal);
      if (!part) break;
      out.push(...part);
    }
    if (out.length === texts.length) return out;
  }
  const extractor = await getExtractor();
  const size = opts.batchSize ?? EMBED_BATCH_SIZE;
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += size) {
    opts.signal?.throwIfAborted();
    const batch = texts.slice(i, i + size);
    const res = await extractor(batch, { pooling: "mean", normalize: true });
    const rows = res.tolist() as number[][];
    for (const r of rows) {
      if (r.length !== EMBEDDING_DIMENSIONS) throw new Error(`Embedding hat ${r.length} statt ${EMBEDDING_DIMENSIONS} Dimensionen.`);
      out.push(r);
    }
  }
  return out;
}

/** Passagen (Inhalte) einbetten; `texts` OHNE Präfix → wird ergänzt, falls es fehlt. */
export function embedPassages(texts: string[], opts: { signal?: AbortSignal } = {}): Promise<number[][]> {
  return embedTexts(
    texts.map((t) => (t.startsWith("passage: ") ? t : `passage: ${t}`)),
    opts,
  );
}

export async function embedQuery(query: string): Promise<number[]> {
  const [v] = await embedTexts([`query: ${query}`]);
  return v;
}

/** pgvector-Literal "[0.1,0.2,…]" — als Parameter übergeben und mit ::vector casten. */
export function toVectorLiteral(v: readonly number[]): string {
  if (v.length !== EMBEDDING_DIMENSIONS || v.some((x) => !Number.isFinite(x))) throw new Error("Ungültiger Vektor.");
  return `[${v.join(",")}]`;
}
