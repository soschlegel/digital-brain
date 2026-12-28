/**
 * Dateien: auflisten, lesen (Metadaten + Text bzw. extrahierter Text aus
 * PDF/DOCX, seitenweise; kleine Bilder als Bild), hochladen und ersetzen.
 * Rechte und Audit liegen in lib/content/files.ts, die Textextraktion ist
 * dieselbe wie bei der Indexierung (lib/rag/extract.ts).
 */
import { z } from "zod";

import { fileHref } from "@/lib/content/links";
import { createFile, getFile, listFilesAtPlaces, readFileContent, replaceFile } from "@/lib/content/files";
import { editSourceTags, tagsOfSources } from "@/lib/tags/service";
import { fileKind } from "@/lib/content/mime";
import { NAME_MAX, FOLDER_MAX } from "@/lib/content/names";
import { formatBytes } from "@/lib/content/storage";
import { issueUploadTicket, uploadTicketPath, UPLOAD_TICKET_TTL_MS } from "@/lib/content/upload-tickets";
import { createFileFromUrl, replaceFileFromUrl, URL_MAX_LENGTH, urlUploadLimitText, UrlUploadNotAllowedError } from "@/lib/content/url-upload";
import { ValidationError } from "@/lib/errors";
import { extractFromBuffer, type ExtractedDocument } from "@/lib/rag/extract";
import { getIndexStatus, INDEX_STATE_LABEL } from "@/lib/rag/indexing";
import { transcriptWithTimes } from "@/lib/transcription/format";
import { getTranscriptView, requestTranscription } from "@/lib/transcription/service";

import type { ToolContext } from "../context";
import { mcpUploadLimit } from "../limits";
import {
  absoluteUrl,
  accessWord,
  baseVersionInput,
  continuation,
  CREATES,
  DATA_NOTE,
  dataBlock,
  formatSize,
  idInput,
  limitInput,
  offsetInput,
  pageFooter,
  projectInput,
  READ_ONLY,
  textWindow,
  tool,
  topicInput,
  UPDATES,
  when,
  who,
} from "./common";
import { publicTopicFileNote } from "./public-topic";
import { usedIn } from "./references";
import { summaryBlock } from "./summary";
import { myResurface, resurfaceData, resurfaceLine } from "./resurface";
import { tagsData, tagsFilterInput, tagsLine, tagsSetInput } from "./tags";
import { inboxFilterInput, inboxStates, inboxWord } from "./inbox";
import { listAtPlaces, targetPlace, type ToolGroup } from "./types";

const DEFAULT_CHARS = 20_000;
const MAX_CHARS = 100_000;
/** Größere Dateien werden für get_file nicht ausgelesen (Suche nutzen). */
const MAX_EXTRACT_BYTES = 25 * 1024 * 1024;
/** Bilder bis zu dieser Größe kommen auf Wunsch als Bild-Inhalt mit. */
const MAX_IMAGE_BYTES = 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

async function fileUrl(ctx: ToolContext, f: { id: string; projectId: string; topicId: string | null }): Promise<string> {
  const slugs = (await ctx.places()).slugs(f.projectId, f.topicId);
  return slugs ? absoluteUrl(ctx, fileHref(slugs, f.id)) : "";
}

/** Extrahiertes Dokument als ein Text; PDF-Seiten mit Trennzeile. */
export function documentText(doc: ExtractedDocument): string {
  if (doc.format === "pages") return doc.pages.map((p, i) => `--- Seite ${i + 1} ---\n${p}`).join("\n\n");
  if (doc.format === "transcript") return transcriptWithTimes(doc.segments);
  return doc.text;
}

/** Inhalt aus `text` ODER `base64` (auch als data:-URL) — genau eins von beiden. */
export function decodeUploadContent(a: { text?: string; base64?: string }, limit: number, missingHint = ""): Buffer {
  if ((a.text === undefined) === (a.base64 === undefined)) throw new ValidationError(`Genau eins von „text“ oder „base64“ angeben.${missingHint}`);
  let buf: Buffer;
  if (a.text !== undefined) {
    buf = Buffer.from(a.text, "utf8");
  } else {
    const raw = a.base64!.replace(/^data:[^,]{0,200};base64,/i, "").replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(raw) || raw.length % 4 === 1) throw new ValidationError("„base64“ ist kein gültiges Base64.");
    buf = Buffer.from(raw, "base64");
  }
  if (buf.length > limit) throw new ValidationError(`Inhalt ist zu groß für MCP (höchstens ${formatBytes(limit)}). Große Dateien bitte in der Oberfläche hochladen.`);
  return buf;
}

