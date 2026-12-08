/**
 * Rechenoperationen, die der Worker in eigene Threads auslagert
 * (lib/compute/host.ts). Eingaben und Ergebnisse müssen sich per
 * structured clone übertragen lassen (keine Funktionen, keine Klassen).
 */
import { extractFromBuffer, type ExtractResult } from "@/lib/rag/extract";

export type ExtractInput = { data: Uint8Array; name: string; mimeType: string };

export const computeOps = {
  /** Textauszug (PDF über pdf.js, DOCX über mammoth). */
  async extract(input: ExtractInput): Promise<ExtractResult> {
    const buf = Buffer.from(input.data.buffer, input.data.byteOffset, input.data.byteLength);
    return extractFromBuffer(buf, { name: input.name, mimeType: input.mimeType });
  },
};

export type ComputeOps = typeof computeOps;
