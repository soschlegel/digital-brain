/**
 * Inhalt der öffentlichen Seite /s/<token> — getrennt von der Seite, damit
 * tests/db/public-shares.db.test.ts das erzeugte HTML prüfen kann (keine
 * internen Adressen, Orte, E-Mail-Adressen). Bekommt nur, was gezeigt werden
 * darf: Titel, Text, Stand bzw. Titel, Adresse, Beschreibung.
 */
import type { ReactNode } from "react";

import { formatDateTime } from "@/components/labels";
import { Markdown } from "@/components/content/markdown";
import { descriptionRepeatsTitle } from "@/lib/bookmarks/title";
import { bookmarkHost } from "@/lib/bookmarks/url";
import type { PublicBookmark, PublicNote } from "@/lib/shares/public";
import { publicUrlResolver, type PublicFileKind } from "@/lib/shares/render";

import { PublicShareFrame } from "./public-frame";

export function PublicBookmarkView({ bookmark: b }: { bookmark: PublicBookmark }) {
  return (
    <PublicShareFrame>
      <p className="text-xs uppercase tracking-wide text-muted">Geteilter Link</p>
      <h1 className="break-words text-2xl font-semibold" data-testid="public-share-title">
        {b.title}
      </h1>
      <div className="card flex min-w-0 flex-col gap-2">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2">
          <a href={b.url} target="_blank" rel="noopener noreferrer nofollow" className="btn-primary max-w-full" data-testid="public-share-url-open">
            Öffnen ↗
          </a>
          <span className="text-sm text-muted">{bookmarkHost(b.url)}</span>
        </p>
        <p className="break-all font-mono text-xs text-muted" data-testid="public-share-url">
          {b.url}
        </p>
        {b.description && !descriptionRepeatsTitle(b.description, b.title) ? (
          <p className="whitespace-pre-line break-words text-sm" data-testid="public-share-description">
            {b.description}
          </p>
        ) : null}
      </div>
    </PublicShareFrame>
  );
}

export function PublicNoteView({
  token,
  note,
  files,
  origins,
  renderCode,
}: {
  token: string;
  note: Pick<PublicNote, "title" | "content" | "updatedAt">;
  files: ReadonlyMap<string, PublicFileKind>;
  origins: readonly string[];
  renderCode?: (code: string, lang: string | null) => ReactNode;
}) {
  const resolveUrl = publicUrlResolver({ token, files, origins });
  return (
    <PublicShareFrame>
      <div className="flex flex-col gap-1">
        <p className="text-xs uppercase tracking-wide text-muted">Geteilte Notiz</p>
        <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]" data-testid="public-share-title">
          {note.title}
        </h1>
        <p className="text-xs text-muted">Stand: {formatDateTime(note.updatedAt)}</p>
      </div>
      <div className="card" data-testid="public-share-content">
        {note.content.trim() ? (
          <Markdown diagrams headingIds renderCode={renderCode} resolveUrl={resolveUrl}>
            {note.content}
          </Markdown>
        ) : (
          <p className="muted">Leere Notiz.</p>
        )}
      </div>
    </PublicShareFrame>
  );
}
