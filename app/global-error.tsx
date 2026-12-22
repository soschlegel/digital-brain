"use client";

import { ErrorView } from "@/components/ui/error-view";

import "./globals.css";

/**
 * Letzte Rückfallebene: Fehler im Wurzel-Layout. Ersetzt das ganze Dokument
 * (eigenes <html>/<body>); das Farbschema folgt hier dem System.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="de">
      <body className="min-h-screen">
        <title>Fehler · Digital Brain</title>
        <ErrorView error={error} retry={retry} standalone />
      </body>
    </html>
  );
}
