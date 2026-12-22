/**
 * Zwischenablage für „Teilen an Digital Brain“ (Web Share Target).
 *
 * Das Betriebssystem schickt Geteiltes als Formular-POST an
 * /api/teilen. Ein fremdes Formular könnte genau denselben POST senden —
 * deshalb wird hier NICHTS endgültig gespeichert: Der Inhalt liegt kurz
 * (SHARE_TTL_MS) unter DATA_DIR/teilen/<id>/, gebunden an Nutzer UND
 * Sitzung, bis der Nutzer auf der Seite /teilen/<id> bestätigt (normale,
 * geschützte Server Action) oder verwirft. Siehe docs/komponenten/mobil-pwa.md.
 *
 * Ordner und Dateinamen kommen nie aus Nutzereingaben: Id = 32 Hex-Zeichen
 * Zufall, Dateien heißen f0, f1, …; Name und Typ stehen nur in meta.json.
 */
import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";

import { dataPath } from "@/lib/data-dir";
import { MAX_DROP_TEXT_CHARS, maxDropBytes } from "@/lib/drops/config";

import { parseMultipart, type FileSink, type MultipartLimits } from "./multipart";

/** Wie lange Geteiltes auf die Bestätigung wartet. */
export const SHARE_TTL_MS = 30 * 60_000;
/** Offene Teilen-Vorgänge je Nutzer (ältere fallen weg). */
export const MAX_PENDING_SHARES = 5;
export const MAX_SHARE_FILES = 10;

/** Wer geteilt hat: Nutzer und die Sitzung, in der der POST ankam. */
export type ShareOwner = { userId: string; sessionId: string };

export type SharedFile = { key: string; name: string; mimeType: string; size: number; done?: boolean };

export type ShareMeta = {
  v: 1;
  id: string;
  userId: string;
  sessionId: string;
  createdAt: string;
  expiresAt: string;
  title: string;
  text: string;
  url: string;
  files: SharedFile[];
  /** Text schon übernommen (bei teilweisem Fehlschlag kein Doppel). */
  textDone?: boolean;
  /** Direktes Sichern in den festen Eingang ist gescheitert (Meldung für die Bestätigungsseite, lib/capture/share.ts). */
  directError?: string;
};

const ID_RE = /^[0-9a-f]{32}$/;

export function shareRoot(): string {
  return dataPath("teilen");
}

function shareDir(id: string): string {
  if (!ID_RE.test(id)) throw new Error("Ungültige Kennung.");
  return path.join(shareRoot(), id);
}

/** Grenzen des Teilen-Formulars (Dateien wie im Transfer). */
export function shareLimits(): MultipartLimits {
  const file = maxDropBytes();
  return {
    maxFileBytes: file,
    // Mehrere Dateien zusammen höchstens so viel wie eine große — plus Rahmen.
    maxTotalBytes: file + 1024 * 1024,
    maxFiles: MAX_SHARE_FILES,
    // Text in Zeichen ≤ MAX_DROP_TEXT_CHARS; UTF-8 kann bis zu 4 Bytes je Zeichen brauchen.
    maxFieldBytes: MAX_DROP_TEXT_CHARS * 4,
    maxFields: 8,
  };
}

function fileSink(file: string): Promise<FileSink> {
  return new Promise((resolve, reject) => {
    const ws: WriteStream = createWriteStream(file, { flags: "wx" });
    ws.once("error", reject);
    ws.once("open", () => {
      ws.off("error", reject);
      let failure: Error | null = null;
      ws.on("error", (e) => (failure = e));
      resolve({
        write: (chunk) =>
          new Promise<void>((res, rej) => {
            if (failure) return rej(failure);
            if (ws.write(chunk)) return res();
            ws.once("drain", () => (failure ? rej(failure) : res()));
          }),
        close: () => new Promise<void>((res, rej) => ws.end((e?: Error | null) => (e || failure ? rej(e ?? failure) : res()))),
      });
    });
  });
}

const EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/heic": ".heic",
  "application/pdf": ".pdf",
  "text/plain": ".txt",
  "video/mp4": ".mp4",
};

/** Manche Apps teilen Dateien ohne Namen. */
export function fallbackName(mimeType: string, index: number): string {
  return `geteilt-${index + 1}${EXT[mimeType] ?? ""}`;
}

/** Text auf die Länge eines Transfer-Texts begrenzen (Feldgrenze ist in Bytes). */
function clip(v: string): string {
  return v.replace(/\r\n?/g, "\n").slice(0, MAX_DROP_TEXT_CHARS);
}

/**
 * Liest das geteilte Formular gestreamt ein und legt es ab. Liefert die
 * Kennung oder null, wenn nichts geteilt wurde. Wirft MultipartLimitError
 * (zu groß) bzw. ValidationError (kaputtes Formular); dann bleibt nichts liegen.
 */
