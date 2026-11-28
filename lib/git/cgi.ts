/**
 * CGI-Antwort von `git http-backend` lesen: Kopfzeilen bis zur Leerzeile,
 * danach der Body. `Status: 404 Not Found` setzt den HTTP-Status (Standard
 * 200). Reine Funktionen (tests/git/cgi.test.ts).
 */

export const MAX_CGI_HEADER_BYTES = 64 * 1024;

export type CgiHead = {
  status: number;
  statusText: string;
  headers: Array<[name: string, value: string]>;
  /** Index im Puffer, an dem der Body beginnt. */
  bodyOffset: number;
};

/** Ende der Kopfzeilen (CRLF CRLF oder LF LF): Index des Body-Beginns, sonst -1. */
function headerEnd(buf: Buffer): number {
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] !== 0x0a) continue;
    if (buf[i + 1] === 0x0a) return i + 2;
    if (buf[i + 1] === 0x0d && buf[i + 2] === 0x0a) return i + 3;
  }
  return -1;
}

/**
 * Liest die Kopfzeilen, sobald sie vollständig im Puffer stehen; null =
 * noch unvollständig. Wirft bei zu großen oder kaputten Kopfzeilen.
 */
export function parseCgiHead(buf: Buffer): CgiHead | null {
  const end = headerEnd(buf);
  if (end < 0) {
    if (buf.length > MAX_CGI_HEADER_BYTES) throw new Error("CGI-Kopfzeilen zu groß.");
    return null;
  }
  const text = buf.subarray(0, end).toString("latin1");
  let status = 200;
  let statusText = "OK";
  const headers: Array<[string, string]> = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon <= 0) throw new Error("Ungültige CGI-Kopfzeile.");
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (!/^[A-Za-z0-9-]+$/.test(name)) throw new Error("Ungültiger CGI-Kopfname.");
    if (name.toLowerCase() === "status") {
      const m = /^(\d{3})(?:\s+(.*))?$/.exec(value);
      if (!m) throw new Error("Ungültiger CGI-Status.");
      status = Number(m[1]);
      statusText = m[2] ?? "";
    } else {
      headers.push([name, value]);
    }
  }
  return { status, statusText, headers, bodyOffset: end };
}

/** pkt-line (Smart-Protokoll): 4 Hex-Ziffern Länge inkl. Kopf, dann Daten. */
export function pktLine(data: string): Buffer {
  const body = Buffer.from(data, "utf8");
  return Buffer.concat([Buffer.from((body.length + 4).toString(16).padStart(4, "0"), "ascii"), body]);
}

export const PKT_FLUSH = Buffer.from("0000", "ascii");
