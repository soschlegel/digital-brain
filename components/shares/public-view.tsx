/**
 * Inhalt der öffentlichen Seite /s/<token> — getrennt von der Seite, damit
 * tests/db/public-shares.db.test.ts das erzeugte HTML prüfen kann (keine
 * internen Adressen, Orte, E-Mail-Adressen). Bekommt nur, was gezeigt werden
 * darf: Titel, Text, Stand bzw. Titel, Adresse, Beschreibung. `back` gesetzt =
 * Eintrag eines geteilten Topics.
 */
import type { ReactNode } from "react";

import { PublicExcalidraw } from "@/components/diagrams/public-excalidraw";
import { formatDateTime } from "@/components/labels";
import { Markdown } from "@/components/content/markdown";
import { MermaidBlock } from "@/components/content/mermaid-block";
import { HtmlPreview } from "@/components/content/html-preview";
import { PdfViewer } from "@/components/content/pdf-viewer";
import { CodeView } from "@/components/git/code-view";
import { KindIcon } from "@/components/shell/kind-icon";
import { MediaPlayer } from "@/components/transcription/media-player";
import { Pager } from "@/components/ui/pager";
import { RowList } from "@/components/ui/rows";
import { descriptionRepeatsTitle } from "@/lib/bookmarks/title";
import { bookmarkHost } from "@/lib/bookmarks/url";
import { HTML_PREVIEW_MAX_BYTES, htmlPreviewOffer } from "@/lib/content/html-preview";
import { fileKind, inlineContentType } from "@/lib/content/mime";
import { formatBytes } from "@/lib/format-bytes";
import type { ListPage } from "@/lib/pages";
import type { PublicEntryType } from "@/lib/shares/kinds";
import type { PublicBookmark, PublicDiagram, PublicFile, PublicNote, PublicTopic, PublicTopicContents } from "@/lib/shares/public";
import { publicEntryHref, publicFileHref, publicPreviewHref, publicScene, publicUrlResolver, type PublicFileKind } from "@/lib/shares/render";

import { PublicShareFrame, type PublicBack } from "./public-frame";

