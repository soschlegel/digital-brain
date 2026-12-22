/**
 * Stichworte als Etiketten (lib/tags). Jedes führt zur Seite „alles zu
 * diesem Stichwort“. `compact` für Listen: kleiner, höchstens `max` Stück,
 * der Rest als „+n“.
 */
import Link from "next/link";

import { tagHref } from "@/lib/tags/normalize";

export type TagChip = { key: string; name: string };

export const TAG_CHIP_CLASS =
  "inline-flex max-w-full items-center rounded-full bg-accent-50 text-accent-700 ring-1 ring-accent-100 hover:ring-accent-500";

export function TagChips({ tags, compact = false, max = 3, className = "" }: { tags: readonly TagChip[]; compact?: boolean; max?: number; className?: string }) {
  if (tags.length === 0) return null;
  const shown = compact ? tags.slice(0, max) : tags;
  const rest = tags.length - shown.length;
  return (
    <ul className={`flex min-w-0 flex-wrap items-center gap-1 ${className}`} aria-label="Stichworte" data-testid="tag-chips">
      {shown.map((t) => (
        <li key={t.key} className="min-w-0">
          <Link
            href={tagHref(t.key)}
            className={`${TAG_CHIP_CLASS} ${compact ? "px-1.5 text-[0.6875rem]" : "px-2 py-0.5 text-xs"} truncate`}
            data-testid="tag-chip"
          >
            {t.name}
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
