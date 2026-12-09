/**
 * Erkannter Text einer Datei (lib/ocr/run.ts) für den Textauszug
 * (lib/content/sources.ts). Eigene Datei ohne Abhängigkeit zu lib/rag —
 * sonst entstünde ein Ring über die Quellen-Registry.
 */
import { prisma } from "@/lib/prisma";

export type OcrPage = { page: number; text: string };

/** Erkannte Seiten einer Datei — nur, wenn sie zum aktuellen Inhalt gehören. */
export async function ocrPagesFor(fileId: string, sha256: string): Promise<OcrPage[] | null> {
  const row = await prisma.fileOcr.findUnique({ where: { fileId }, select: { sha256: true, state: true, pages: true } });
  if (!row || row.sha256 !== sha256 || row.state !== "DONE") return null;
  const pages = Array.isArray(row.pages) ? (row.pages as unknown[]) : [];
  return pages.flatMap((p) => {
    const o = p as { page?: unknown; text?: unknown };
    return typeof o.page === "number" && typeof o.text === "string" ? [{ page: o.page, text: o.text }] : [];
  });
}
