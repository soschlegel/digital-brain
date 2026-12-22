import Link from "next/link";

import { formatDateTime } from "@/components/labels";
import { ProjectTile } from "@/components/shell/project-color";
import { Row, RowIcon, RowList } from "@/components/ui/rows";
import { relativeTime } from "@/lib/dates/relative";
import type { RecentItem, RecentKind } from "@/lib/overview/service";

export const RECENT_KIND_LABEL: Record<RecentKind, string> = { NOTE: "Notiz", FILE: "Datei", DIAGRAM: "Grafik", REPO: "Repo", BOOKMARK: "Link" };

/** Kurzzeichen der Art in der Symbolkachel (Entwurf: „N“, „PDF“, „G“ …). */
function kindCode(it: RecentItem): string {
  if (it.kind === "FILE") {
    const ext = /\.([a-z0-9]{1,4})$/i.exec(it.title)?.[1];
    return ext ? ext.toUpperCase() : "D";
  }
  return { NOTE: "N", DIAGRAM: "G", REPO: "R", BOOKMARK: "L" }[it.kind];
}

/**
 * Liste „Zuletzt geändert“ im einheitlichen Zeilenmuster: Art als Kachel,
 * Titel, Ort mit Projektfarbe, Aktion und wer — rechts die relative Zeit
 * (genau im Tooltip). Eigene Änderungen ohne Namen. Server-Komponente: Die
 * relative Zeit entsteht einmal auf dem Server (`now`), der Browser
 * übernimmt sie unverändert (keine Hydration-Abweichung).
 */
export function RecentList({ items, now, selfId, empty }: { items: RecentItem[]; now: Date; selfId: string; empty?: React.ReactNode }) {
  if (items.length === 0) {
    return (
      empty ?? (
        <p className="muted" data-testid="recent-empty">
          Noch nichts geändert. Mit der Schnellnotiz hältst du gleich etwas fest, oder du öffnest links ein Projekt.
        </p>
      )
    );
  }
  return (
    <RowList testId="recent-list">
      {items.map((it) => {
        const when = (
          <time dateTime={it.at.toISOString()} title={formatDateTime(it.at)} data-testid="recent-when">
            {relativeTime(it.at, now)}
          </time>
        );
        return (
          <Row
            key={`${it.kind}:${it.id}`}
            testId="recent-item"
            className="sm:pr-28"
            data={{ "data-kind": it.kind }}
            href={it.href}
            icon={
              <span role="img" aria-label={RECENT_KIND_LABEL[it.kind]} title={RECENT_KIND_LABEL[it.kind]} data-testid="recent-kind">
                <RowIcon>{kindCode(it)}</RowIcon>
              </span>
            }
            title={it.title}
            subLinks
            sub={
              <span className="flex flex-wrap items-center gap-x-1.5">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <ProjectTile color={it.projectColor} size="dot" />
                  <Link href={`/projekte/${encodeURIComponent(it.place.projectSlug)}`} className="hover:underline">
                    {it.projectName}
                  </Link>
                  {it.topicName && it.place.topicSlug && (
                    <>
                      <span aria-hidden="true">›</span>
                      <Link href={`/projekte/${encodeURIComponent(it.place.projectSlug)}/topics/${encodeURIComponent(it.place.topicSlug)}`} className="hover:underline">
                        {it.topicName}
                      </Link>
                    </>
                  )}
                </span>
                <span>
                  · {it.action}
                  {it.who && it.whoId !== selfId ? ` von ${it.who}` : ""}{" "}
                </span>
                {/* Schmal in der Unterzeile (wie im Entwurf am Handy), breit rechts in der Zeile. */}
                <span className="whitespace-nowrap max-sm:before:content-['·_'] sm:absolute sm:right-4 sm:top-1/2 sm:-translate-y-1/2">{when}</span>
              </span>
            }
          />
        );
      })}
    </RowList>
  );
}
