/**
 * Abschnitt der Administration: „Zielseiten gespeicherter Links abrufen“
 * (Standard aus). Eigene Datei, damit die Verwaltungsseite nur eine Zeile
 * dafür braucht. Die Aktion prüft selbst auf Admin (lib/bookmarks/fetch-settings.ts).
 */
import { setBookmarkFetchAction } from "@/app/(app)/verwaltung/link-fetch-actions";
import { Guide } from "@/components/ui/guide";
import { SettingSwitch } from "@/components/ui/switch";
import { isBookmarkFetchEnabled } from "@/lib/bookmarks/fetch-settings";

export async function BookmarkFetchSettings() {
  const enabled = await isBookmarkFetchEnabled();
  return (
    <section id="zielseiten" className="card flex max-w-xl scroll-mt-20 flex-col gap-3 sm:scroll-mt-6" data-testid="bookmark-fetch-settings">
      <SettingSwitch
        heading
        id="schalter-zielseiten"
        label="Zielseiten gespeicherter Links abrufen"
        hintTestId="bookmark-fetch-settings-status"
        hint={enabled ? "Eingeschaltet. Neue und geänderte Links werden abgerufen." : "Ausgeschaltet (Standard) — die App ruft keine gespeicherten Links ab."}
        on={enabled}
        action={setBookmarkFetchAction.bind(null, !enabled)}
        confirm={enabled ? undefined : "Zielseiten abrufen? Alle bisher nie abgerufenen Links werden nach und nach abgerufen."}
        testId="bookmark-fetch-switch"
      />
      <Guide title="Erläuterung: Was wird abgerufen, wer sieht das?">
        <p className="muted">
          Eingeschaltet ruft der Server die Adresse jedes gespeicherten Links einmal ab (beim Speichern, bei neuer Adresse und über „Neu abrufen“) und
          nimmt den Text der Seite in die Suche auf. Nur öffentliche Adressen über die Standard-Ports, keine Anmeldung, keine Cookies, kein JavaScript;
          jede Seite höchstens 3 MB. Die Betreiber der Zielseiten sehen dabei die IP-Adresse dieses Servers. Die Datenschutzerklärung nennt das, solange
          der Abruf eingeschaltet ist.
        </p>
      </Guide>
    </section>
  );
}
