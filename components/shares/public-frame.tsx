/** Rücksprung eines Eintrags: Seite und Name des geteilten Topics. */
export type PublicBack = { href: string; title: string };

/**
 * Rahmen der öffentlichen Seite /s/<token>: ohne Seitenleiste, Navigation,
 * Anmeldung oder sonstige Hinweise auf die Instanz. Fußzeile mit schlichtem
 * Hinweis und der Datenschutzerklärung (öffentliche Seite). Normale Links
 * statt next/link — nichts wird vorab geladen. `wide` für PDFs, Quelltext und
 * Grafiken, `back` führt aus einem Eintrag zurück ins geteilte Topic.
 */
export function PublicShareFrame({ children, wide = false, back }: { children: React.ReactNode; wide?: boolean; back?: PublicBack }) {
  return (
    <div className={`mx-auto flex min-h-screen ${wide ? "max-w-6xl" : "max-w-3xl"} flex-col gap-6 px-4 py-8`} data-testid="public-share">
      <main className="flex min-w-0 flex-1 flex-col gap-4">
        {back && (
          <p className="min-w-0 text-sm [overflow-wrap:anywhere]">
            <a href={back.href} className="link inline-flex min-h-11 items-center sm:min-h-0" data-testid="public-share-back">
              ← {back.title}
            </a>
          </p>
        )}
        {children}
      </main>
      <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-4 text-xs text-muted" data-testid="public-share-footer">
        <span>Geteilt über Digital Brain</span>
        <a href="/datenschutz" className="link" rel="noreferrer">
          Datenschutzerklärung
        </a>
      </footer>
    </div>
  );
}
