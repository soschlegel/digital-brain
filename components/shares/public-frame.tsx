/**
 * Rahmen der öffentlichen Seite /s/<token>: ohne Seitenleiste, Navigation,
 * Anmeldung oder sonstige Hinweise auf die Instanz. Fußzeile mit schlichtem
 * Hinweis und der Datenschutzerklärung (öffentliche Seite). Normale Links
 * statt next/link — nichts wird vorab geladen.
 */
export function PublicShareFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-8" data-testid="public-share">
      <main className="flex min-w-0 flex-1 flex-col gap-4">{children}</main>
      <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-4 text-xs text-muted" data-testid="public-share-footer">
        <span>Geteilt über Digital Brain</span>
        <a href="/datenschutz" className="link" rel="noreferrer">
          Datenschutzerklärung
        </a>
      </footer>
    </div>
  );
}
