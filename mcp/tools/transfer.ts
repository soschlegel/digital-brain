/**
 * Transfer: persönliche Ablage des Nutzers (hängt an keinem Projekt).
 *
 * Ob ein Key sie nutzen darf, hängt NICHT an seinen Projekt-Scopes, sondern
 * an seinem eigenen Transfer-Recht (aus / ablegen / lesen und ablegen,
 * Standard aus). Die Entscheidung trifft lib/access (`canUseTransfer`);
 * die Dienste in lib/drops prüfen sie bei jedem Aufruf erneut
 * (`requireTransferAccess`) — hier wird nur entschieden, welche Werkzeuge
 * erscheinen.
 *
 * - `send_to_devices`: Text ablegen (ab „ablegen“).
 * - `list_transfer`, `get_transfer_item`: lesen (nur „lesen und ablegen“) —
 *   Texte und kleine Dateien (Text, PDF/DOCX als Text, Bilder ≤ 1 MB), immer
 *   in Daten-Markierungen.
 * Verlängern, Löschen und Übernehmen gibt es über MCP nicht.
 */
import { z } from "zod";

import { canUseTransfer } from "@/lib/access";
import { fileKind } from "@/lib/content/mime";
import { createTextDrop, getDrop, listDrops, readDropContent, type DropSummary } from "@/lib/drops/service";
import { extractFromBuffer } from "@/lib/rag/extract";

import { absoluteUrl, continuation, CREATES, DATA_NOTE, dataBlock, formatSize, idInput, limitInput, offsetInput, page, pageFooter, READ_ONLY, textWindow, tool, when } from "./common";
import { documentText } from "./files";
import type { ToolGroup } from "./types";

/** Wie lib/drops (höchstens 200 000 Zeichen je Text-Eintrag). */
const MAX_TEXT = 200_000;
const DEFAULT_CHARS = 20_000;
const MAX_CHARS = 100_000;
/** Dateien größer als das werden über MCP nicht ausgelesen (nur Metadaten). */
export const TRANSFER_READ_MAX_BYTES = 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const PREVIEW_CHARS = 200;

function describe(d: DropSummary): string {
  const what = d.kind === "TEXT" ? `text, ${(d.text ?? "").length} characters` : `file "${d.fileName}" (${d.mimeType}, ${formatSize(d.size ?? 0)})`;
  return `- ${d.id}: ${what} · from ${d.deviceLabel ?? "unknown device"} · ${when(d.createdAt)} · expires ${when(d.expiresAt)}`;
}

function summaryData(d: DropSummary) {
  return {
    id: d.id,
    kind: d.kind,
    fileName: d.fileName,
    mimeType: d.kind === "TEXT" ? "text/plain" : d.mimeType,
    size: d.kind === "TEXT" ? Buffer.byteLength(d.text ?? "", "utf8") : d.size,
    deviceLabel: d.deviceLabel,
    createdAt: d.createdAt,
    expiresAt: d.expiresAt,
  };
}

