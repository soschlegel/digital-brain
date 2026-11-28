/**
 * ANDOCKSTELLE „Ziele auswerten“ (späterer Schritt, Issue #37) — heute ohne
 * Wirkung: Der Job-Typ ist nur deklariert, kein Worker-Handler ist
 * registriert, und nichts stellt ihn ein. Die App greift NIE auf die
 * Zieladresse eines Links zu.
 *
 * Plan (Einzelheiten in docs/komponenten/links.md, Abschnitt „Später: Ziele
 * auswerten“):
 *  1. Opt-in je Link (`Bookmark.fetchEnabled`) bzw. je Projekt; nur dann
 *     stellt `createBookmark`/`updateBookmark` nach dem COMMIT diesen Job ein
 *     und setzt `fetchState = PENDING`.
 *  2. Handler in `worker/handlers/bookmarks.ts`: Adresse prüfen wie beim
 *     Git-Spiegel (lib/git/mirror-url.ts: nur öffentliche Adressen, alle
 *     aufgelösten IPs prüfen und für die Verbindung festnageln, Weiterleitungen
 *     einzeln erneut prüfen), Zeit- und Größenlimit, nur text/html,
 *     text/plain, application/pdf, robots.txt und Rate-Limit je Host.
 *  3. Ergebnis in `fetchState`/`fetchedAt`/`fetchError`/`finalUrl`/
 *     `contentType`/`contentTitle`/`contentText`, danach
 *     `requestIndex("BOOKMARK", id)`; `bookmarkIndexText` (./source.ts) nimmt
 *     dann `contentText` mit auf.
 */
declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** NOCH NICHT REGISTRIERT: Zielseite eines Links abrufen und auswerten (siehe oben). */
    "bookmark.fetch": { bookmarkId: string };
  }
}

export {};