export function PublicBookmarkView({ bookmark: b, back }: { bookmark: PublicBookmark; back?: PublicBack }) {
  return (
    <PublicShareFrame back={back}>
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
  entries,
  origins,
  renderCode,
  back,
}: {
  token: string;
  note: Pick<PublicNote, "title" | "content" | "updatedAt">;
  files: ReadonlyMap<string, PublicFileKind>;
  /** Einträge desselben geteilten Topics, auf die verlinkt werden darf. */
  entries?: ReadonlySet<string>;
  origins: readonly string[];
  renderCode?: (code: string, lang: string | null) => ReactNode;
  back?: PublicBack;
}) {
  const resolveUrl = publicUrlResolver({ token, files, entries, origins });
  return (
    <PublicShareFrame back={back}>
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

/**
 * Geteilte Datei: Vorschau nach denselben Regeln wie in der App (Bild, PDF im
 * eigenen Betrachter, Ton/Video, Text), sonst nur „Herunterladen“. HTML und
 * SVG erscheinen als Quelltext; HTML läuft erst nach Klick auf „Vorschau“ und
 * nur abgeschottet. `text`: Inhalt der Textarten, null = keiner (Binärdaten).
 */
export function PublicFileView({
  token,
  file,
  text,
  files,
  entries,
  origins,
  renderCode,
  back,
}: {
  token: string;
  file: Pick<PublicFile, "id" | "name" | "mimeType" | "size" | "updatedAt">;
  text: { text: string; truncated: boolean } | null;
  files: ReadonlyMap<string, PublicFileKind>;
  entries?: ReadonlySet<string>;
  origins: readonly string[];
  renderCode?: (code: string, lang: string | null) => ReactNode;
  back?: PublicBack;
}) {
  const kind = fileKind(file.name, file.mimeType);
  const src = publicFileHref(token, file.id);
  const download = `${src}?download=1`;
  let preview: ReactNode = <p className="muted">Für diesen Dateityp gibt es keine Vorschau.</p>;
  if (kind === "image" && inlineContentType(file.name, file.mimeType)) {
    // eslint-disable-next-line @next/next/no-img-element -- Rasterbild über die geprüfte öffentliche Dateiroute
    preview = <img src={src} alt={file.name} className="h-auto max-w-full self-start rounded border border-line" data-testid="public-share-image" />;
  } else if (kind === "pdf") {
    // Ohne Range-Anfragen: Jedes Stück zählte einzeln in die Abrufgrenze des Besuchers.
    preview = <PdfViewer src={src} fileName={file.name} size={file.size} downloadHref={download} testId="public-share-pdf" />;
  } else if (kind === "audio" || kind === "video") {
    preview = <MediaPlayer id="public-share-media" src={`${src}?abspielen=1`} kind={kind} title={file.name} />;
  } else if (text) {
    preview = (
      <div className="flex flex-col gap-2" data-testid="public-share-text">
        {kind === "markdown" ? (
          <div className="card">
            <Markdown diagrams headingIds renderCode={renderCode} resolveUrl={publicUrlResolver({ token, files, entries, origins })}>
              {text.text}
            </Markdown>
          </div>
        ) : kind === "code" ? (
          <div className="max-h-[80vh] overflow-auto">
            <CodeView text={text.text} fileName={file.name} />
          </div>
        ) : (
          <pre className="max-h-[80vh] overflow-auto rounded-md border border-line bg-bg p-3 text-sm">
            <code>{text.text}</code>
          </pre>
        )}
        {text.truncated && <p className="text-xs text-muted">Vorschau gekürzt. Die ganze Datei bekommst du mit „Herunterladen“.</p>}
      </div>
    );
    const html = htmlPreviewOffer(file);
    if (html !== "none") {
      preview = (
        <HtmlPreview src={html === "ok" ? publicPreviewHref(token, file.id) : null} fileName={file.name} limit={formatBytes(HTML_PREVIEW_MAX_BYTES)}>
          {preview}
        </HtmlPreview>
      );
    }
  }
  return (
    <PublicShareFrame wide={kind === "pdf" || kind === "code" || kind === "video"} back={back}>
      <div className="flex flex-col gap-1">
        <p className="text-xs uppercase tracking-wide text-muted">Geteilte Datei</p>
        <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]" data-testid="public-share-title">
          {file.name}
        </h1>
        <p className="text-xs text-muted">
          {formatBytes(file.size)} · Stand: {formatDateTime(file.updatedAt)}
        </p>
      </div>
      {/* Der PDF-Betrachter hat seinen eigenen Knopf. */}
      {kind !== "pdf" && (
        <p>
          <a href={download} download className="btn-primary" data-testid="public-share-download">
            Herunterladen
          </a>
        </p>
      )}
      {preview}
    </PublicShareFrame>
  );
}

/** Geteilte Grafik — im Browser des Besuchers gezeichnet wie in der App (CSP unverändert). */
export function PublicDiagramView({ diagram: d, back }: { diagram: Pick<PublicDiagram, "title" | "kind" | "content" | "updatedAt">; back?: PublicBack }) {
  return (
    <PublicShareFrame wide back={back}>
      <div className="flex flex-col gap-1">
        <p className="text-xs uppercase tracking-wide text-muted">Geteilte Grafik</p>
        <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]" data-testid="public-share-title">
          {d.title}
        </h1>
        <p className="text-xs text-muted">Stand: {formatDateTime(d.updatedAt)}</p>
      </div>
      <div className="card overflow-x-auto" data-testid="public-share-content">
        {d.kind === "EXCALIDRAW" ? <PublicExcalidraw scene={publicScene(d.content)} title={d.title} /> : d.content.trim() ? <MermaidBlock source={d.content} /> : <p className="muted">Leere Grafik.</p>}
      </div>
    </PublicShareFrame>
  );
}

/** Parameter für die Seite je Liste (`?notizen=2`). */
export const PUBLIC_PAGE_PARAM = { NOTE: "notizen", BOOKMARK: "links", FILE: "dateien", DIAGRAM: "grafiken" } as const satisfies Record<PublicEntryType, string>;

