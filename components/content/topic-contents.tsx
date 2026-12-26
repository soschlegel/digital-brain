import Link from "next/link";

import type { ContentPlace } from "@/lib/content/links";
import type { TopicContentKind, TopicContents } from "@/lib/content/topic-counts";

const WORD: Record<TopicContentKind, [one: string, many: string]> = {
  note: ["Notiz", "Notizen"],
  link: ["Link", "Links"],
  file: ["Datei", "Dateien"],
  diagram: ["Grafik", "Grafiken"],
  repo: ["Repo", "Repos"],
};

/** So viele Topics stehen einzeln da; der Rest führt zur Topic-Liste des Projekts. */
const MAX_TOPICS = 8;

/**
 * Zeile „6 Notizen in Topics: Garten (5) · Keller (1)“ auf den Reitern der
 * Projekt-Ebene — unter der Liste bzw. unter „Noch keine Notizen direkt am
 * Projekt.“, damit ein leerer Reiter nicht so aussieht, als gäbe es nichts.
 * Ohne Inhalte in (lesbaren) Topics erscheint nichts.
 */
export function TopicContentsHint({ contents, kind, projectSlug, href }: { contents: TopicContents | null; kind: TopicContentKind; projectSlug: string; href: (place: ContentPlace) => string }) {
  if (!contents || contents.total === 0) return null;
  const shown = contents.topics.slice(0, MAX_TOPICS);
  const rest = contents.topics.length - shown.length;
  const link = "link inline-flex min-h-11 items-center sm:min-h-0";
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted sm:gap-y-1" data-testid="topic-contents">
      <span>
        {contents.total} {WORD[kind][contents.total === 1 ? 0 : 1]} in Topics:
      </span>
      {shown.map((t) => (
        <Link key={t.slug} href={href({ projectSlug, topicSlug: t.slug })} className={link}>
          {t.name} ({t.count})
        </Link>
      ))}
      {rest > 0 && (
        <Link href={`/projekte/${encodeURIComponent(projectSlug)}#topics`} className={link}>
          {rest === 1 ? "1 weiteres Topic" : `${rest} weitere Topics`}
        </Link>
      )}
    </p>
  );
}
