import Link from "next/link";

import { archiveInfo, topicArchiveInfo } from "@/lib/projects/archive";

/**
 * Hinweis über dem Inhalt eines archivierten Projekts (Projekt- und
 * Topicseiten): sagt, was geht und was nicht — statt Knöpfe nur
 * auszugrauen. Wer wiederherstellen darf, bekommt den Weg dorthin.
 */
export async function ArchivedNotice({ projectId, profileHref }: { projectId: string; profileHref: string | null }) {
  const info = await archiveInfo(projectId);
  const when = info ? new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" }).format(info.at) : null;
  return (
    <div role="note" className="rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm" data-testid="archived-notice">
      <p>
        <span className="font-medium">Dieses Projekt ist archiviert und für alle schreibgeschützt</span>
        {when ? ` (seit ${when}${info?.by ? `, von ${info.by}` : ""})` : ""}. Lesen, Suchen und Exportieren gehen weiter; Anlegen, Ändern,
        Verschieben und Abhaken nicht. Erinnerungen, Spiegel, Sicherung und KI-Kurzfassungen ruhen.
      </p>
      {profileHref && (
        <p className="mt-1">
          <Link href={profileHref} className="link">
            Wiederherstellen oder löschen
          </Link>
        </p>
      )}
    </div>
  );
}

/**
 * Hinweis über dem Inhalt eines archivierten Topics (Regel 7a) — wie beim
 * Projekt. Steht nur, wenn das Projekt selbst nicht archiviert ist (dessen
 * Hinweis hat Vorrang).
 */
export async function ArchivedTopicNotice({ topicId, profileHref }: { topicId: string; profileHref: string | null }) {
  const info = await topicArchiveInfo(topicId);
  const when = info ? new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" }).format(info.at) : null;
  return (
    <div role="note" className="rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm" data-testid="archived-topic-notice">
      <p>
        <span className="font-medium">Dieses Topic ist archiviert und für alle schreibgeschützt</span>
        {when ? ` (seit ${when}${info?.by ? `, von ${info.by}` : ""})` : ""}. Lesen, Suchen und Exportieren gehen weiter; Anlegen, Ändern,
        Verschieben und Abhaken nicht. Es fehlt in Seitenleiste, Listen, Aufgaben und Erinnerungen.
      </p>
      {profileHref && (
        <p className="mt-1">
          <Link href={profileHref} className="link inline-flex min-h-11 items-center">
            Wiederherstellen
          </Link>
        </p>
      )}
    </div>
  );
}
