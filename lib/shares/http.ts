/** Gemeinsame Antworten der öffentlichen Route-Handler unter /s/ (Dateien, HTML-Vorschau). */
export const PUBLIC_ROUTE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

/** Immer dieselbe schlichte 404 — sie verrät nicht, woran es lag. */
export function publicPlainNotFound(): Response {
  return new Response("Nicht gefunden.", { status: 404, headers: { ...PUBLIC_ROUTE_HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
}
