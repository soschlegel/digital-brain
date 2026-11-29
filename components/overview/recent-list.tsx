import Link from "next/link";

import { formatDateTime } from "@/components/labels";
import type { RecentItem, RecentKind } from "@/lib/overview/service";

export const RECENT_KIND_LABEL: Record<RecentKind, string> = { NOTE: "Notiz", FILE: "Datei", DIAGRAM: "Grafik", REPO: "Repo", BOOKMARK: "Link" };

/** Liste „Zuletzt geändert“ (Art, Titel, Ort, Zeitpunkt, wer). */
export function RecentList({ items }: { items: RecentItem[] }) {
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
        <li key={`${it.kind}:${it.id}`} className="flex flex-col gap-0.5 px-4 py-2.5" data-testid="recent-item" data-kind={it.kind}>
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-xs text-muted">{RECENT_KIND_LABEL[it.kind]}</span>
            <Link href={it.href} className="link min-w-0 truncate font-medium">
              {it.title}
            </Link>
          </div>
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
            {it.action} {formatDateTime(it.at)}
            {it.who ? ` von ${it.who}` : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}
