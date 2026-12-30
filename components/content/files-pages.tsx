/**
 * Seiteninhalte des Bereichs Dateien — gemeinsam für Projekt- und
 * Topic-Ebene (die Routen unter app/ sind nur dünne Hüllen).
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { deleteFileAction, moveFileAction, renameFileAction } from "@/app/(app)/projekte/content-actions";
import { ActionForm } from "@/components/action-form";
import { Pager } from "@/components/ui/pager";
import { DETAIL_TITLE, SECTION_ACTION, SectionHeader } from "@/components/ui/section-header";
import { InboxFilter, InboxMenuSection, InboxNewBadge, wantsInboxNew } from "@/components/inbox/inbox-parts";
import { MenuDetails } from "@/components/menu-details";
import { CodeView } from "@/components/git/code-view";
import { SourceInsightPanel } from "@/components/insights/insight-panel";
import { SourceSummaryPanel } from "@/components/llm/summary-panel";
import { RoleTag } from "@/components/role-tag";
import { formatDateTime } from "@/components/labels";
import { getFile, pageFiles, readFileContent } from "@/lib/content/files";
import { inboxStatesOf, inboxSummaryAt, type InboxStatus } from "@/lib/inbox/service";
import { ResurfaceBadge, ResurfaceListBadge, ResurfaceMenuSection } from "@/components/resurface/resurface-parts";
import { getMyResurface, myResurfaceOfSources } from "@/lib/resurface/service";
import { tagsOfSources } from "@/lib/tags/service";
import { SourceTags } from "@/components/tags/source-tags";
import { TagChips } from "@/components/tags/tag-chips";
import { fileHref, folderHref } from "@/lib/content/links";
import { referenceMarkdown } from "@/lib/content/reference-parse";
import { HTML_PREVIEW_MAX_BYTES, htmlPreviewOffer } from "@/lib/content/html-preview";
import { previewKind } from "@/lib/content/mime";
import { childFolders, NOTE_ATTACHMENT_FOLDER, normalizeFolder } from "@/lib/content/names";
import { formatBytes, maxUploadBytes } from "@/lib/content/storage";
import { countInTopics } from "@/lib/content/topic-counts";
import { ValidationError } from "@/lib/errors";
import { lightboxProps } from "@/lib/lightbox";
import { publicShareHeader, publicTopicOfFile } from "@/lib/shares/service";
import { parsePage, withPage } from "@/lib/pages";
import { decodeText } from "@/lib/rag/extract";
import { getIndexStatuses } from "@/lib/rag/indexing";

import { LiveRefresh } from "@/components/realtime/live-refresh";
import { PublicShareBadge, PublicShareMenuSection, PublicShareOffHint } from "@/components/shares/share-badge";
import { MediaPlayer } from "@/components/transcription/media-player";
import { PublicTopicNotice } from "@/components/shares/public-topic-notice";
import { PublicTopicNoticeAt } from "@/components/shares/public-topic-notice-at";
import { TranscriptPanel } from "@/components/transcription/transcript-panel";
import { FolderIcon } from "@/components/shell/icons";
import { Badge } from "@/components/ui/badge";
import { ROW_SURFACE, RowList } from "@/components/ui/rows";
import { transcribedFileIds } from "@/lib/transcription/service";

import { AutoRefresh } from "./auto-refresh";
import { SelectableItem, SelectHeaderCell, SelectionProvider, SelectModeButton } from "./bulk/selection";
import { serverCodeRenderer } from "./code-block-server";
import { FileDropzone, FilePickButton } from "./file-upload";
import { HtmlPreview } from "./html-preview";
import { IndexBadge } from "./index-status";
import { Markdown } from "./markdown";
import { ContentMoreMenu, IndexHint, MoreMenuSection } from "./more-menu";
import { MoveForm } from "./move-form";
import { orNotFound, placeOf, samePlace } from "./not-found";
import { PdfViewer } from "./pdf-viewer";
import { Similar } from "./similar";
import { TopicContentsHint } from "./topic-contents";
import { UsedIn } from "./used-in";

/** Vorschau liest höchstens so viel Text. */
const PREVIEW_BYTES = 512 * 1024;
/** Player der Detailseite — Zeitmarken des Transkripts springen darin. */
const MEDIA_PLAYER_ID = "datei-player";
/** Dateiauswahl der Ablagefläche — „+ Datei“ im Kopf öffnet sie. */
const UPLOAD_INPUT_ID = "dateien-hochladen";

