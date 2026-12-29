/**
 * Seitenzahl einer TIFF-Datei, ohne sie zu dekodieren (Issue #180): Ein TIFF
 * ist eine Kette von Verzeichnissen (IFD), je Seite eines; gelesen werden nur
 * deren Anzahl-Feld und der Zeiger auf das nächste. So greift die Seitengrenze
 * (OCR_MAX_PAGES) auch bei mehrseitigen Scans und Faxen.
 *
 * Gezählt wird wie bei tesseract/libtiff: jedes Verzeichnis, auch eine
 * eingebettete Vorschau.
 */
import { open, type FileHandle } from "node:fs/promises";

/** Schutz vor absichtlich endlosen Ketten; weit über jeder Seitengrenze. */
const MAX_DIRECTORIES = 10_000;

async function readAt(file: FileHandle, position: number, length: number): Promise<Buffer | null> {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await file.read(buf, 0, length, position);
  return bytesRead === length ? buf : null;
}

/**
 * Null = kein TIFF. Zeigt die Kette hinter das Dateiende (abgeschnittene
 * Datei), zählt die fehlende Seite mit, damit sie nicht still verschwindet.
 */
export async function tiffPageCount(filePath: string): Promise<number | null> {
  const file = await open(filePath, "r");
  try {
    const head = await readAt(file, 0, 8);
    const order = head?.toString("latin1", 0, 2);
    if (!head || (order !== "II" && order !== "MM")) return null;
    const le = order === "II";
    const u16 = (b: Buffer, at = 0) => (le ? b.readUInt16LE(at) : b.readUInt16BE(at));
    const u32 = (b: Buffer, at = 0) => (le ? b.readUInt32LE(at) : b.readUInt32BE(at));
    // Größer als 2^53 gibt es nicht als Dateistelle; die Rundung landet hinter dem Dateiende.
    const u64 = (b: Buffer, at = 0) => Number(le ? b.readBigUInt64LE(at) : b.readBigUInt64BE(at));
    const magic = u16(head, 2);
    if (magic !== 42 && magic !== 43) return null;
    const big = magic === 43;

    let next = 0;
    if (big) {
      const at = await readAt(file, 8, 8);
      if (!at) return null;
      next = u64(at);
    } else next = u32(head, 4);

    const { size } = await file.stat();
    const seen = new Set<number>();
    while (next !== 0 && !seen.has(next) && seen.size < MAX_DIRECTORIES) {
      seen.add(next);
      if (next >= size) break;
      const count = await readAt(file, next, big ? 8 : 2);
      if (!count) break;
      const pointerAt = next + (big ? 8 + u64(count) * 20 : 2 + u16(count) * 12);
      const pointer = pointerAt < size ? await readAt(file, pointerAt, big ? 8 : 4) : null;
      if (!pointer) break;
      next = big ? u64(pointer) : u32(pointer);
    }
    return seen.size || null;
  } finally {
    await file.close();
  }
}