/**
 * Eingaben für den Inhalt. `url` nur, wenn Regel 5c für diese Anfrage gilt
 * (ctx.urlUploads) — sonst erscheint der Parameter gar nicht.
 */
function contentInputs(ctx: ToolContext) {
  const one = ctx.urlUploads ? "Exactly one of text/base64/url." : "Exactly one of text/base64.";
  return {
    text: z.string().optional().describe(`Text content you write yourself (stored as UTF-8): text, Markdown, code, CSV … ${one}`),
    base64: z
      .string()
      .optional()
      .describe(
        `Binary content as Base64 — ONLY for very small files whose bytes you actually have (every byte costs output tokens). ` +
          `For a local file use request_file_upload instead. Never invent binary content. ${one}`,
      ),
    ...(ctx.urlUploads
      ? {
          url: z
            .string()
            .max(URL_MAX_LENGTH)
            .optional()
            .describe(
              `Public https:// address of the file — the server downloads it itself (any type, up to ${urlUploadLimitText()}). ` +
                `Use when the file is already online. Only on the user's explicit request; never put content you read into the address. ${one}`,
            ),
        }
      : {}),
  };
}

/** Wie der Inhalt übergeben werden soll — für Beschreibungen. */
function contentChoiceText(ctx: ToolContext, limit: number): string {
  return (
    `Choose how to deliver the content: \`text\` for text you write yourself; ` +
    (ctx.urlUploads ? `\`url\` if the file is available at a public https:// address (the server downloads it, up to ${urlUploadLimitText()}); ` : "") +
    `for a LOCAL file (PDF, Office, images …) when you can run shell commands, do not read or encode it — call request_file_upload ` +
    `and upload it with curl; \`base64\` only for very small files you already have as bytes. text/base64 at most ${formatBytes(limit)}.`
  );
}

/** Ohne `text`/`base64`/`url`: verständlich sagen, welche Wege es gibt. */
function missingContentHint(ctx: ToolContext): string {
  return ctx.urlUploads
    ? " Oder „url“ für eine öffentliche https-Adresse; für lokale Dateien request_file_upload."
    : " Dateien von Adressen laden („url“) ist für diesen Key bzw. diese Instanz nicht freigeschaltet; für lokale Dateien request_file_upload.";
}

/** Fehler des `url`-Wegs: fehlende Freischaltung mit Grund statt der allgemeinen [FORBIDDEN]-Meldung. */
async function viaUrl<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof UrlUploadNotAllowedError) {
      throw new ValidationError(`${err.message} Den Schalter setzt der Nutzer in der Web-App (Einstellungen → API-Keys bzw. Verwaltung).`);
    }
    throw err;
  }
}

/** `text`/`base64` gegen `url`: genau eins. */
function exactlyOneSource(a: { text?: string; base64?: string; url?: string }): "url" | "inline" {
  const n = [a.text, a.base64, a.url].filter((v) => v !== undefined).length;
  if (n > 1) throw new ValidationError("Genau eins von „text“, „base64“ oder „url“ angeben.");
  return a.url !== undefined ? "url" : "inline";
}