/** Geteiltes Topic: Name, Beschreibung und was gerade darin liegt — ohne Repos, Archiviertes, Personen. */
export function PublicTopicView({ token, topic, contents }: { token: string; topic: PublicTopic; contents: PublicTopicContents }) {
  const pageHref = (type: PublicEntryType) => (page: number) => {
    const q = new URLSearchParams();
    for (const t of Object.keys(PUBLIC_PAGE_PARAM) as PublicEntryType[]) {
      const n = t === type ? page : contents[t].page;
      if (n > 1) q.set(PUBLIC_PAGE_PARAM[t], String(n));
    }
    return `/s/${token}${q.size ? `?${q}` : ""}#${PUBLIC_PAGE_PARAM[type]}`;
  };
  const empty = Object.values(contents).every((c) => c.total === 0);
  return (
    <PublicShareFrame>
      <div className="flex flex-col gap-1">
        <p className="text-xs uppercase tracking-wide text-muted">Geteiltes Topic</p>
        <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]" data-testid="public-share-title">
          {topic.name}
        </h1>
      </div>
      {topic.description && <p className="whitespace-pre-line [overflow-wrap:anywhere]">{topic.description}</p>}
      {empty && <p className="muted">Hier liegt zurzeit nichts.</p>}
      <PublicList type="NOTE" title="Notizen" page={contents.NOTE} pageHref={pageHref("NOTE")}>
        {(n) => <EntryRow key={n.id} type="NOTE" title={n.title} href={publicEntryHref(token, "NOTE", n.id)} sub={`Stand: ${formatDateTime(n.updatedAt)}`} />}
      </PublicList>
      <PublicList type="BOOKMARK" title="Links" page={contents.BOOKMARK} pageHref={pageHref("BOOKMARK")}>
        {(b) => <EntryRow key={b.id} type="BOOKMARK" title={b.title} href={publicEntryHref(token, "BOOKMARK", b.id)} sub={bookmarkHost(b.url)} />}
      </PublicList>
      <PublicList type="FILE" title="Dateien" page={contents.FILE} pageHref={pageHref("FILE")}>
        {(f) => <EntryRow key={f.id} type="FILE" title={f.name} href={publicEntryHref(token, "FILE", f.id)} sub={`${f.folder ? `${f.folder} · ` : ""}${formatBytes(f.size)}`} />}
      </PublicList>
      <PublicList type="DIAGRAM" title="Grafiken" page={contents.DIAGRAM} pageHref={pageHref("DIAGRAM")}>
        {(d) => <EntryRow key={d.id} type="DIAGRAM" title={d.title} href={publicEntryHref(token, "DIAGRAM", d.id)} sub={`Stand: ${formatDateTime(d.updatedAt)}`} />}
      </PublicList>
    </PublicShareFrame>
  );
}

function PublicList<T>({ type, title, page, pageHref, children }: { type: PublicEntryType; title: string; page: ListPage<T>; pageHref: (page: number) => string; children: (item: T) => ReactNode }) {
  if (page.total === 0) return null;
  return (
    <section id={PUBLIC_PAGE_PARAM[type]} className="flex flex-col gap-2" data-testid={`public-topic-${PUBLIC_PAGE_PARAM[type]}`}>
      <h2 className="text-lg font-semibold">
        {title} <span className="text-sm font-normal text-muted">{page.total}</span>
      </h2>
      <RowList>{page.items.map(children)}</RowList>
      <Pager page={page} href={pageHref} plain />
    </section>
  );
}

function EntryRow({ type, title, href, sub }: { type: PublicEntryType; title: string; href: string; sub: string }) {
  return (
    <li className="flex min-w-0 items-start gap-3 px-4 py-3">
      <KindIcon kind={type} name={title} className="mt-0.5 shrink-0 text-muted" />
      <div className="min-w-0 flex-1">
        <a href={href} className="link block font-medium [overflow-wrap:anywhere]">
          {title}
        </a>
        <span className="block text-xs text-muted [overflow-wrap:anywhere]">{sub}</span>
      </div>
    </li>
  );
}
