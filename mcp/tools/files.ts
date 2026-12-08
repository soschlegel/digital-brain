/**
 * Dateien: auflisten, lesen (Metadaten + Text bzw. extrahierter Text aus
 * PDF/DOCX, seitenweise; kleine Bilder als Bild), hochladen und ersetzen.
 * Rechte und Audit liegen in lib/content/files.ts, die Textextraktion ist
 * dieselbe wie bei der Indexierung (lib/rag/extract.ts).
 */
import { z } from "zod";

import { fileHref } from "@/lib/content/links";
import { createFile, getFile, listFiles, readFileContent, replaceFile } from "@/lib/content/files";
import { fileKind } from "@/lib/content/mime";
import { NAME_MAX, FOLDER_MAX } from "@/lib/content/names";
import { formatBytes } from "@/lib/content/storage";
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
  page,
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
import { usedIn } from "./references";
import { summaryBlock } from "./summary";
import { listPlaces, targetPlace, type ToolGroup } from "./types";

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
export function decodeUploadContent(a: { text?: string; base64?: string }, limit: number): Buffer {
  if ((a.text === undefined) === (a.base64 === undefined)) throw new ValidationError("Genau eins von „text“ oder „base64“ angeben.");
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

const contentInputs = {
  text: z.string().optional().describe("Text content (stored as UTF-8). Use for text, Markdown, code, CSV …"),
  base64: z.string().optional().describe("Binary content as Base64 (only if you really have the file's bytes). Exactly one of text/base64."),
};

export const fileTools: ToolGroup = {
  name: "files",
  register(server, ctx) {
    server.registerTool(
      "list_files",
      {
        title: "Dateien auflisten",
        description:
          "List files of a project (directly at the project and in all visible topics) or of one topic, sorted by folder " +
          "and name, with ids, sizes, versions and links. Optional `folder` limits to one folder (e.g. 'a/b'). Use get_file " +
          "to read a file and search to find content inside files.",
        inputSchema: {
          project: projectInput,
          topic: topicInput.optional(),
          folder: z.string().max(FOLDER_MAX).optional().describe("Only files in exactly this folder ('' = root)."),
          limit: limitInput(100, 500),
          offset: offsetInput,
        },
        annotations: { title: "Dateien auflisten", ...READ_ONLY },
      },
      tool(ctx, async (a: { project: string; topic?: string; folder?: string; limit?: number; offset?: number }) => {
        const { places } = await listPlaces(ctx, a.project, a.topic);
        const all = [];
        const folders = new Set<string>();
        for (const pl of places) {
          const res = await listFiles(ctx.actor, { projectId: pl.projectId, topicId: pl.topicId, folder: a.folder });
          for (const f of res.files) all.push({ ...f, place: pl.label });
          for (const f of res.folders) folders.add(`${pl.label}: ${f}`);
        }
        const p = page(all, a.offset ?? 0, a.limit ?? 100);
        if (p.total === 0) return { text: "No files here.", data: { total: 0, files: [] } };
        const rows = await Promise.all(p.items.map(async (f) => ({ ...f, url: await fileUrl(ctx, f) })));
        const lines = [`${p.total} file(s):`];
        for (const f of rows) {
          const path = f.folder ? `${f.folder}/${f.name}` : f.name;
          lines.push(`- ${path} (id ${f.id}, ${formatSize(f.size)}, ${f.mimeType}, v${f.version}, ${when(f.updatedAt)}) — ${f.place} — ${f.url}`);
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
          "Read a file: metadata, versions and its text — plain text, Markdown and code directly, PDF and Word (DOCX) as " +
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
        const file = await getFile(ctx.actor, a.file_id);
        const places = await ctx.places();
        const url = await fileUrl(ctx, file);
        const v = a.version !== undefined ? file.versions.find((x) => x.version === a.version) : undefined;
        if (a.version !== undefined && !v) throw new ValidationError(`Version ${a.version} gibt es nicht (aktuell ${file.version}).`);
        const name = v?.name ?? file.name;
        const mimeType = v?.mimeType ?? file.mimeType;
        const size = v?.size ?? file.size;
        const status = await getIndexStatus(ctx.actor, "FILE", file.id).catch(() => null);
        const head = [
          `File "${file.folder ? `${file.folder}/` : ""}${name}" (id ${file.id})`,
          `place: ${places.label(file.projectId, file.topicId)} · access: ${accessWord(file.role)}`,
          `type: ${mimeType} · size: ${formatSize(size)}`,
          v && v.version !== file.version
            ? `version: ${v.version} (OLD — current is ${file.version})`
            : `version: ${file.version} (current — use as base_version for replace_file) · updated ${when(file.updatedAt)}`,
          `versions: ${file.versions.slice(0, 10).map((x) => `v${x.version} ${when(x.createdAt)} by ${who(x.author)}`).join("; ")}${file.versions.length > 10 ? " …" : ""}`,
          status ? `search index: ${INDEX_STATE_LABEL[status.state]}${status.message ? ` (${status.message})` : ""}` : null,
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
          `Create a new file at a project or in a topic (needs write access there). Give the content as \`text\` (UTF-8) ` +
          `or as \`base64\` — only if you actually have the file's bytes (e.g. a local file); never invent binary content. ` +
          `At most ${formatBytes(limit)}. The type follows the file extension of \`name\`. The name must be new in that folder ` +
          `(use replace_file to change an existing file). Text, Markdown, PDF and DOCX become searchable after indexing.`,
        inputSchema: {
          project: projectInput,
          topic: topicInput.optional().describe("Topic id or slug. Omit to attach the file directly to the project."),
          folder: z.string().max(FOLDER_MAX).optional().describe("Folder path like 'a/b'. Default: root."),
          name: z.string().min(1).max(NAME_MAX).describe("File name with extension, e.g. 'protokoll.md'."),
          ...contentInputs,
        },
        annotations: { title: "Datei hochladen", ...CREATES },
      },
      tool(
        ctx,
        async (a: { project: string; topic?: string; folder?: string; name: string; text?: string; base64?: string }) => {
          const target = await targetPlace(ctx, a.project, a.topic);
          const content = decodeUploadContent(a, limit);
          const f = await createFile(ctx.actor, { projectId: target.projectId, topicId: target.topicId, folder: a.folder ?? "", name: a.name, content, maxBytes: limit });
          const url = await fileUrl(ctx, f);
          return {
            text: `Uploaded "${f.folder ? `${f.folder}/` : ""}${f.name}" (id ${f.id}, ${formatSize(f.size)}, ${f.mimeType}, version ${f.version}) to ${target.label}.\nlink: ${url}`,
            data: { id: f.id, name: f.name, folder: f.folder, size: f.size, mimeType: f.mimeType, version: f.version, url },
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
          `(get_file) and pass its current version as base_version. Content as \`text\` or \`base64\` (at most ${formatBytes(limit)}). ` +
          `Optional new \`name\`.`,
        inputSchema: {
          file_id: idInput("File"),
          base_version: baseVersionInput,
          name: z.string().min(1).max(NAME_MAX).optional().describe("New file name. Default: keep."),
          ...contentInputs,
        },
        annotations: { title: "Datei ersetzen", ...UPDATES },
      },
      tool(
        ctx,
        async (a: { file_id: string; base_version: number; name?: string; text?: string; base64?: string }) => {
          const content = decodeUploadContent(a, limit);
          const f = await replaceFile(ctx.actor, a.file_id, { content, name: a.name, maxBytes: limit, baseVersion: a.base_version });
          const url = await fileUrl(ctx, f);
          return {
            text: `Replaced "${f.name}" (id ${f.id}) — now version ${f.version}, ${formatSize(f.size)}.\nlink: ${url}`,
            data: { id: f.id, name: f.name, size: f.size, version: f.version, url },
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