export async function stageShare(owner: ShareOwner, body: ReadableStream<Uint8Array>, boundary: string, now = new Date()): Promise<string | null> {
  await purgeShares({ now, owner });
  const id = randomBytes(16).toString("hex");
  const tmp = path.join(shareRoot(), `tmp-${id}`);
  await mkdir(tmp, { recursive: true });
  try {
    const parsed = await parseMultipart(body, boundary, shareLimits(), (_info, index) => fileSink(path.join(tmp, `f${index}`)));
    const field = (name: string) => clip(parsed.fields.find((f) => f.name === name)?.value ?? "").trim();
    const files = parsed.files
      .map((f, i) => ({ key: `f${i}`, name: f.filename || fallbackName(f.mimeType, i), mimeType: f.mimeType, size: f.size }))
      .filter((f) => f.size > 0);
    const meta: ShareMeta = {
      v: 1,
      id,
      userId: owner.userId,
      sessionId: owner.sessionId,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + SHARE_TTL_MS).toISOString(),
      title: field("title").slice(0, 500),
      text: field("text"),
      url: field("url").slice(0, 4000),
      files,
    };
    if (!meta.title && !meta.text && !meta.url && files.length === 0) {
      await rm(tmp, { recursive: true, force: true });
      return null;
    }
    await writeFile(path.join(tmp, "meta.json"), JSON.stringify(meta), { flag: "wx" });
    await rename(tmp, shareDir(id));
    return id;
  } catch (err) {
    await rm(tmp, { recursive: true, force: true });
    throw err;
  }
}

async function readMeta(id: string): Promise<ShareMeta | null> {
  try {
    const meta = JSON.parse(await readFile(path.join(shareDir(id), "meta.json"), "utf8")) as ShareMeta;
    return meta?.v === 1 && meta.id === id ? meta : null;
  } catch {
    return null;
  }
}

/**
 * Geteiltes für genau diesen Nutzer in genau dieser Sitzung; sonst null
 * (fremd, andere Sitzung, abgelaufen, unbekannt — alles sieht gleich aus).
 */
export async function loadShare(owner: ShareOwner, id: string, now = new Date()): Promise<ShareMeta | null> {
  if (!ID_RE.test(id)) return null;
  const meta = await readMeta(id);
  if (!meta || meta.userId !== owner.userId || meta.sessionId !== owner.sessionId) return null;
  if (new Date(meta.expiresAt).getTime() <= now.getTime()) {
    await deleteShare(id);
    return null;
  }
  return meta;
}

/** Fortschritt merken (Teile, die schon übernommen sind). */
export async function saveShareMeta(meta: ShareMeta): Promise<void> {
  const file = path.join(shareDir(meta.id), "meta.json");
  await writeFile(`${file}.neu`, JSON.stringify(meta));
  await rename(`${file}.neu`, file);
}

export function openSharedFile(meta: ShareMeta, file: SharedFile): Readable {
  if (!meta.files.includes(file) || !/^f\d{1,2}$/.test(file.key)) throw new Error("Unbekannte Datei.");
  return createReadStream(path.join(shareDir(meta.id), file.key));
}

export async function deleteShare(id: string): Promise<void> {
  if (!ID_RE.test(id)) return;
  await rm(shareDir(id), { recursive: true, force: true });
}

/**
 * Räumt auf: Abgelaufenes (alle Nutzer), liegengebliebene tmp-Ordner und —
 * mit `owner` — alles über MAX_PENDING_SHARES - 1 hinaus von diesem Nutzer
 * (Platz für den neuen Vorgang). Liefert die Zahl der entfernten Vorgänge.
 */
export async function purgeShares(opts: { now?: Date; owner?: ShareOwner } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  let entries: string[];
  try {
    entries = await readdir(shareRoot());
  } catch {
    return 0;
  }
  let removed = 0;
  const mine: ShareMeta[] = [];
  for (const name of entries) {
    const full = path.join(shareRoot(), name);
    if (name.startsWith("tmp-")) {
      // Läuft gerade ein Upload, frischt er die Änderungszeit nicht auf —
      // deshalb großzügig: erst nach der vollen Frist.
      const s = await stat(full).catch(() => null);
      if (s && now.getTime() - s.mtimeMs > SHARE_TTL_MS) {
        await rm(full, { recursive: true, force: true });
        removed++;
      }
      continue;
    }
    if (!ID_RE.test(name)) continue;
    const meta = await readMeta(name);
    if (!meta || new Date(meta.expiresAt).getTime() <= now.getTime()) {
      // Ohne lesbare meta.json: nur nach der Frist (Ordner könnte gerade entstehen).
      const s = meta ? null : await stat(full).catch(() => null);
      if (meta || (s && now.getTime() - s.mtimeMs > SHARE_TTL_MS)) {
        await rm(full, { recursive: true, force: true });
        removed++;
      }
      continue;
    }
    if (opts.owner && meta.userId === opts.owner.userId) mine.push(meta);
  }
  if (opts.owner && mine.length >= MAX_PENDING_SHARES) {
    mine.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const m of mine.slice(0, mine.length - (MAX_PENDING_SHARES - 1))) {
      await deleteShare(m.id);
      removed++;
    }
  }
  return removed;
}
