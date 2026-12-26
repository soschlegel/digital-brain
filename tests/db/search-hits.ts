import { search } from "@/lib/rag/search";

/** Nur die Trefferliste — für Tests, die Rechte, Filter oder Reihenfolge prüfen. */
export async function searchHits(...args: Parameters<typeof search>) {
  return (await search(...args)).hits;
}
