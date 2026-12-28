/**
 * Bausteine des Archivs einzelner Notizen und Links (Regel 7b,
 * lib/content/archive.ts): Hinweis auf der Detailseite, Abschnitt unter
 * „Mehr“ und der Zugang „Archiv (n)“ über den Listen. Rechte entscheidet der
 * Dienst (lib/access); `canArchive` steuert hier nur, ob der Knopf erscheint.
 */
import Link from "next/link";

import { setEntryArchivedAction } from "@/app/(app)/projekte/archive-actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { PublicTopicNoticeAt } from "@/components/shares/public-topic-notice-at";
import { entryArchiveInfo, type ArchiveEntryType } from "@/lib/content/archive";

import { MoreMenuSection } from "./more-menu";
import { RestoreEntryForm } from "./restore-entry-form";

const WORD = { note: { the: "Diese Notiz", it: "sie" }, link: { the: "Dieser Link", it: "ihn" } } as const;

/** Hinweis über einem archivierten Eintrag: was geht, was nicht — mit „Wiederherstellen“ für Berechtigte. */
export async function ArchivedEntryNotice({ type, id, topicId, canRestore }: { type: ArchiveEntryType; id: string; topicId: string | null; canRestore: boolean }) {
  const info = await entryArchiveInfo(type, id);
  if (!info) return null;
  const when = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeZone: "Europe/Berlin" }).format(info.at);
  return (
    <div role="note" className="flex flex-col gap-2 rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm" data-testid="archived-entry-notice">
      <p className="[overflow-wrap:anywhere]">
        <span className="font-medium">{WORD[type].the} ist archiviert und für alle schreibgeschützt</span> (seit {when}
        {info.by ? `, von ${info.by}` : ""}). Lesen, Suchen und Teilen-Links, die es schon gibt, gehen weiter; Bearbeiten, Abhaken,
        Stichworte, Verschieben und Löschen nicht. {canRestore ? `Zum Bearbeiten stell ${WORD[type].it} wieder her.` : ""}{" "}
        <HelpLink to="archivEintrag" label="Mehr zum Archiv" className="text-sm" />
      </p>
      {canRestore && (
        <>
          <PublicTopicNoticeAt topicId={topicId} />
          <RestoreEntryForm action={setEntryArchivedAction.bind(null, type, id, false)} />
        </>
      )}
    </div>
  );
}

/** Abschnitt „Archiv“ unter „Mehr“: archivieren (nur aktive Einträge; Wiederherstellen steht im Hinweis oben). */
export function ArchiveMenuSection({ type, id, archived, canArchive }: { type: ArchiveEntryType; id: string; archived: boolean; canArchive: boolean }) {
  if (!canArchive || archived) return null;
  return (
    <MoreMenuSection title="Archiv">
      <p className="text-xs text-muted" data-testid="archive-explain">
        Erledigtes aufräumen, ohne es zu löschen: {type === "note" ? "Die Notiz" : "Der Link"} verschwindet aus den Listen
        {type === "note" ? ", die Kästchen aus Aufgaben und Erinnerungen" : ""}, bleibt aber in der Suche (weiter unten) und unter „Archiv“
        auffindbar — für alle nur lesbar, bis jemand {WORD[type].it} wiederherstellt.{" "}
        <HelpLink to="archivEintrag" label="Mehr zum Archiv" className="text-xs" />
      </p>
      <ActionForm action={setEntryArchivedAction.bind(null, type, id, true)} submitLabel="Archivieren" submitClassName="btn" resetOnSuccess={false}>
        {null}
      </ActionForm>
    </MoreMenuSection>
  );
}

/**
 * Zugang zu den archivierten Einträgen eines Orts — dezent unter der Liste
 * („Archiv (n)“) bzw. in der Archiv-Ansicht der Weg zurück. Ohne Archiviertes
 * (und nicht in der Archiv-Ansicht) erscheint nichts.
 */
export function ArchiveListLink({ count, showing, hrefArchive, hrefActive }: { count: number; showing: boolean; hrefArchive: string; hrefActive: string }) {
  if (showing) {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="archive-list-head">
        <span className="font-medium">Archiv ({count})</span>
        <span className="text-muted">Archivierte Einträge sind für alle nur lesbar.</span>
        <Link href={hrefActive} className="link inline-flex min-h-11 items-center" data-testid="archive-list-back">
          ← Zurück zur Liste
        </Link>
      </p>
    );
  }
  if (count === 0) return null;
  return (
    <p className="text-sm">
      <Link href={hrefArchive} className="link inline-flex min-h-11 items-center text-muted" data-testid="archive-list-link">
        Archiv ({count})
      </Link>
    </p>
  );
}

/** `?archiv=1` in der Adresse einer Liste. */
export function wantsArchive(v: string | string[] | undefined): boolean {
  return v === "1" || (Array.isArray(v) && v.includes("1"));
}
