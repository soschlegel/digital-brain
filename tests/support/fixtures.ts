/**
 * Erzeugt kleine Testdateien ohne Zusatzpakete: ein PDF mit echtem Text
 * (Helvetica, WinAnsi) und ein DOCX (ZIP ohne Kompression). Genutzt von
 * Vitest und den E2E-Specs.
 */
import { crc32 } from "node:zlib";

export type PdfOptions = {
  /** Link-Anmerkungen (URI-Aktion) über der ersten Zeile der Seite (0-basiert). */
  links?: Array<{ page: number; uri: string }>;
  /** Große, fette Zeile oben (gut sichtbare Pixel für Screenshot-/Canvas-Prüfungen). */
  banner?: boolean;
  /** JavaScript beim Öffnen (darf nie ausgeführt werden). */
  openActionJs?: string;
  /**
   * Verschlüsselt mit unbekanntem Benutzerpasswort: Ein `/Encrypt`-Eintrag,
   * dessen Prüfwert `/U` zu keinem Passwort passt — Leser verlangen dann ein
   * Passwort. Der Inhalt selbst bleibt unverschlüsselt (reicht zum Testen).
   */
  passwordProtected?: boolean;
};

/**
 * TIFF-Gerüst mit `pages` Verzeichnissen (je Seite eines), ohne Bilddaten —
 * reicht zum Zählen der Seiten. `mark` steht am Ende der Datei.
 */
export function makeTiff(pages: number, mark = "", opts: { bigEndian?: boolean; big?: boolean } = {}): Buffer {
  const { bigEndian = false, big = false } = opts;
  const num = (value: number, bytes: 2 | 4 | 8) => {
    const b = Buffer.alloc(bytes);
    if (bytes === 8) b.writeBigUInt64BE(BigInt(value));
    else b.writeUIntBE(value, 0, bytes);
    return bigEndian ? b : b.reverse();
  };
  const at = big ? 8 : 4;
  const headSize = big ? 16 : 8;
  const dirSize = (big ? 8 : 2) + (big ? 20 : 12) + at;
  const head = [Buffer.from(bigEndian ? "MM" : "II"), num(big ? 43 : 42, 2), ...(big ? [num(8, 2), num(0, 2)] : []), num(pages ? headSize : 0, at)];
  // Je Verzeichnis ein Eintrag: ImageWidth (256), SHORT, 1 Wert.
  const dirs = Array.from({ length: pages }, (_, i) => [num(1, big ? 8 : 2), num(256, 2), num(3, 2), num(1, at), num(1, at), num(i + 1 < pages ? headSize + (i + 1) * dirSize : 0, at)]);
  return Buffer.concat([...head, ...dirs.flat(), Buffer.from(mark)]);
}

