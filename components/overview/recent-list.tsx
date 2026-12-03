import Link from "next/link";

import { formatDateTime } from "@/components/labels";
import { REFERENCE_ICON } from "@/lib/content/reference-parse";
import { relativeTime } from "@/lib/dates/relative";
import type { RecentItem, RecentKind } from "@/lib/overview/service";

export const RECENT_KIND_LABEL: Record<RecentKind, string> = { NOTE: "Notiz", FILE: "Datei", DIAGRAM: "Grafik", REPO: "Repo", BOOKMARK: "Link" };

/** Dieselben Art-Symbole wie bei Verweisen in Notizen; Repos haben dort keins. */
const RECENT_KIND_ICON: Record<RecentKind, string> = { ...REFERENCE_ICON, REPO: "🗃️" };

/**
 * Liste „Zuletzt geändert“: Art als Symbol, Titel, Ort, wann (relativ, die
 * genaue Zeit im Tooltip) und wer — eigene Änderungen ohne Namen. Server-
 * Komponente: Die relative Zeit entsteht einmal auf dem Server (`now`),
 * der Browser übernimmt sie unverändert (keine Hydration-Abweichung).
 */
export function RecentList({ items, now, selfId }: { items: RecentItem[]; now: Date; selfId: string }) {
  if (items.length === 0) {
    return (
      <p className="muted" data-testid="recent-empty">
        Noch nichts geändert — leg in einem Projekt eine Notiz an oder lade eine Datei hoch.
      </p>
    );
  }
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-surface" data-testid="recent-list">
      {items.map((it) => (
        <li key={`${it.kind}:${it.id}`} className="flex gap-3 px-4 py-2.5" data-testid="recent-item" data-kind={it.kind}>
          <span role="img" aria-label={RECENT_KIND_LABEL[it.kind]} title={RECENT_KIND_LABEL[it.kind]} className="shrink-0 leading-6" data-testid="recent-kind">
            {RECENT_KIND_ICON[it.kind]}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <Link href={it.href} className="link min-w-0 truncate font-medium">
              {it.title}
            </Link>
            <p className="text-xs text-muted">
              <Link href={`/projekte/${encodeURIComponent(it.place.projectSlug)}`} className="hover:underline">
                {it.projectName}
              </Link>
              {it.topicName && it.place.topicSlug && (
                <>
                  {" › "}
                  <Link href={`/projekte/${encodeURIComponent(it.place.projectSlug)}/topics/${encodeURIComponent(it.place.topicSlug)}`} className="hover:underline">
                    {it.topicName}
                  </Link>
                </>
              )}
              {" · "}
              {it.action}{" "}
              <time dateTime={it.at.toISOString()} title={formatDateTime(it.at)} data-testid="recent-when">
                {relativeTime(it.at, now)}
              </time>
              {it.who && it.whoId !== selfId ? ` von ${it.who}` : ""}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
