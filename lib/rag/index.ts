/**
 * RAG: Extraktion, Zerlegung, Embedding, Indexierung, Suche.
 * Überblick in docs/komponenten/rag-suche.md.
 */
export * from "./sources";
export * from "./indexing";
export * from "./search";
export { embedQuery, embedPassages } from "./embedder";