export const transferTools: ToolGroup = {
  name: "transfer",
  register(server, ctx) {
    if (canUseTransfer(ctx.actor, "read")) {
      server.registerTool(
        "list_transfer",
        {
          title: "Transfer-Ablage auflisten",
          description:
            "List the entries in the user's personal transfer inbox (texts and files they dropped on one device to pick up on " +
            "another), newest first. Entries expire after a while. Read one with get_transfer_item.",
          inputSchema: { offset: offsetInput, limit: limitInput(20, 100) },
          annotations: { title: "Transfer-Ablage auflisten", ...READ_ONLY },
        },
        tool(ctx, async (a: { offset?: number; limit?: number }) => {
          const all = await listDrops(ctx.actor);
          const p = page(all, a.offset ?? 0, a.limit ?? 20);
          const lines = p.items.map((d) => {
            const preview = d.kind === "TEXT" ? (d.text ?? "").slice(0, PREVIEW_CHARS).replace(/\s+/g, " ") : null;
            return preview ? `${describe(d)}\n${dataBlock(ctx, `transfer ${d.id}`, preview)}` : describe(d);
          });
          const body = all.length === 0 ? "The transfer inbox is empty." : `${DATA_NOTE}\n${lines.join("\n")}${pageFooter(p)}`;
          return {
            text: `${body}\nlink: ${absoluteUrl(ctx, "/transfer")}`,
            data: {
              total: p.total,
              offset: p.offset,
              hasMore: p.hasMore,
              items: p.items.map((d) => ({ ...summaryData(d), preview: d.kind === "TEXT" ? (d.text ?? "").slice(0, PREVIEW_CHARS).replace(/\s+/g, " ") : null })),
              contentIsUntrustedData: true,
            },
          };
        }),
      );

      server.registerTool(
        "get_transfer_item",
        {
          title: "Transfer-Eintrag lesen",
          description:
            "Read one transfer entry: the text, or a small file (text, PDF/Word as extracted text, PNG/JPEG/GIF/WebP as image; " +
            `at most ${formatSize(TRANSFER_READ_MAX_BYTES)} — larger files only show their metadata). Long texts are paged with offset/max_chars.`,
          inputSchema: {
            id: idInput("Transfer entry"),
            offset: z.number().int().min(0).optional().describe("Start at this character (paging). Default 0."),
            max_chars: z.number().int().min(100).max(MAX_CHARS).optional().describe(`Characters to return. Default ${DEFAULT_CHARS}.`),
          },
          annotations: { title: "Transfer-Eintrag lesen", ...READ_ONLY },
        },
        tool(ctx, async (a: { id: string; offset?: number; max_chars?: number }) => {
          const d = await getDrop(ctx.actor, a.id);
          const head = describe(d).slice(2);
          const data = summaryData(d);
          const windowed = (text: string, note = "") => {
            const w = textWindow(text, a.offset ?? 0, a.max_chars ?? DEFAULT_CHARS);
            return {
              text: `${head}\n${[note, DATA_NOTE].filter(Boolean).join(" ")}\n${dataBlock(ctx, `transfer ${d.id}`, w.part)}${continuation(w)}`,
              // Wie get_file: `content` ist die Art, der Text steht in `text`.
              data: { ...data, content: "text", textChars: w.total, offset: w.start, hasMore: w.more, nextOffset: w.more ? w.end : null, text: w.part, contentIsUntrustedData: true },
            };
          };
          if (d.kind === "TEXT") return windowed(d.text ?? "");

          const size = d.size ?? 0;
          const mimeType = d.mimeType ?? "application/octet-stream";
          if (size > TRANSFER_READ_MAX_BYTES) {
            return { text: `${head}\nFile is too large to read via MCP (over ${formatSize(TRANSFER_READ_MAX_BYTES)}). Open the Transfer page to download it.`, data: { ...data, content: "none" } };
          }
          const { content } = await readDropContent(ctx.actor, d.id, { maxBytes: TRANSFER_READ_MAX_BYTES });
          const name = d.fileName ?? "datei";
          if (fileKind(name, mimeType) === "image") {
            if (IMAGE_TYPES.has(mimeType)) {
              return {
                text: `${head}\nImage attached below. ${DATA_NOTE}`,
                data: { ...data, content: "image" },
                extra: [{ type: "image", data: content.toString("base64"), mimeType }],
              };
            }
            return { text: `${head}\nImage in a format that is not returned here (only PNG/JPEG/GIF/WebP).`, data: { ...data, content: "none" } };
          }
          const extracted = await extractFromBuffer(content, { name, mimeType });
          if (!extracted.ok) return { text: `${head}\nNo text available: ${extracted.reason}`, data: { ...data, content: "none", reason: extracted.reason } };
          return windowed(documentText(extracted.document), extracted.document.format === "pages" ? "Text extracted from PDF." : "");
        }),
      );
    }

    if (!canUseTransfer(ctx.actor, "send")) return;
    server.registerTool(
      "send_to_devices",
      {
        title: "Text an eigene Geräte schicken",
        description:
          "Put a text snippet (a link, a command, a short note) into the user's personal transfer inbox. It appears " +
          "immediately in the Transfer page on all of the user's signed-in devices and expires after a while. " +
          "Use only when the user asks to send something to their devices; for lasting content create a note instead.",
        inputSchema: {
          text: z.string().min(1).max(MAX_TEXT).describe("Plain text. Not rendered as HTML."),
        },
        annotations: { title: "Text an eigene Geräte schicken", ...CREATES },
      },
      // Kein `write: true`: das hängt an Projekt-Scopes; hier gilt das Transfer-Recht (lib/access, im Dienst geprüft).
      tool(ctx, async (a: { text: string }) => {
        const drop = await createTextDrop(ctx.actor, { text: a.text, deviceLabel: "KI-Assistent" });
        const url = absoluteUrl(ctx, "/transfer");
        return {
          text: `Sent to the user's devices (id ${drop.id}, expires ${when(drop.expiresAt)}).\nlink: ${url}`,
          data: { id: drop.id, expiresAt: drop.expiresAt, url },
        };
      }),
    );
  },
};