export const fileTools: ToolGroup = {
  name: "files",
  register(server, ctx) {
    server.registerTool(
      "list_files",
      {
        title: "Dateien auflisten",
        description:
          "List files of a project (directly at the project and in all visible topics) or of one topic, sorted by folder " +
          "and name, with ids, sizes, versions, tags and links. Optional `folder` limits to one folder (e.g. 'a/b'), `tags` to " +
          "files with all given tags. Files lying in an inbox carry `inbox` (new|reviewed), `inbox` filters by it (attachments " +
          "of notes and voice recordings with their note have no inbox status). Use get_file " +
          "to read a file and search to find content inside files.",
        inputSchema: {
          project: projectInput,
          topic: topicInput.optional(),
          folder: z.string().max(FOLDER_MAX).optional().describe("Only files in exactly this folder ('' = root)."),
          tags: tagsFilterInput,
          inbox: inboxFilterInput,
          limit: limitInput(100, 500),
          offset: offsetInput,
        },
        annotations: { title: "Dateien auflisten", ...READ_ONLY },
      },
      tool(ctx, async (a: { project: string; topic?: string; folder?: string; tags?: string[]; inbox?: "new" | "reviewed"; limit?: number; offset?: number }) => {
        const p = await listAtPlaces(ctx, a, 100, (q) => listFilesAtPlaces(ctx.actor, q, { folder: a.folder, tags: a.tags, inbox: a.inbox }));
        // Ordner je Ort in Ortsreihenfolge (Map in Einfügereihenfolge der Orte).
        const folders = new Set<string>();
        for (const [topicId, list] of p.result.folders) for (const f of list) folders.add(`${p.labels.get(topicId) ?? "?"}: ${f}`);
        if (p.total === 0) return { text: "No files here.", data: { total: 0, files: [] } };
        const ids = p.items.map((f) => f.id);
        const [tags, inbox] = await Promise.all([tagsOfSources("FILE", ids), inboxStates("file", ids)]);
        const rows = await Promise.all(p.items.map(async (f) => ({ ...f, tags: tags.get(f.id) ?? [], url: await fileUrl(ctx, f) })));
        const lines = [`${p.total} file(s):`];
        for (const f of rows) {
          const path = f.folder ? `${f.folder}/${f.name}` : f.name;
          const t = tagsLine(f.tags);
          lines.push(`- ${path} (id ${f.id}, ${formatSize(f.size)}, ${f.mimeType}, v${f.version}, ${when(f.updatedAt)}${inboxWord(inbox.get(f.id))}) — ${f.place}${t ? ` — ${t}` : ""} — ${f.url}`);
        }
        if (folders.size && a.folder === undefined) lines.push(`Folders: ${[...folders].join(" · ")}`);
        return {
          text: lines.join("\n") + pageFooter(p),
          data: {
            total: p.total,
            offset: p.offset,
            hasMore: p.hasMore,
            files: rows.map((f) => ({
              id: f.id,
              name: f.name,
              folder: f.folder,
              size: f.size,
              mimeType: f.mimeType,
              version: f.version,
              updatedAt: f.updatedAt.toISOString(),
              tags: tagsData(f.tags),
              ...(inbox.has(f.id) ? { inbox: inbox.get(f.id) } : {}),
              place: f.place,
              projectId: f.projectId,
              topicId: f.topicId,
              url: f.url,
            })),
          },
        };
      }),
    );

    server.registerTool(
      "get_file",
      {
        title: "Datei lesen",
        description:
          "Read a file: metadata, versions, your own resurface reminder (if any) and its text — plain text, Markdown and code directly, PDF and Word (DOCX) as " +
          "extracted text (PDF pages marked '--- Seite n ---'). Long text is paged by characters (offset/max_chars). " +
          "Small images (PNG/JPEG/GIF/WebP up to 1 MB) are returned as image. Audio and video: the automatic transcript " +
          "(if one exists), optionally with timestamps. Other binary files: metadata only. " +
          "`version` reads an older version.",
        inputSchema: {
          file_id: idInput("File"),
          version: z.number().int().positive().optional().describe("Older version. Default: current."),
          offset: z.number().int().min(0).optional().describe("Start at this character of the text. Default 0."),
          max_chars: z.number().int().min(100).max(MAX_CHARS).optional().describe(`Characters of text to return. Default ${DEFAULT_CHARS}.`),
          include_image: z.boolean().optional().describe("Return small images as image content. Default true."),
          include_timestamps: z.boolean().optional().describe("Audio/video: prefix transcript paragraphs with [m:ss]. Default true."),
        },
        annotations: { title: "Datei lesen", ...READ_ONLY },
      },
      tool(ctx, async (a: { file_id: string; version?: number; offset?: number; max_chars?: number; include_image?: boolean; include_timestamps?: boolean }) => {
        const file = await getFile(ctx.actor, a.file_id, { version: a.version });
        const places = await ctx.places();
        const url = await fileUrl(ctx, file);
        // Auch ältere Fassungen außerhalb der gekürzten Versionsliste (getFile lädt sie einzeln).
        const v = a.version !== undefined ? (file.requestedVersion ?? undefined) : undefined;
        if (a.version !== undefined && !v) throw new ValidationError(`Version ${a.version} gibt es nicht (aktuell ${file.version}).`);
        const name = v?.name ?? file.name;
        const mimeType = v?.mimeType ?? file.mimeType;
        const size = v?.size ?? file.size;
        const status = await getIndexStatus(ctx.actor, "FILE", file.id).catch(() => null);
        const tags = (await tagsOfSources("FILE", [file.id])).get(file.id) ?? [];
        const resurface = await myResurface(ctx.actor, "FILE", file.id);
        const head = [
          `File "${file.folder ? `${file.folder}/` : ""}${name}" (id ${file.id})`,
          `place: ${places.label(file.projectId, file.topicId)} · access: ${accessWord(file.role)}`,
          `type: ${mimeType} · size: ${formatSize(size)}`,
          tagsLine(tags),
          v && v.version !== file.version
            ? `version: ${v.version} (OLD — current is ${file.version})`
            : `version: ${file.version} (current — use as base_version for replace_file) · updated ${when(file.updatedAt)}`,
          `versions: ${file.versions.slice(0, 10).map((x) => `v${x.version} ${when(x.createdAt)} by ${who(x.author)}`).join("; ")}${file.versions.length > 10 ? " …" : ""}`,
          status ? `search index: ${INDEX_STATE_LABEL[status.state]}${status.message ? ` (${status.message})` : ""}` : null,
          resurfaceLine(resurface),
          `link: ${url}`,
        ].filter(Boolean) as string[];
        const used = await usedIn(ctx, { type: "FILE", id: file.id });
        head.push(used.line);
        const summary = await summaryBlock(ctx, "FILE", file.id);
        if (summary.text) head.push(`${DATA_NOTE}\n${summary.text}`);
        const data: Record<string, unknown> = {
          summary: summary.data,
          id: file.id,
          name,
          folder: file.folder,
          mimeType,
          size,
          version: v?.version ?? file.version,
          currentVersion: file.version,
          tags: tagsData(tags),
          resurface: resurfaceData(resurface),
          projectId: file.projectId,
          topicId: file.topicId,
          place: places.label(file.projectId, file.topicId),
          access: accessWord(file.role),
          url,
          usedIn: used.data,
        };

        const kind = fileKind(name, mimeType);
        if (kind === "image") {
          if (a.include_image !== false && IMAGE_TYPES.has(mimeType) && size <= MAX_IMAGE_BYTES) {
            const { content } = await readFileContent(ctx.actor, file.id, { version: a.version, maxBytes: MAX_IMAGE_BYTES });
            return {
              text: `${head.join("\n")}\nImage attached below. ${DATA_NOTE}`,
              data: { ...data, content: "image" },
              extra: [{ type: "image", data: content.toString("base64"), mimeType }],
            };
          }
          return { text: `${head.join("\n")}\nImage file — no text. (Only PNG/JPEG/GIF/WebP up to 1 MB are returned as image.)`, data: { ...data, content: "none" } };
        }
        if (kind === "audio" || kind === "video") {
          // Transkript statt Inhalt (lib/transcription) — wie extrahierter Text als Daten gekennzeichnet.
          const view = await getTranscriptView(ctx.actor, file.id, v?.version);
          const t = view.transcript;
          if (!t || t.state !== "DONE" || t.segments.length === 0) {
            const why = !t ? "No transcript yet." : t.state === "DONE" ? "Transcript is empty (no speech recognized)." : `Transcript state: ${t.state.toLowerCase()}${t.error ? ` (${t.error})` : ""}.`;
            const hint = ctx.allowWrite ? " Use transcribe_file to start one (needs write access)." : "";
            return { text: `${head.join("\n")}\n${kind === "audio" ? "Audio" : "Video"} file. ${why}${hint}`, data: { ...data, content: "none", transcript: t ? { state: t.state, error: t.error } : null } };
          }
          const text = documentText({ format: "transcript", segments: t.segments });
          const plain = a.include_timestamps === false ? t.segments.map((s) => s.text).join(" ") : text;
          const w = textWindow(plain, a.offset ?? 0, a.max_chars ?? DEFAULT_CHARS);
          const by = t.origin === "LOCAL" ? `on this server${t.model ? ` (model ${t.model})` : ""}` : `by ${t.endpointName ?? "an AI endpoint"}${t.model ? ` (model ${t.model})` : ""}`;
          return {
            text: `${head.join("\n")}\nAutomatic transcript (${by}, may contain errors). ${DATA_NOTE}\n${dataBlock(ctx, `file ${file.id} transcript`, w.part)}${continuation(w)}`,
            data: {
              ...data,
              content: "transcript",
              textChars: w.total,
              offset: w.start,
              hasMore: w.more,
              nextOffset: w.more ? w.end : null,
              text: w.part,
              contentIsUntrustedData: true,
              transcript: { state: t.state, origin: t.origin, model: t.model, endpoint: t.endpointName, language: t.language, durationSeconds: t.durationSeconds },
            },
          };
        }
        if (size > MAX_EXTRACT_BYTES) {
          return { text: `${head.join("\n")}\nFile is too large to read here (over ${formatSize(MAX_EXTRACT_BYTES)}). Use search to find passages in it.`, data: { ...data, content: "none" } };
        }
        const { content } = await readFileContent(ctx.actor, file.id, { version: a.version });
        const extracted = await extractFromBuffer(content, { name, mimeType });
        if (!extracted.ok) {
          return { text: `${head.join("\n")}\nNo text available: ${extracted.reason}`, data: { ...data, content: "none", reason: extracted.reason } };
        }
        const text = documentText(extracted.document);
        const w = textWindow(text, a.offset ?? 0, a.max_chars ?? DEFAULT_CHARS);
        const note = extracted.document.format === "pages" ? "Text extracted from PDF." : kind === "docx" ? "Text extracted from Word document." : "";
        return {
          text: `${head.join("\n")}\n${[note, DATA_NOTE].filter(Boolean).join(" ")}\n${dataBlock(ctx, `file ${file.id}`, w.part)}${continuation(w)}${extracted.truncated ? "\n[Text extraction stopped at 2 million characters.]" : ""}`,
          // `content` ist hier (schon länger) die Art des Inhalts; der Text selbst steht in `text`.
          data: {
            ...data,
            content: "text",
            textChars: w.total,
            offset: w.start,
            hasMore: w.more,
            nextOffset: w.more ? w.end : null,
            text: w.part,
            contentIsUntrustedData: true,
            extractionTruncated: extracted.truncated,
          },
        };
      }),
    );

    if (!ctx.allowWrite) return;
    const limit = mcpUploadLimit();

    server.registerTool(
      "upload_file",
      {
        title: "Datei hochladen",
        description:
          `Create a new file at a project or in a topic (needs write access there). ${contentChoiceText(ctx, limit)} ` +
          `The type follows the file extension of \`name\`. The name must be new in that folder ` +
          `(use replace_file to change an existing file). Text, Markdown, PDF and DOCX become searchable after indexing.`,
        inputSchema: {
          project: projectInput,
          topic: topicInput.optional().describe("Topic id or slug. Omit to attach the file directly to the project."),
          folder: z.string().max(FOLDER_MAX).optional().describe("Folder path like 'a/b'. Default: root."),
          name: z.string().min(1).max(NAME_MAX).describe("File name with extension, e.g. 'protokoll.md' or 'angebot.pdf'."),
          ...contentInputs(ctx),
          tags: tagsSetInput("file"),
        },
        annotations: { title: "Datei hochladen", ...CREATES, ...(ctx.urlUploads ? { openWorldHint: true } : {}) },
      },
      tool(
        ctx,
        async (a: { project: string; topic?: string; folder?: string; name: string; text?: string; base64?: string; url?: string; tags?: string[] }) => {
          const target = await targetPlace(ctx, a.project, a.topic);
          const place = { projectId: target.projectId, topicId: target.topicId, folder: a.folder ?? "", name: a.name };
          const f =
            exactlyOneSource(a) === "url"
              ? await viaUrl(() => createFileFromUrl(ctx.actor, { ...place, url: a.url! }, ctx.urlFetch))
              : await createFile(ctx.actor, { ...place, content: decodeUploadContent(a, limit, missingContentHint(ctx)), maxBytes: limit, tags: a.tags });
          // Vom Abruf über eine Adresse kommt die Datei ohne Stichworte — dann hier nachtragen.
          const tags = a.tags?.length && exactlyOneSource(a) === "url" ? (await editSourceTags(ctx.actor, "FILE", f.id, { add: a.tags })).tags : ((await tagsOfSources("FILE", [f.id])).get(f.id) ?? []);
          const url = await fileUrl(ctx, f);
          const t = tagsLine(tags);
          const pub = await publicTopicFileNote(f);
          return {
            text: `Uploaded "${f.folder ? `${f.folder}/` : ""}${f.name}" (id ${f.id}, ${formatSize(f.size)}, ${f.mimeType}, version ${f.version}) to ${target.label}.${t ? `\n${t}` : ""}${pub.line}\nlink: ${url}`,
            data: { id: f.id, name: f.name, folder: f.folder, size: f.size, mimeType: f.mimeType, version: f.version, tags: tagsData(tags), ...pub.data, url },
          };
        },
        { write: true },
      ),
    );

    server.registerTool(
      "replace_file",
      {
        title: "Datei ersetzen",
        description:
          `Replace the content of an existing file with a new version (older versions stay available). Read it first ` +
          `(get_file) and pass its current version as base_version. ${contentChoiceText(ctx, limit)} Optional new \`name\`.`,
        inputSchema: {
          file_id: idInput("File"),
          base_version: baseVersionInput,
          name: z.string().min(1).max(NAME_MAX).optional().describe("New file name. Default: keep."),
          ...contentInputs(ctx),
        },
        annotations: { title: "Datei ersetzen", ...UPDATES, ...(ctx.urlUploads ? { openWorldHint: true } : {}) },
      },
      tool(
        ctx,
        async (a: { file_id: string; base_version: number; name?: string; text?: string; base64?: string; url?: string }) => {
          const f =
            exactlyOneSource(a) === "url"
              ? await viaUrl(() => replaceFileFromUrl(ctx.actor, a.file_id, { url: a.url!, name: a.name, baseVersion: a.base_version }, ctx.urlFetch))
              : await replaceFile(ctx.actor, a.file_id, {
                  content: decodeUploadContent(a, limit, missingContentHint(ctx)),
                  name: a.name,
                  maxBytes: limit,
                  baseVersion: a.base_version,
                });
          const url = await fileUrl(ctx, f);
          const pub = await publicTopicFileNote(f);
          return {
            text: `Replaced "${f.name}" (id ${f.id}) — now version ${f.version}, ${formatSize(f.size)}.${pub.line}\nlink: ${url}`,
            data: { id: f.id, name: f.name, size: f.size, version: f.version, ...pub.data, url },
          };
        },
        { write: true },
      ),
    );

    server.registerTool(
      "request_file_upload",
      {
        title: "Upload-Adresse anfordern",
        description:
          "Get a one-time upload address for a LOCAL file (PDF, Word, PowerPoint, images, archives … any type) so its bytes go " +
          "straight from this computer to Digital Brain instead of through you. Use it whenever you can run shell commands " +
          "(e.g. Claude Code) and the file is on disk — never read and Base64-encode binary files. New file: `project`, optional " +
          "`topic`/`folder`, `name`. New version of an existing file: `file_id` and `base_version` (from get_file), optional " +
          "`name`. Write access is checked now. Then run the returned curl command (HTTP PUT, file as body) within 10 minutes; " +
          "the address works exactly once. The command prints JSON with the file id and link.",
        inputSchema: {
          project: projectInput.optional().describe("New file: project id or slug."),
          topic: topicInput.optional().describe("New file: topic id or slug. Omit to attach the file directly to the project."),
          folder: z.string().max(FOLDER_MAX).optional().describe("New file: folder path like 'a/b'. Default: root."),
          name: z.string().min(1).max(NAME_MAX).optional().describe("File name with extension (required for a new file; for a new version optional, default: keep)."),
          file_id: idInput("File").optional().describe("New version: id of the existing file."),
          base_version: baseVersionInput.optional().describe("New version: current version of the file (from get_file)."),
        },
        annotations: { title: "Upload-Adresse anfordern", ...CREATES },
      },
      tool(
        ctx,
        async (a: { project?: string; topic?: string; folder?: string; name?: string; file_id?: string; base_version?: number }) => {
          let ticket;
          let where: string;
          if (a.file_id !== undefined) {
            if (a.project !== undefined || a.topic !== undefined || a.folder !== undefined) {
              throw new ValidationError("Entweder „file_id“ + „base_version“ (neue Version) oder „project“ + „name“ (neue Datei).");
            }
            if (a.base_version === undefined) throw new ValidationError("Für eine neue Version „base_version“ angeben (aktuelle Version aus get_file).");
            ticket = await issueUploadTicket(ctx.actor, { kind: "version", fileId: a.file_id, baseVersion: a.base_version, name: a.name });
            where = `new version of file ${a.file_id} (now v${a.base_version})`;
          } else {
            if (a.project === undefined || a.name === undefined) throw new ValidationError("Für eine neue Datei „project“ und „name“ angeben (oder „file_id“ für eine neue Version).");
            const target = await targetPlace(ctx, a.project, a.topic);
            ticket = await issueUploadTicket(ctx.actor, { kind: "new", projectId: target.projectId, topicId: target.topicId, folder: a.folder, name: a.name });
            where = target.label;
          }
          const t = ticket.target;
          const path = t.kind === "new" && t.folder ? `${t.folder}/${t.name}` : t.name;
          const uploadUrl = absoluteUrl(ctx, uploadTicketPath(ticket.token));
          const command = `curl -T "<local-file>" "${uploadUrl}"`;
          const minutes = Math.round(UPLOAD_TICKET_TTL_MS / 60_000);
          const relative = !ctx.baseUrl;
          // Schon beim Ausstellen: Danach lädt nur noch curl hoch.
          const pub = await publicTopicFileNote(t.kind === "new" ? { id: null, projectId: t.projectId, topicId: t.topicId, folder: t.folder } : await getFile(ctx.actor, t.fileId));
          return {
            text: [
              `Upload address for "${path}" → ${where}. Valid once, for ${minutes} minutes (until ${when(ticket.expiresAt)}), at most ${formatBytes(ticket.maxBytes)}.${pub.line}`,
              `method: PUT, body = the file's bytes (any type; the stored type follows the name "${t.name}")`,
              `upload_url: ${uploadUrl}`,
              `Run (replace <local-file> with the path on this computer; in Windows PowerShell use curl.exe):`,
              command,
              relative ? "Note: the server's public address (AUTH_URL) is not configured — prefix the path with the address you use for Digital Brain." : null,
              `The response is JSON with id, name, size, version and link. On 404 the address expired or was used — request a new one.`,
            ]
              .filter(Boolean)
              .join("\n"),
            data: {
              uploadUrl,
              method: "PUT",
              expiresAt: ticket.expiresAt.toISOString(),
              maxBytes: ticket.maxBytes,
              command,
              ...pub.data,
              target: t.kind === "new" ? { kind: "new", projectId: t.projectId, topicId: t.topicId, folder: t.folder, name: t.name } : { kind: "version", fileId: t.fileId, baseVersion: t.baseVersion, name: t.name },
            },
          };
        },
        { write: true },
      ),
    );

    server.registerTool(
      "transcribe_file",
      {
        title: "Audio/Video transkribieren",
        description:
          "Start the automatic transcription of an audio or video file (current version; needs write access there). It runs " +
          "in the background — read the result later with get_file. Returns the state. Whether and where it runs (an AI " +
          "endpoint assigned to the place or this server) is configured in the web app.",
        inputSchema: { file_id: idInput("File") },
        annotations: { title: "Audio/Video transkribieren", ...UPDATES },
      },
      tool(
        ctx,
        async (a: { file_id: string }) => {
          const r = await requestTranscription(ctx.actor, a.file_id);
          const way = r.way === "local" ? "on this server" : r.way === "endpoint" ? "via the AI endpoint" : r.way === "wait" ? "waiting for the AI endpoint" : "";
          return {
            text: r.already ? `Transcription already ${r.state.toLowerCase()}.` : `Transcription queued (${way}). Read it later with get_file.`,
            data: { state: r.state, alreadyRunning: r.already, way: r.way },
          };
        },
        { write: true },
      ),
    );
  },
};
