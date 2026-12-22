import { mkdtempSync, readdirSync, readFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { cleanFilename, multipartBoundary, MultipartLimitError, parseDisposition, parseMultipart, type FileSink } from "@/lib/share/multipart";
import { isLinkShare, numberedName, shareLinkDescription, shareLinkTitleSuggestion, shareText, shareUrl } from "@/lib/share/service";
import { fallbackName, loadShare, MAX_PENDING_SHARES, purgeShares, shareRoot, SHARE_TTL_MS, stageShare } from "@/lib/share/staging";

const B = "----testgrenze123";

type Part = { name: string; value?: string; filename?: string; type?: string; data?: Buffer };

function body(parts: Part[], boundary = B): Buffer {
  const chunks: Buffer[] = [];
  for (const p of parts) {
    let head = `--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"`;
    if (p.filename !== undefined) head += `; filename="${p.filename}"\r\nContent-Type: ${p.type ?? "application/octet-stream"}`;
    chunks.push(Buffer.from(`${head}\r\n\r\n`), p.data ?? Buffer.from(p.value ?? ""), Buffer.from("\r\n"));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return Buffer.concat(chunks);
}

/** Als Datenstrom in kleinen, unregelmäßigen Stücken (Trenner über Stückgrenzen). */
function stream(buf: Buffer, size = 7): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream({
    pull(c) {
      if (i >= buf.length) return c.close();
      const n = size + (i % 5);
      c.enqueue(new Uint8Array(buf.subarray(i, i + n)));
      i += n;
    },
  });
}

const LIMITS = { maxTotalBytes: 1_000_000, maxFileBytes: 100_000, maxFiles: 3, maxFieldBytes: 10_000, maxFields: 5 };

function memorySinks() {
  const files: Buffer[][] = [];
  const open = async (_info: unknown, index: number): Promise<FileSink> => {
    files[index] = [];
    return {
      write: async (c) => void files[index].push(Buffer.from(c)),
      close: async () => undefined,
    };
  };
  return { files, open };
}

describe("multipart (Teilen-Ziel)", () => {
  it("liest die Grenze aus dem Content-Type", () => {
    expect(multipartBoundary(`multipart/form-data; boundary=${B}`)).toBe(B);
    expect(multipartBoundary('multipart/form-data; charset=utf-8; boundary="a b"')).toBe("a b");
    expect(multipartBoundary("application/json")).toBeNull();
    expect(multipartBoundary("multipart/form-data")).toBeNull();
    expect(multipartBoundary(`multipart/form-data; boundary=${"x".repeat(71)}`)).toBeNull();
  });

  it("zerlegt Felder und Dateien auch über Stückgrenzen hinweg", async () => {
    const png = Buffer.from(Array.from({ length: 3000 }, (_, i) => i % 256));
    const raw = body([
      { name: "title", value: "Ein Titel" },
      { name: "text", value: "Grüße\r\nmit Zeilen" },
      { name: "url", value: "https://example.test/a" },
      { name: "dateien", filename: "foto.png", type: "image/png", data: png },
      // Inhalt enthält fast den Trenner
      { name: "dateien", filename: "b.txt", type: "text/plain", data: Buffer.from(`x\r\n--${B.slice(0, -1)}y`) },
    ]);
    const { files, open } = memorySinks();
    const r = await parseMultipart(stream(raw), B, LIMITS, open);
    expect(r.fields).toEqual([
      { name: "title", value: "Ein Titel" },
      { name: "text", value: "Grüße\r\nmit Zeilen" },
      { name: "url", value: "https://example.test/a" },
    ]);
    expect(r.files.map((f) => [f.filename, f.mimeType, f.size])).toEqual([
      ["foto.png", "image/png", 3000],
      ["b.txt", "text/plain", B.length + 5],
    ]);
    expect(Buffer.concat(files[0]).equals(png)).toBe(true);
    expect(Buffer.concat(files[1]).toString()).toBe(`x\r\n--${B.slice(0, -1)}y`);
  });

  it("überspringt leere Dateifelder", async () => {
    const { open } = memorySinks();
    const r = await parseMultipart(stream(body([{ name: "dateien", filename: "", data: Buffer.alloc(0) }, { name: "text", value: "a" }])), B, LIMITS, open);
    expect(r.files).toEqual([]);
    expect(r.fields).toEqual([{ name: "text", value: "a" }]);
  });

  it("bricht bei zu großen Dateien, zu vielen Dateien und zu großem Rumpf ab", async () => {
    const { open } = memorySinks();
    await expect(parseMultipart(stream(body([{ name: "d", filename: "a", data: Buffer.alloc(100_001) }]), 4096), B, LIMITS, open)).rejects.toBeInstanceOf(
      MultipartLimitError,
    );
    const many = body(Array.from({ length: 4 }, (_, i) => ({ name: "d", filename: `f${i}`, data: Buffer.from("x") })));
    await expect(parseMultipart(stream(many), B, LIMITS, open)).rejects.toBeInstanceOf(MultipartLimitError);
    await expect(parseMultipart(stream(body([{ name: "text", value: "y".repeat(10_001) }]), 512), B, LIMITS, open)).rejects.toBeInstanceOf(MultipartLimitError);
    await expect(
      parseMultipart(stream(body([{ name: "d", filename: "a", data: Buffer.alloc(50_000) }]), 4096), B, { ...LIMITS, maxTotalBytes: 10_000 }, open),
    ).rejects.toBeInstanceOf(MultipartLimitError);
  });

  it("lehnt kaputte Formulare ab", async () => {
    const { open } = memorySinks();
    const cut = body([{ name: "text", value: "abc" }]).subarray(0, 40);
    await expect(parseMultipart(stream(cut), B, LIMITS, open)).rejects.toThrow();
    const noDisposition = Buffer.from(`--${B}\r\nContent-Type: text/plain\r\n\r\nx\r\n--${B}--\r\n`);
    await expect(parseMultipart(stream(noDisposition), B, LIMITS, open)).rejects.toThrow(/Content-Disposition/);
  });

  it("Dateinamen ohne Pfade und Steuerzeichen", () => {
    expect(cleanFilename("C:\\Users\\x\\foto.jpg")).toBe("foto.jpg");
    expect(cleanFilename("../../etc/passwd")).toBe("passwd");
    expect(cleanFilename("a%22b%0Ac.txt")).toBe('a"b c.txt');
    expect(cleanFilename("x\u0000y.txt")).toBe("xy.txt");
    expect(parseDisposition(`form-data; name="dateien"; filename*=utf-8''%C3%BCber.txt`).params.filename).toBe("über.txt");
    expect(fallbackName("image/jpeg", 0)).toBe("geteilt-1.jpg");
  });
});

describe("Teilen: Text und Namen", () => {
  it("fügt Titel, Text und Link ohne Doppelungen zusammen", () => {
    expect(shareText({ title: "Artikel", text: "Lesenswert", url: "https://example.test/x" })).toBe("Artikel\n\nLesenswert\n\nhttps://example.test/x");
    expect(shareText({ title: "Artikel", text: "Artikel https://example.test/x", url: "https://example.test/x" })).toBe("Artikel https://example.test/x");
    expect(shareText({ title: "", text: "", url: "https://example.test/x" })).toBe("https://example.test/x");
    expect(shareText({ title: "", text: "", url: "" })).toBe("");
  });
  it("erkennt eine Adresse mitten im geteilten Text (Shop-Apps) und nimmt den Rest als Beschreibung", () => {
    const meta = { title: "Dieses Angebot ansehen", text: "Angebot: Hörbox Bundle, Himmelblau https://example.org/d/08aCB", url: "", files: [] };
    expect(shareUrl(meta)).toBe("https://example.org/d/08aCB");
    expect(shareLinkDescription(meta, meta.title)).toBe("Angebot: Hörbox Bundle, Himmelblau");
    // Reine Adresse: keine Beschreibung; Text gleich Titel: nicht doppelt.
    expect(shareLinkDescription({ title: "", text: "https://example.org/a" }, "")).toBe("");
    expect(shareLinkDescription({ title: "Artikel", text: "Artikel https://example.org/a" }, "Artikel")).toBe("");
    // Zwei Adressen: unklar, welche gemeint ist.
    expect(shareUrl({ text: "https://example.org/a und https://example.org/b", url: "", files: [] })).toBeNull();
  });
  it("geteilte Adresse mit kurzem Begleittext ist ein Link, langer Text oder Dateien nicht", () => {
    const file = { key: "f0", name: "a.png", mimeType: "image/png", size: 1, done: false };
    expect(isLinkShare({ title: "Reddit", text: "https://www.reddit.com/r/Kochen/s/AbCdEf1234", url: "", files: [] })).toBe(true);
    expect(isLinkShare({ title: "", text: "Schau mal! https://vm.tiktok.com/ZGeAbC123/", url: "", files: [] })).toBe(true);
    expect(isLinkShare({ title: "", text: `${"Langer eigener Text. ".repeat(40)} https://example.org/a`, url: "", files: [] })).toBe(false);
    expect(isLinkShare({ title: "", text: "", url: "https://example.org/a", files: [file] })).toBe(false);
    expect(isLinkShare({ title: "", text: "Nur ein Gedanke", url: "", files: [] })).toBe(false);
  });
  it("schlägt einen sprechenden Titel vor (App-Name zählt nicht)", () => {
    const reddit = "https://www.reddit.com/r/Kochen/comments/1abc2de/sauerteig_anf%C3%A4ngerfragen/?share_id=x&utm_source=share";
    expect(shareLinkTitleSuggestion({ title: "Reddit", text: reddit, url: "", files: [] })).toBe("reddit.com · r/Kochen · Sauerteig anfängerfragen");
    expect(shareLinkTitleSuggestion({ title: "", text: "Brot ohne Kneten https://vm.tiktok.com/ZGeAbC123/", url: "", files: [] })).toBe("Brot ohne Kneten");
    expect(shareLinkTitleSuggestion({ title: "Brotrezept", text: "", url: "https://example.org/brot", files: [] })).toBe("Brotrezept");
    expect(shareLinkTitleSuggestion({ title: "", text: "Nur Text", url: "", files: [] })).toBeNull();
  });
  it("nummeriert Dateinamen", () => {
    expect(numberedName("foto.jpg", 2)).toBe("foto (2).jpg");
    expect(numberedName("README", 3)).toBe("README (3)");
  });
});

describe("Teilen: Zwischenablage", () => {
  const owner = { userId: "nutzer1", sessionId: "sitzung1" };
  let prevDataDir: string | undefined;
  beforeAll(() => {
    prevDataDir = process.env.DATA_DIR;
    process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "teilen-"));
  });
  afterAll(() => {
    process.env.DATA_DIR = prevDataDir;
  });

  it("legt ab und gibt nur an Nutzer UND Sitzung heraus", async () => {
    const raw = body([
      { name: "text", value: "Hallo" },
      { name: "dateien", filename: "a.txt", type: "text/plain", data: Buffer.from("Inhalt") },
    ]);
    const id = await stageShare(owner, stream(raw), B);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    const meta = await loadShare(owner, id!);
    expect(meta).toMatchObject({ text: "Hallo", files: [{ key: "f0", name: "a.txt", mimeType: "text/plain", size: 6 }] });
    expect(readFileSync(path.join(shareRoot(), id!, "f0"), "utf8")).toBe("Inhalt");
    expect(await loadShare({ ...owner, sessionId: "andere" }, id!)).toBeNull();
    expect(await loadShare({ ...owner, userId: "fremd" }, id!)).toBeNull();
    expect(await loadShare(owner, "../" + id)).toBeNull();
    // abgelaufen → weg
    expect(await loadShare(owner, id!, new Date(Date.now() + SHARE_TTL_MS + 1000))).toBeNull();
    expect(readdirSync(shareRoot())).not.toContain(id);
  });

  it("legt bei leerem oder zu großem Formular nichts ab", async () => {
    const before = readdirSync(shareRoot()).length;
    expect(await stageShare(owner, stream(body([{ name: "text", value: "  " }])), B)).toBeNull();
    const big = body([{ name: "dateien", filename: "x.bin", data: Buffer.alloc(2048) }]);
    process.env.MAX_DROP_BYTES = "1000";
    try {
      await expect(stageShare(owner, stream(big, 512), B)).rejects.toBeInstanceOf(MultipartLimitError);
    } finally {
      delete process.env.MAX_DROP_BYTES;
    }
    expect(readdirSync(shareRoot()).length).toBe(before);
  });

  it("hält höchstens MAX_PENDING_SHARES offene Vorgänge je Nutzer und räumt Altes auf", async () => {
    const ids: string[] = [];
    for (let i = 0; i < MAX_PENDING_SHARES + 2; i++) ids.push((await stageShare(owner, stream(body([{ name: "text", value: `t${i}` }])), B))!);
    const left = await Promise.all(ids.map((id) => loadShare(owner, id)));
    expect(left.filter(Boolean).length).toBe(MAX_PENDING_SHARES);
    expect(left.at(-1)?.text).toBe(`t${MAX_PENDING_SHARES + 1}`);
    // liegengebliebener tmp-Ordner und Abgelaufenes
    const tmp = path.join(shareRoot(), "tmp-0123");
    (await import("node:fs")).mkdirSync(tmp);
    const old = new Date(Date.now() - SHARE_TTL_MS - 60_000);
    utimesSync(tmp, old, old);
    const removed = await purgeShares({ now: new Date(Date.now() + SHARE_TTL_MS + 1000) });
    expect(removed).toBe(MAX_PENDING_SHARES + 1);
    expect(readdirSync(shareRoot())).toEqual([]);
  });
});
