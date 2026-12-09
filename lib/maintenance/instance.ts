/**
 * Zuordnung Datenordner ↔ Datenbank.
 *
 * Das Aufräumen löscht Dateien, auf die in DER Datenbank nichts mehr zeigt.
 * Zeigen zwei Instanzen mit verschiedenen Datenbanken auf dasselbe
 * DATA_DIR, hielte jede die Dateien der anderen für verwaist. Deshalb trägt
 * die Datenbank eine Kennung (InstanceSetting "instance.id") und der
 * Datenordner eine Kennungsdatei. Nur wenn beide übereinstimmen, wird
 * aufgeräumt. Fehlt die Datei, beansprucht die erste Instanz den Ordner
 * (Bestandsanlagen und neue Installationen brauchen so keinen Schritt).
 *
 * Sicherung und Wiederherstellung bringen beides gemeinsam mit (Kennung in
 * der Datenbank, Datei im Datenordner) — wer nur eins zurückspielt, sieht
 * im Worker-Log den Hinweis und kann die Datei bewusst löschen.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { Prisma } from "@/lib/generated/prisma/client";

import { dataDir } from "@/lib/data-dir";
import { prisma } from "@/lib/prisma";

export const INSTANCE_SETTING_KEY = "instance.id";
export const INSTANCE_MARKER_FILE = ".digitalbrain-instance";

const ID_RE = /^[0-9a-f-]{36}$/;

export function instanceMarkerPath(): string {
  return path.join(dataDir(), INSTANCE_MARKER_FILE);
}

/** Kennung dieser Datenbank; wird beim ersten Bedarf angelegt. */
export async function databaseInstanceId(): Promise<string> {
  const read = async () => {
    const row = await prisma.instanceSetting.findUnique({ where: { key: INSTANCE_SETTING_KEY } });
    return typeof row?.value === "string" && ID_RE.test(row.value) ? row.value : null;
  };
  const existing = await read();
  if (existing) return existing;
  try {
    await prisma.instanceSetting.create({ data: { key: INSTANCE_SETTING_KEY, value: randomUUID() } });
  } catch (err) {
    // Gleichzeitig von einem anderen Prozess angelegt — dessen Wert gilt.
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
  }
  const id = await read();
  if (!id) throw new Error(`InstanceSetting "${INSTANCE_SETTING_KEY}" hat einen ungültigen Wert.`);
  return id;
}

async function readMarker(): Promise<string | null | "invalid"> {
  try {
    const raw = await readFile(instanceMarkerPath(), "utf8");
    const id = (JSON.parse(raw) as { instanceId?: unknown }).instanceId;
    return typeof id === "string" && ID_RE.test(id) ? id : "invalid";
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    return "invalid";
  }
}

export type DataDirOwnership = { ok: true; instanceId: string; claimed: boolean } | { ok: false; reason: string };

/**
 * Prüft, ob der Datenordner zu dieser Datenbank gehört (und beansprucht ihn,
 * falls er noch keine Kennung trägt). Nur bei `ok` darf aufgeräumt werden.
 */
export async function checkDataDirOwnership(): Promise<DataDirOwnership> {
  const dbId = await databaseInstanceId();
  let marker = await readMarker();
  let claimed = false;
  if (marker === null) {
    try {
      await mkdir(dataDir(), { recursive: true });
      await writeFile(instanceMarkerPath(), `${JSON.stringify({ instanceId: dbId, createdAt: new Date().toISOString() })}\n`, { flag: "wx" });
      claimed = true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
        return { ok: false, reason: `Kennungsdatei nicht schreibbar: ${(err as Error).message}` };
      }
    }
    marker = await readMarker();
  }
  if (marker === "invalid" || marker === null) {
    return { ok: false, reason: `Kennungsdatei ${INSTANCE_MARKER_FILE} im Datenordner ist unlesbar.` };
  }
  if (marker !== dbId) {
    return {
      ok: false,
      reason:
        `Der Datenordner gehört zu einer anderen Datenbank (Kennung ${marker}, Datenbank ${dbId}). ` +
        `Aufräumen ausgesetzt. Gehören Datenordner und Datenbank wirklich zusammen, die Datei ${INSTANCE_MARKER_FILE} löschen.`,
    };
  }
  return { ok: true, instanceId: dbId, claimed };
}
