/**
 * Abschnitt der Administration: „Öffentliche Teilen-Links“ (Standard aus).
 * Die Aktion prüft selbst auf Admin (lib/shares/settings.ts).
 */
import { setPublicSharingAction } from "@/app/(app)/verwaltung/public-share-actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { Guide } from "@/components/ui/guide";
import { prisma } from "@/lib/prisma";
import { openShareWhere } from "@/lib/shares/service";
import { isPublicSharingEnabled } from "@/lib/shares/settings";

export async function PublicSharingSettings() {
  const [enabled, open] = await Promise.all([isPublicSharingEnabled(), prisma.publicShare.count({ where: openShareWhere() })]);
  return (
    <section className="card flex max-w-xl flex-col gap-3" id="oeffentliche-links" data-testid="public-share-settings">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Öffentliche Teilen-Links</h2>
        <HelpLink to="oeffentlichTeilenAdmin" compact />
      </div>
      <p className="text-sm" data-testid="public-share-settings-status">
        {enabled
          ? `Eingeschaltet. Wer bearbeiten darf, kann Notizen und Links über eine Adresse ohne Anmeldung zeigen (zurzeit ${open} aktiv).`
          : `Ausgeschaltet (Standard) — für Nutzer unsichtbar${open > 0 ? `; ${open} vorhandene Links liefern „nicht gefunden“` : ""}.`}
      </p>
      <Guide title="Erläuterung: Was bedeutet das Einschalten?">
        <p className="muted">
          Eingeschaltet erscheint an Notizen und gespeicherten Links unter „Mehr“ der Punkt „Öffentlich teilen …“ — für alle, die dort bearbeiten
          dürfen, in privaten Projekten nur für den Eigentümer, nie per API-Key. Der Link zeigt den jeweils aktuellen Stand, nur lesend, optional mit
          Passwort und Ablauf, eingebundene Bilder und Anhänge vom selben Ort eingeschlossen. Die Seite unter <code>/s/…</code> ist{" "}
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
      {enabled ? (
        <ActionForm
          action={setPublicSharingAction.bind(null, false)}
          submitLabel="Ausschalten"
          submitClassName="btn"
          confirm="Öffentliche Links ausschalten? Alle vorhandenen Links liefern sofort „nicht gefunden“ (beim Wiedereinschalten gelten sie wieder)."
        >
          {null}
        </ActionForm>
      ) : (
        <ActionForm
          action={setPublicSharingAction.bind(null, true)}
          submitLabel="Einschalten"
          submitClassName="btn"
          confirm="Öffentliche Links einschalten? Nutzer können dann Inhalte ohne Anmeldung zeigen."
        >
          {null}
        </ActionForm>
      )}
    </section>
  );
}
