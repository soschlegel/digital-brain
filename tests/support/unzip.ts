/**
 * ZIP im Prozess entpacken (yauzl, nur Entwicklung) — für die Tests des
 * Exports in Vitest und Playwright. Liefert je Eintrag Inhalt und Kopfdaten.
 */
import yauzl from "yauzl";

export type UnzippedEntry = {
  data: Buffer;
  /** 0 = gespeichert, 8 = deflate. */
  compressionMethod: number;
  /** Bit 11: Name ist UTF-8. */
  utf8: boolean;
};

export function unzip(buffer: Buffer): Promise<Map<string, UnzippedEntry>> {
  return new Promise((resolve, reject) => {
    // strictFileNames: yauzl lehnt Pfade mit „..“, absolute Pfade und Backslashes selbst ab.
    yauzl.fromBuffer(buffer, { lazyEntries: true, strictFileNames: true, validateEntrySizes: true }, (err, zip) => {
      if (err || !zip) return reject(err ?? new Error("kein ZIP"));
      const out = new Map<string, UnzippedEntry>();
      zip.on("error", reject);
      zip.on("end", () => resolve(out));
      zip.on("entry", (entry: yauzl.Entry) => {
        zip.openReadStream(entry, (e, stream) => {
          if (e || !stream) return reject(e ?? new Error("kein Datenstrom"));
          const chunks: Buffer[] = [];
          stream.on("data", (c: Buffer) => chunks.push(c));
          stream.on("error", reject);
          stream.on("end", () => {
            out.set(entry.fileName, {
              data: Buffer.concat(chunks),
              compressionMethod: entry.compressionMethod,
              utf8: (entry.generalPurposeBitFlag & 0x800) !== 0,
            });
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}
