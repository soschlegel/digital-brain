/**
 * Abschnitt der Administration: „Zielseiten gespeicherter Links abrufen“
 * (Standard aus). Eigene Datei, damit die Verwaltungsseite nur eine Zeile
 * dafür braucht. Die Aktion prüft selbst auf Admin (lib/bookmarks/fetch-settings.ts).
 */
import { setBookmarkFetchAction } from "@/app/(app)/verwaltung/link-fetch-actions";
import { ActionForm } from "@/components/action-form";
import { isBookmarkFetchEnabled } from "@/lib/bookmarks/fetch-settings";

export async function BookmarkFetchSettings() {
  const enabled = await isBookmarkFetchEnabled();
  return (
    <section className="card flex max-w-xl flex-col gap-3" data-testid="bookmark-fetch-settings">
      <h2 className="font-semibold">Zielseiten gespeicherter Links abrufen</h2>
      <p className="text-sm muted">
        Eingeschaltet ruft der Server die Adresse jedes gespeicherten Links einmal ab (beim Speichern, bei neuer Adresse und über „Neu abrufen“) und
        nimmt den Text der Seite in die Suche auf. Nur öffentliche Adressen über die Standard-Ports, keine Anmeldung, keine Cookies, kein JavaScript;
        jede Seite höchstens 3 MB. Die Betreiber der Zielseiten sehen dabei die IP-Adresse dieses Servers. Die Datenschutzerklärung nennt das, solange
        der Abruf eingeschaltet ist.
      </p>
      <p className="text-sm" data-testid="bookmark-fetch-settings-status">
        {enabled ? "Eingeschaltet. Neue und geänderte Links werden abgerufen." : "Ausgeschaltet (Standard) — die App ruft keine gespeicherten Links ab."}
      </p>
      {enabled ? (
        <ActionForm action={setBookmarkFetchAction.bind(null, false)} submitLabel="Ausschalten" submitClassName="btn">
          {null}
        </ActionForm>
      ) : (
        <ActionForm
          action={setBookmarkFetchAction.bind(null, true)}
          submitLabel="Einschalten"
          submitClassName="btn"
          confirm="Zielseiten abrufen? Alle bisher nie abgerufenen Links werden nach und nach abgerufen."
        >
          {null}
        </ActionForm>
      )}
    </section>
  );
}
