"use client";

/**
 * Deutsche Fehlerseite statt der englischen Standardseite von Next.js
 * (app/error.tsx, app/(app)/error.tsx, app/global-error.tsx). Zeigt keine
 * technischen Einzelheiten — Fehler aus Server-Komponenten kommen ohnehin
 * nur als allgemeine Meldung an —, höchstens klein die Kennung (`digest`),
 * mit der sich der Eintrag im Server-Log finden lässt.
 *
 * „Zur Übersicht“ ist ein gewöhnlicher Link (volles Neuladen): Er muss auch
 * dann gehen, wenn der App-Rahmen selbst kaputt ist.
 */
export function ErrorView({ error, retry, standalone = false }: { error: unknown; retry: () => void; standalone?: boolean }) {
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  const Tag = standalone ? "main" : "section";
  return (
    <Tag className={`flex max-w-md flex-col gap-3 ${standalone ? "mx-auto px-4 py-16" : "py-6"}`} data-testid="error-view">
      <h1 className="text-2xl font-semibold">Da ist etwas schiefgegangen</h1>
      <p className="muted">
        Diese Seite ließ sich gerade nicht anzeigen. Das liegt nicht an dir. Lade sie neu; klappt es dann immer noch nicht, versuch es etwas später noch einmal.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={() => retry()}>
          Neu laden
        </button>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- bewusst volles Neuladen, siehe oben */}
        <a href="/" className="btn">
          Zur Übersicht
        </a>
      </div>
      {digest && <p className="text-xs text-muted">Fehlerkennung: {digest}</p>}
    </Tag>
  );
}