/** PDF mit je einer Textzeile pro Eintrag; jede Seite ein Array von Zeilen. */
export function makePdf(pages: string[][], opts: PdfOptions = {}): Buffer {
  const objects: Buffer[] = [];
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const pageIds = pages.map((_, i) => 4 + i * 2);
  let next = 4 + pages.length * 2;
  const jsId = opts.openActionJs !== undefined ? next++ : 0;
  const encryptId = opts.passwordProtected ? next++ : 0;
  objects[1] = Buffer.from(`<< /Type /Catalog /Pages 2 0 R${jsId ? ` /OpenAction ${jsId} 0 R` : ""} >>`);
  objects[2] = Buffer.from(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  objects[3] = Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  if (jsId) objects[jsId] = Buffer.from(`<< /S /JavaScript /JS (${esc(opts.openActionJs!)}) >>`);
  if (encryptId) objects[encryptId] = Buffer.from(`<< /Filter /Standard /V 1 /R 2 /O <${"ab".repeat(32)}> /U <${"cd".repeat(32)}> /P -4 >>`);
  pages.forEach((lines, i) => {
    const pageId = pageIds[i];
    const contentId = pageId + 1;
    const banner = opts.banner ? ["BT", "/F1 48 Tf", "72 680 Td", `(Seite ${i + 1}) Tj`, "ET", "0 0 1 rg", "72 600 300 40 re f"] : [];
    const ops = [...banner, "BT", "/F1 12 Tf", "16 TL", "72 740 Td", ...lines.map((l) => `(${esc(l)}) Tj T*`), "ET"].join("\n");
    const stream = Buffer.from(ops, "latin1");
    const annotIds: number[] = [];
    for (const link of opts.links ?? []) {
      if (link.page !== i) continue;
      const id = next++;
      // Je Link eine Zeile tiefer (Zeilenabstand 16 pt), damit sie sich nicht überdecken.
      const y = 736 - annotIds.length * 16;
      annotIds.push(id);
      objects[id] = Buffer.from(`<< /Type /Annot /Subtype /Link /Rect [72 ${y} 400 ${y + 16}] /Border [0 0 0] /A << /S /URI /URI (${esc(link.uri)}) >> >>`);
    }
    const annots = annotIds.length ? ` /Annots [${annotIds.map((id) => `${id} 0 R`).join(" ")}]` : "";
    objects[pageId] = Buffer.from(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R >> >>${annots} >>`,
    );
    objects[contentId] = Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`), stream, Buffer.from("\nendstream")]);
  });
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  const offsets: number[] = [];
  let pos = parts[0].length;
  // Seitenobjekte vorn, Inhaltsströme dahinter (wie bei üblichen PDFs): Wer
  // nur den Seitenbaum braucht, muss nicht die ganze Datei lesen.
  const contentIds = new Set(pageIds.map((id) => id + 1));
  const ids = Array.from({ length: objects.length - 1 }, (_, i) => i + 1);
  const order = [...ids.filter((id) => !contentIds.has(id)), ...ids.filter((id) => contentIds.has(id))];
  for (const id of order) {
    offsets[id] = pos;
    const obj = Buffer.concat([Buffer.from(`${id} 0 obj\n`), objects[id], Buffer.from("\nendobj\n")]);
    parts.push(obj);
    pos += obj.length;
  }
  const xref = [`xref`, `0 ${objects.length}`, `0000000000 65535 f `]
    .concat(offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n `))
    .join("\n");
  const encrypt = encryptId ? ` /Encrypt ${encryptId} 0 R /ID [<${"01".repeat(16)}> <${"01".repeat(16)}>]` : "";
  parts.push(Buffer.from(`${xref}\ntrailer\n<< /Size ${objects.length} /Root 1 0 R${encrypt} >>\nstartxref\n${pos}\n%%EOF\n`));
  return Buffer.concat(parts);
}

/** Datei, die sich als PDF ausgibt, aber keine lesbare Struktur hat (z. B. abgebrochener Download). */
export function makeBrokenPdf(): Buffer {
  return Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\nhier bricht die Datei ab", "latin1");
}

/** ZIP ohne Kompression (Methode 0). */
export function makeZip(files: Record<string, string | Buffer>): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6); // UTF-8-Namen
    header.writeUInt16LE(0, 8);
    header.writeUInt32LE(0, 10);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBuf.length, 26);
    header.writeUInt16LE(0, 28);
    local.push(header, nameBuf, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(0, 10);
    c.writeUInt32LE(0, 12);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, centralBuf, end]);
}

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** DOCX aus Absätzen; `{ heading: 1, text }` wird zur Überschrift. */
export function makeDocx(paragraphs: Array<string | { heading: 1 | 2; text: string }>): Buffer {
  const body = paragraphs
    .map((p) => {
      if (typeof p === "string") return `<w:p><w:r><w:t xml:space="preserve">${xmlEsc(p)}</w:t></w:r></w:p>`;
      return `<w:p><w:pPr><w:pStyle w:val="Heading${p.heading}"/></w:pPr><w:r><w:t>${xmlEsc(p.text)}</w:t></w:r></w:p>`;
    })
    .join("");
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  return makeZip({
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    "_rels/.rels":
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/_rels/document.xml.rels":
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    "word/styles.xml":
      `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>` +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>',
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
  });
}
