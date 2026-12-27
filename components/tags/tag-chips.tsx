/**
 * Stichworte als Etiketten (lib/tags). Jedes führt zur Seite „alles zu
 * diesem Stichwort“. `compact` für Listen: kleiner, höchstens `max` Stück,
 * der Rest als „+n“.
 */
import Link from "next/link";

import { badgeClass } from "@/components/ui/badge";
import { tagHref } from "@/lib/tags/normalize";

export type TagChip = { key: string; name: string };

/** Stichwort ohne eigene Größe — die gibt die Stelle vor (Liste, Editor, Stichwort-Seite). */
export const TAG_CHIP_CLASS = badgeClass({ tone: "accent", size: null, link: true });

export function TagChips({ tags, compact = false, max = 3, className = "" }: { tags: readonly TagChip[]; compact?: boolean; max?: number; className?: string }) {
  if (tags.length === 0) return null;
  const shown = compact ? tags.slice(0, max) : tags;
  const rest = tags.length - shown.length;
  return (
    <ul className={`flex min-w-0 flex-wrap items-center gap-1 ${className}`} aria-label="Stichworte" data-testid="tag-chips">
      {shown.map((t) => (
        <li key={t.key} className="flex min-w-0">
          <Link
            href={tagHref(t.key)}
            className={badgeClass({ tone: "accent", size: compact ? "sm" : "md", link: true })}
            data-testid="tag-chip"
          >
            <span className="truncate">{t.name}</span>
          </Link>
        </li>
      ))}
      {rest > 0 && (
        <li className="text-[0.6875rem] text-muted" title={tags.slice(max).map((t) => t.name).join(", ")}>
          +{rest}
        </li>
      )}
    </ul>
  );
}
