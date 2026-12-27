/**
 * Abschnitt der Administration: „Öffentliche Teilen-Links“ (Standard aus).
 * Die Aktion prüft selbst auf Admin (lib/shares/settings.ts).
 */
import { setPublicSharingAction } from "@/app/(app)/verwaltung/public-share-actions";
import { HelpLink } from "@/components/HelpLink";
import { Guide } from "@/components/ui/guide";
import { SettingSwitch } from "@/components/ui/switch";
import { prisma } from "@/lib/prisma";
import { openShareWhere } from "@/lib/shares/service";
import { isPublicSharingEnabled } from "@/lib/shares/settings";

export async function PublicSharingSettings() {
  const [enabled, open] = await Promise.all([isPublicSharingEnabled(), prisma.publicShare.count({ where: openShareWhere() })]);
  return (
    <section id="oeffentliche-links" className="card flex scroll-mt-20 flex-col gap-3 sm:scroll-mt-6" data-testid="public-share-settings">
      <SettingSwitch
        heading
        id="schalter-oeffentliche-links"
        label="Öffentliche Teilen-Links"
        hintTestId="public-share-settings-status"
        hint={
          enabled
            ? `Eingeschaltet. Wer bearbeiten darf, kann Notizen, Links, Dateien und Grafiken über eine Adresse ohne Anmeldung zeigen, wer ein Topic verwaltet, auch das ganze Topic (zurzeit ${open} aktiv).`
            : `Ausgeschaltet (Standard) — für Nutzer unsichtbar${open > 0 ? `; ${open} vorhandene Links liefern „nicht gefunden“` : ""}.`
        }
        help={<HelpLink to="oeffentlichTeilenAdmin" compact />}
        on={enabled}
        action={setPublicSharingAction.bind(null, !enabled)}
        confirm={
          enabled
            ? "Öffentliche Links ausschalten? Alle vorhandenen Links liefern sofort „nicht gefunden“ (beim Wiedereinschalten gelten sie wieder)."
            : "Öffentliche Links einschalten? Nutzer können dann Inhalte ohne Anmeldung zeigen."
        }
        testId="public-share-switch"
      />
      <Guide title="Erläuterung: Was bedeutet das Einschalten?">
        <p className="muted">
          Eingeschaltet erscheint an Notizen, gespeicherten Links, Dateien und Grafiken unter „Mehr“ der Punkt „Öffentlich teilen …“ — für alle, die
          dort bearbeiten dürfen, in privaten Projekten nur für den Eigentümer, nie per API-Key. Der Link zeigt den jeweils aktuellen Stand, nur
          lesend, optional mit Passwort und Ablauf, eingebundene Bilder und Anhänge vom selben Ort eingeschlossen. Wer ein Topic verwaltet, kann es
          als Ganzes teilen: Der Link zeigt dann alles, was gerade darin liegt, auch später Hinzugefügtes — ohne Archiviertes und Repos. Die Seite unter <code>/s/…</code> ist{" "}
          <strong>ohne Anmeldung aus dem Internet erreichbar</strong>, sobald die Instanz es ist.
        </p>
        <p className="muted">
          Ausschalten wirkt sofort: Jeder vorhandene Link antwortet dann mit „nicht gefunden“. Die Links bleiben gespeichert und gelten nach dem
          Wiedereinschalten wieder, sofern sie nicht abgelaufen oder widerrufen sind. Wer einzelne Links beenden will, widerruft sie.
        </p>
        <p className="muted">
          Die Zugriffslogs deines Reverse-Proxys enthalten die vollständige Adresse samt Geheimnis — beschränke den Zugang zu diesen Logs oder
          kürze dort den Pfad <code>/s/</code> (Betriebsdoku, Reverse-Proxy). Die Datenschutzerklärung nennt die Funktion, solange sie eingeschaltet ist.
        </p>
      </Guide>
    </section>
  );
}