function Breadcrumbs({ ctx, folder }: { ctx: ContentCtx; folder: string }) {
  const parts = folder ? folder.split("/") : [];
  return (
    <nav aria-label="Ordner" className="flex flex-wrap items-center gap-1 text-sm" data-testid="folder-breadcrumbs">
      <Link href={folderHref(ctx.place, "")} className="link">
        Dateien
      </Link>
      {parts.map((p, i) => (
        <span key={i} className="flex items-center gap-1">
          <span className="text-muted">/</span>
          <Link href={folderHref(ctx.place, parts.slice(0, i + 1).join("/"))} className="link">
            {p}
          </Link>
        </span>
      ))}
    </nav>
  );
}

type FolderParams = { ordner?: string | string[]; basis?: string | string[]; neu?: string | string[]; eingang?: string | string[]; seite?: string | string[] };

function one(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/**
 * Ordner aus der Adresse: ?ordner=a/b bzw. aus dem Formular „Ordner anlegen“
 * (?basis=a&neu=b). Ordner gibt es nur über die Pfade der Dateien: „Anlegen“
 * öffnet den neuen, leeren Ordner; er bleibt, sobald eine Datei darin liegt.
 */
export async function FilesListPage({ ctx, searchParams }: { ctx: ContentCtx; searchParams: FolderParams }) {
  const neu = one(searchParams.neu).trim();
  const rawFolder = neu ? `${one(searchParams.basis)}/${neu}` : one(searchParams.ordner);
  let folder = "";
  try {
    folder = normalizeFolder(rawFolder);
  } catch (err) {
    if (err instanceof ValidationError) notFound();
    throw err;
  }
  // Eingang (lib/inbox): Mit „Neu“ alle neuen Dateien des Orts aus allen Ordnern (flach, Ordner dabei) —
  // durchsehen soll man nicht ordnerweise müssen. Hilfsdateien (Anhänge, Aufnahmen mit Notiz) zählen nie.
  const inbox = await inboxSummaryAt(ctx.actor, placeOf(ctx));
  const showingNew = inbox !== null && wantsInboxNew(searchParams.eingang);
  const listed = await pageFiles(ctx.actor, placeOf(ctx), { page: parsePage(searchParams.seite), ...(showingNew ? { inbox: "new" } : { folder }) });
  const files = listed.items;
  const inboxStates = inbox ? await inboxStatesOf("file", files.map((f) => f.id)) : new Map<string, InboxStatus>();
  // Unterordner stehen vor den Dateien, also nur auf der ersten Seite.
  const subfolders = showingNew || listed.page > 1 ? [] : childFolders(listed.folders, folder);
  const viewHref = showingNew ? `${fileHref(ctx.place)}?eingang=neu` : folderHref(ctx.place, folder);
  const [statuses, tags, resurfaces] = await Promise.all([
    getIndexStatuses(
      "FILE",
      files.map((f) => f.id),
    ),
    tagsOfSources(
      "FILE",
      files.map((f) => f.id),
    ),
    myResurfaceOfSources(
      ctx.actor,
      "FILE",
      files.map((f) => f.id),
    ),
  ]);
  const pending = [...statuses.values()].some((s) => s.state === "PENDING");
  const transcribed = await transcribedFileIds(files);
  const uploadParams = new URLSearchParams({ projectId: ctx.project.id, ...(ctx.topic ? { topicId: ctx.topic.id } : {}), folder });
  const inTopics = ctx.topic || showingNew || folder ? null : await countInTopics(ctx.view, "file");

  return (
    <section className="flex flex-col gap-4">
      <SelectionProvider kind="file" items={files.map((f) => ({ type: "file", id: f.id, title: f.name }))} current={placeOf(ctx)} enabled={ctx.canEdit} inbox={inbox !== null} page={listed.page} pages={listed.pages}>
      <SectionHeader title="Dateien" help="dateien" select={<SelectModeButton />} action={ctx.canEdit && <FilePickButton inputId={UPLOAD_INPUT_ID} label="+ Datei" className={SECTION_ACTION} />}>
        {folder && <Breadcrumbs ctx={ctx} folder={folder} />}
        {/* Im Ordner der Notiz-Anhänge zeigt der Link nur, was eine Notiz einbindet. */}
        {ctx.canEdit && folder !== NOTE_ATTACHMENT_FOLDER && <PublicTopicNoticeAt topicId={placeOf(ctx).topicId} many />}
        {ctx.canEdit && (
          <div className="flex flex-col gap-3 md:flex-row md:items-start">
          <FileDropzone endpoint={`/api/files?${uploadParams.toString()}`} label="Dateien auswählen" maxBytes={maxUploadBytes()} camera slim inputId={UPLOAD_INPUT_ID} />
          <form action={fileHrefBase(ctx)} method="get" className="flex w-full shrink-0 items-center gap-2 md:w-auto md:py-1.5">
            <label htmlFor="new-folder" className="sr-only">
              Name des neuen Ordners
            </label>
            <input type="hidden" name="basis" value={folder} />
            <input id="new-folder" name="neu" className="input min-w-0 flex-1 sm:w-44 sm:flex-none" placeholder="Neuer Ordner" autoCapitalize="none" maxLength={200} />
            <button type="submit" className="btn">
              Ordner anlegen
            </button>
          </form>
          </div>
        )}
      </SectionHeader>

      {inbox && <InboxFilter newCount={inbox.newCounts.file} showingNew={showingNew} hrefNew={`${fileHref(ctx.place)}?eingang=neu`} hrefAll={fileHref(ctx.place)} />}

      {subfolders.length === 0 && files.length === 0 ? (
        <p className="muted" data-testid="files-empty">
          {showingNew
            ? "Nichts Neues im Eingang — alles gesichtet oder einsortiert."
            : folder
            ? "Dieser Ordner ist noch leer. Lade mit „+ Datei“ etwas hoch — erst dann bleibt der Ordner bestehen."
            : `Noch keine Dateien${ctx.topic ? " in diesem Topic" : " direkt am Projekt"}.${ctx.canEdit && !inTopics?.total ? " Lade mit „+ Datei“ die erste hoch." : ""}`}
        </p>
      ) : (
        <div className={`overflow-x-auto ${ROW_SURFACE}`}>
          {/* Schmal: nur die Namensspalte, Größe/Version/Datum/Index als Zeile darunter. Der Suchindex hat
              keine eigene Spalte (meist wäre sie leer): Solange er arbeitet oder scheitert, steht der
              Hinweis unter dem Namen — so springt beim Fertigwerden keine Spalte weg. */}
          <table className="min-w-full text-sm" data-testid="file-list">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b border-line">
                <SelectHeaderCell />
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="hidden px-3 py-2 font-medium sm:table-cell">Größe</th>
                <th className="hidden px-3 py-2 font-medium sm:table-cell">Version</th>
                <th className="hidden px-3 py-2 font-medium sm:table-cell">Geändert</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {subfolders.map((sf) => (
                <tr key={`d-${sf}`}>
                  <td className="px-3 py-2" colSpan={5}>
                    <Link href={folderHref(ctx.place, folder ? `${folder}/${sf}` : sf)} className="link flex min-h-8 items-center">
                      <FolderIcon size={16} className="mr-1.5" />
                      {sf}
                    </Link>
                  </td>
                </tr>
              ))}
              {files.map((f) => (
                <SelectableItem as="tr" key={f.id} item={{ type: "file", id: f.id, title: f.name }} testId={`file-row-${f.name}`}>
                  <td className="max-w-0 px-3 py-2 sm:max-w-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <Link href={fileHref(ctx.place, f.id)} className="link block min-w-0 truncate py-1 sm:py-0">
                        {f.name}
                      </Link>
                      {inboxStates.get(f.id) === "new" && <InboxNewBadge />}
                      <ResurfaceListBadge current={resurfaces.get(f.id)} />
                    </span>
                    {showingNew && f.folder && <span className="block truncate text-xs text-muted" data-testid="file-folder"><FolderIcon size={14} className="mr-1 inline align-[-0.15em]" />{f.folder}</span>}
                    {transcribed.has(f.id) && (
                      <span className="text-xs text-muted" title="Transkript vorhanden" data-testid="file-transcribed">
                        Transkript vorhanden
                      </span>
                    )}
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                      <span className="sm:hidden">
                        {formatBytes(f.size)} · v{f.version} · {formatDateTime(f.updatedAt)}
                      </span>
                      <IndexBadge status={statuses.get(f.id)!} quiet />
                    </span>
                    <TagChips tags={tags.get(f.id) ?? []} compact className="mt-0.5" />
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-2 text-muted sm:table-cell">{formatBytes(f.size)}</td>
                  <td className="hidden px-3 py-2 text-muted sm:table-cell">v{f.version}</td>
                  <td className="hidden whitespace-nowrap px-3 py-2 text-muted sm:table-cell">{formatDateTime(f.updatedAt)}</td>
                </SelectableItem>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={listed} href={(p) => withPage(viewHref, p)} />
      <TopicContentsHint contents={inTopics} kind="file" projectSlug={ctx.project.slug} href={(p) => fileHref(p)} />
      </SelectionProvider>
      <AutoRefresh active={pending} />
      <LiveRefresh types={["file.created", "file.updated", "file.moved", "file.deleted", "transcript.updated"]} projectId={ctx.project.id} topicId={ctx.topic?.id ?? null} />
    </section>
  );
}

function fileHrefBase(ctx: ContentCtx): string {
  return fileHref(ctx.place);
}

/** Gibt es für diesen Typ eine Vorschau (Bild, PDF, Text)? */
function hasPreview(name: string, mimeType: string): boolean {
  const kind = previewKind(name, mimeType);
  return kind !== "other" && kind !== "docx";
}

/** `?version=N` der Detailseite (ältere Fassung ansehen); Ungültiges = aktuelle. */
export function versionParam(v: string | string[] | undefined): number | undefined {
  const n = Number(one(v));
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

async function Preview({ ctx, file }: { ctx: ContentCtx; file: { id: string; name: string; mimeType: string; size: number; version: number } }) {
  const kind = previewKind(file.name, file.mimeType);
  const src = `/api/files/${file.id}/content?version=${file.version}`;
  if (kind === "image") {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={file.name} className="h-auto max-h-[70vh] w-auto max-w-full cursor-zoom-in self-start rounded border border-line object-contain" data-testid="file-preview-image" {...lightboxProps()} />;
  }
  if (kind === "audio" || kind === "video") {
    return <MediaPlayer id={MEDIA_PLAYER_ID} src={src} kind={kind} title={file.name} />;
  }
  if (kind === "pdf") {
    // Eigener Betrachter (pdf.js) statt <iframe>: Android-Chrome zeigt
    // eingebettete PDFs nicht an, sondern lädt sie nur herunter.
    return (
      <PdfViewer
        src={src}
        fileName={file.name}
        size={file.size}
        downloadHref={`${src}&download=1`}
        openHref={src}
        rangeRequests
        testId="file-preview-pdf"
      />
    );
  }
  if (kind === "markdown" || kind === "code" || kind === "text" || (kind === "other" && file.mimeType.startsWith("text/"))) {
    const { content, truncated } = await readFileContent(ctx.actor, file.id, { version: file.version, maxBytes: PREVIEW_BYTES });
    const text = decodeText(content);
    if (text === null) return <p className="muted">Keine Vorschau (Binärdaten).</p>;
    const source = (
      <div className="flex flex-col gap-2" data-testid="file-preview-text">
        {kind === "markdown" ? (
          <div className="card">
            <Markdown underTitle diagrams renderCode={serverCodeRenderer}>{text}</Markdown>
          </div>
        ) : kind === "code" ? (
          // Quelltext wie in der Repo-Ansicht: shiki serverseitig, hell/dunkel,
          // Zeilennummern; große Dateien ohne Hervorhebung (components/git/highlight.ts).
          <div className="max-h-[70vh] overflow-auto">
            <CodeView text={text} fileName={file.name} />
          </div>
        ) : (
          <pre className="max-h-[70vh] overflow-auto rounded-md border border-line bg-bg p-3 text-sm">
            <code>{text}</code>
          </pre>
        )}
        {truncated && <p className="text-xs text-muted">Vorschau gekürzt (erste {formatBytes(PREVIEW_BYTES)}).</p>}
      </div>
    );
    const html = htmlPreviewOffer(file);
    if (html === "none") return source;
    return (
      <HtmlPreview src={html === "ok" ? `/api/files/${file.id}/vorschau?version=${file.version}` : null} fileName={file.name} limit={formatBytes(HTML_PREVIEW_MAX_BYTES)}>
        {source}
      </HtmlPreview>
    );
  }
  return <p className="muted">Für diesen Dateityp gibt es keine Vorschau.</p>;
}

export async function FilePage({ ctx, fileId, version }: { ctx: ContentCtx; fileId: string; version?: number }) {
  const file = await orNotFound(getFile(ctx.actor, fileId, { version }));
  if (!samePlace(file, placeOf(ctx))) notFound();
  const [statuses, moveChoices, share, resurface, inboxState] = await Promise.all([
    getIndexStatuses("FILE", [file.id]),
    file.canEdit ? ctx.moveChoices() : [],
    publicShareHeader(ctx.actor, "FILE", file.id, file.canEdit),
    getMyResurface(ctx.actor, "FILE", file.id),
    inboxStatesOf("file", [file.id]).then((m) => m.get(file.id)),
  ]);
  const status = statuses.get(file.id)!;
  // Hinweis an „Neue Version“ und „Umbenennen“; lose Notiz-Anhänge zeigt der Link des Topics nicht.
  const publicEdit = file.canEdit && Boolean(share.badge?.viaTopic) && (await publicTopicOfFile(file)) !== null;
  const contentUrl = `/api/files/${file.id}/content`;
  const listPath = folderHref(ctx.place, file.folder);
  const fileUrl = fileHref(ctx.place, file.id);
  // Ältere Fassung in der Vorschau (?version=N); unbekannte Nummer → aktuelle.
  // Auch eine Fassung, die in der gekürzten Liste fehlt (getFile lädt sie dann einzeln).
  const shown = (version !== undefined && version !== file.version && file.requestedVersion) || null;
  const previewFile = shown
    ? { id: file.id, name: shown.name, mimeType: shown.mimeType, size: shown.size, version: shown.version }
    : { id: file.id, name: file.name, mimeType: file.mimeType, size: file.size, version: file.version };

  return (
    // data-compact-head: am Handy ohne Rollen-Etikett im Orts-Kopf (steht unter „Mehr“).
    <article className="flex flex-col gap-4" data-compact-head>
      {/* Wie Notiz und Link: Knöpfe oben, darunter Titel und Stand, dann gleich
          die Vorschau. Umbenennen, Verschieben, Löschen und der Suchindex
          liegen im Menü „Mehr“, „Neue Version“ klappt das Hochladen auf. */}
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <Breadcrumbs ctx={ctx} folder={file.folder} />
          {/* relative: am Handy richtet sich das Feld „Neue Version“ an der
              ganzen Knopfzeile aus, sonst ragte es links aus dem Bild. */}
          <div className="relative ml-auto flex flex-wrap items-center justify-end gap-2">
            <IndexHint status={status} />
            {/* Am Handy nur das Symbol (Name bleibt für Screenreader), sonst
                bräche „Mehr“ bei 360 px in eine eigene Zeile um. */}
            <a href={`${contentUrl}?download=1`} className="btn-primary gap-1.5" download title="Herunterladen">
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 3v10m-4-4 4 4 4-4M4 16h12" />
              </svg>
              <span className="max-sm:sr-only">Herunterladen</span>
            </a>
            {file.canEdit && (
              <MenuDetails
                testId="file-replace-menu"
                fitWindow
                className="sm:relative"
                summaryClassName="btn inline-flex items-center gap-1"
                summary={
                  <>
                    Neue Version
                    <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
                      <path d="m5 8 5 5 5-5" />
                    </svg>
                  </>
                }
                panelClassName="menu-panel-clear-nav absolute right-0 top-full z-30 mt-2 w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-3 shadow-lg"
              >
                <section aria-label="Ersetzen (neue Version)" className="flex flex-col gap-2">
                  <p className="text-xs text-muted">Die neue Fassung ersetzt die aktuelle; ältere Versionen bleiben abrufbar.</p>
                  {publicEdit && <PublicTopicNotice edit />}
                  <FileDropzone endpoint={`/api/files/${file.id}`} multiple={false} label="Neue Fassung wählen" maxBytes={maxUploadBytes()} testId="file-replace" />
                </section>
              </MenuDetails>
            )}
            <ContentMoreMenu
              status={status}
              sourceType="FILE"
              sourceId={file.id}
              canEdit={file.canEdit}
              details={<RoleTag role={ctx.role} archivedManager={ctx.archivedManager} />}
            >
              <PublicShareMenuSection badge={share.badge} kind="FILE" id={file.id} />
              <PublicShareOffHint show={share.offHint} />
              {/* Persönlich, Leserecht genügt — auch im Archiv. */}
              <ResurfaceMenuSection type="FILE" id={file.id} current={resurface} />
              {file.canEdit && (
                <MoreMenuSection title="Umbenennen">
                  {publicEdit && <PublicTopicNotice edit />}
                  <ActionForm action={renameFileAction.bind(null, file.id)} submitLabel="Umbenennen" submitClassName="btn" resetOnSuccess={false} className="flex flex-col gap-2">
                    <label htmlFor="rename-file" className="sr-only">
                      Name
                    </label>
                    <input id="rename-file" name="name" className="input" defaultValue={file.name} required maxLength={200} />
                  </ActionForm>
                </MoreMenuSection>
              )}
              {file.canEdit && (
                <MoreMenuSection title="Verschieben">
                  <MoveForm
                    action={moveFileAction.bind(null, file.id)}
                    kind="file"
                    title={file.name}
                    current={{ projectId: file.projectId, projectName: ctx.project.name, topicId: file.topicId }}
                    projects={moveChoices}
                    selectId="move-file-topic"
                    label="Ort"
                    includeCurrent
                    publicShares={share.openShares}
                  >
                    <label htmlFor="move-file-folder" className="label">
                      Ordner
                    </label>
                    <input id="move-file-folder" name="folder" className="input" defaultValue={file.folder} placeholder="(Wurzel)" maxLength={500} />
                  </MoveForm>
                </MoreMenuSection>
              )}
              <InboxMenuSection type="file" id={file.id} state={inboxState} canEdit={file.canEdit} />
              {file.canEdit && (
                <MoreMenuSection title="Löschen">
                  <p className="text-xs text-muted">Löscht die Datei mit allen Versionen.</p>
                  <ActionForm
                    action={deleteFileAction.bind(null, file.id, listPath)}
                    submitLabel="Datei löschen"
                    submitClassName="btn-danger"
                    confirm={`Datei „${file.name}“ wirklich löschen?`}
                  >
                    {null}
                  </ActionForm>
                </MoreMenuSection>
              )}
            </ContentMoreMenu>
          </div>
        </div>
        <h2 className={`${DETAIL_TITLE} break-all`} data-testid="file-title">
          {file.name}
        </h2>
        <p className="text-xs text-muted" data-testid="file-meta">
          {formatBytes(file.size)} · Version {file.version} · {file.mimeType} · geändert {formatDateTime(file.updatedAt)}
        </p>
        <div className="empty:hidden">
          <PublicShareBadge badge={share.badge} kind="FILE" id={file.id} />
        </div>
      </div>
      <div className="empty:hidden" data-testid="file-tags">
        <SourceTags type="FILE" id={file.id} canEdit={file.canEdit} />
      </div>
      <div className="-mt-2 empty:hidden">
        <ResurfaceBadge type="FILE" id={file.id} current={resurface} />
      </div>
      <SourceSummaryPanel actor={ctx.actor} sourceType="FILE" sourceId={file.id} />
      <SourceInsightPanel actor={ctx.actor} sourceType="FILE" sourceId={file.id} />

      {shown && (
        <p className="rounded-md border border-accent-500 bg-accent-50 px-3 py-2 text-sm" role="status" data-testid="file-old-version">
          Du siehst Version {shown.version} ({shown.name}).{" "}
          <Link href={fileUrl} className="link">
            Zur aktuellen Version
          </Link>
        </p>
      )}

      <Preview key={previewFile.version} ctx={ctx} file={previewFile} />

      <TranscriptPanel actor={ctx.actor} fileId={file.id} topicId={file.topicId} version={shown ? shown.version : undefined} playerId={MEDIA_PLAYER_ID} />

      <section className="flex flex-col gap-2">
        <h3 className="font-semibold">Versionen</h3>
        {/* Liste statt Tabelle: schmal brechen die Angaben um, der Download bleibt erreichbar. */}
        <RowList className="text-sm" testId="file-versions">
          {file.versions.map((v) => (
            <li key={v.version} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5" data-testid={`file-version-${v.version}`}>
              <span className="font-medium">
                Version {v.version}
                {v.version === file.version && <Badge tone="accent" size="sm" className="ml-1.5">aktuell</Badge>}
              </span>
              <span className="min-w-0 max-w-full truncate sm:max-w-xs">{v.name}</span>
              <span className="whitespace-nowrap text-muted">{formatBytes(v.size)}</span>
              <span className="text-muted">
                {formatDateTime(v.createdAt)} · {v.author ? (v.author.name ?? v.author.email) : "—"}
              </span>
              <span className="ml-auto flex items-center gap-3">
                {v.version !== previewFile.version && hasPreview(v.name, v.mimeType) && (
                  <Link href={v.version === file.version ? fileUrl : `${fileUrl}?version=${v.version}`} className="link inline-flex min-h-11 items-center sm:min-h-0">
                    Ansehen
                  </Link>
                )}
                <a href={`${contentUrl}?version=${v.version}&download=1`} className="link inline-flex min-h-11 items-center sm:min-h-0" download>
                  Herunterladen
                </a>
              </span>
            </li>
          ))}
        </RowList>
        {file.versionsTotal > file.versions.length && (
          <p className="text-sm text-muted" data-testid="file-versions-truncated">
            Angezeigt werden die neuesten {file.versions.length} von {file.versionsTotal} Versionen; ältere Versionen sind nicht aufgeführt.
          </p>
        )}
      </section>

      <UsedIn actor={ctx.actor} target={{ type: "FILE", id: file.id }} copy={{ markdown: referenceMarkdown({ type: "FILE", id: file.id, title: file.name, fileKind: previewKind(file.name, file.mimeType) }) }} />
      {/* Nachgeladen: hält die Seite nicht auf (eigener Bereich innerhalb der Seite, notFound() bleibt 404). */}
      <Suspense fallback={null}>
        <Similar actor={ctx.actor} type="FILE" id={file.id} />
      </Suspense>

      <LiveRefresh types={["file.created", "file.updated", "file.moved", "file.deleted", "transcript.updated"]} ids={[file.id]} />
    </article>
  );
}
