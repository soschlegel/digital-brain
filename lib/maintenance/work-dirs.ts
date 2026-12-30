/**
 * Arbeitsdateien hart beendeter Läufe entfernen (Issue #189).
 *
 * Texterkennung, Bildmodell, Transkription, Sicherung nach GitHub und das
 * Laden eines Whisper-Modells räumen im `finally` selbst auf. Stirbt der
 * Worker mittendrin, bleiben Seitenbilder, Tonspuren oder Kopien privater
 * Inhalte liegen. Aufgerufen beim Start des Workers und vom Aufräumlauf.
 *
 * In Gebrauch ist ein Eintrag, solange ein Job RUNNING ist, der ihn angelegt
 * haben kann: Handler legen ihn erst nach dem Abholen des Jobs an und löschen
 * ihn, bevor der Job endet. Das gilt über Prozesse und Rechner hinweg. Deshalb
 * erst das Verzeichnis lesen, dann die Jobs. Unbekannte Namen bleiben stehen.
 */
import { lstat, readdir, rm } from "node:fs/promises";
import path from "node:path";

import { dataPath, type DataArea } from "@/lib/data-dir";
import type { JobType } from "@/lib/jobs/types";
import { prisma } from "@/lib/prisma";
import { WHISPER_MODEL_NAMES, WHISPER_MODELS } from "@/lib/transcription/models";
import { assertDataPath } from "@/lib/transcription/tools";

import { checkDataDirOwnership } from "./instance";

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";

type WorkArea = {
  area: DataArea;
  kind: "dir" | "file";
  /** Name, wie ihn der Lauf bildet → Kennung aus dem Auftrag; null: nicht von uns. */
  owner: (name: string) => string | null;
  jobTypes: JobType[];
  /** Feld der Nutzdaten mit dieser Kennung. */
  payloadKey: string;
};

const byPattern = (re: RegExp) => (name: string) => re.exec(name)?.[1] ?? null;

const AREAS: readonly WorkArea[] = [
  // lib/ocr/run.ts, lib/llm/vision.ts
  { area: "texterkennung", kind: "dir", owner: byPattern(new RegExp(`^([a-z0-9]+)(?:-ki)?-${UUID}$`)), jobTypes: ["ocr.run", "llm.vision"], payloadKey: "fileId" },
  // lib/transcription/run.ts
  { area: "transkription", kind: "dir", owner: byPattern(/^([a-z0-9]+)-[0-9a-f]{8}$/), jobTypes: ["transcription.run"], payloadKey: "transcriptId" },
  // lib/github-backup/run.ts (`backupWorkDir`)
  { area: "github-sicherung", kind: "dir", owner: byPattern(/^(c[a-z0-9]{20,40})$/), jobTypes: ["github.backup"], payloadKey: "targetId" },
  // lib/transcription/models.ts; fertige Modelle heißen ohne Punkt am Anfang.
  {
    area: "models",
    kind: "file",
    owner: (name) => WHISPER_MODEL_NAMES.find((m) => name.startsWith(`.${WHISPER_MODELS[m].file}.`) && /\.[0-9a-f]{12}\.tmp$/.test(name)) ?? null,
    jobTypes: ["transcription.model.download"],
    payloadKey: "model",
  },
];

/** Entfernt verwaiste Arbeitsdateien; nur aufrufen, wenn der Datenordner zu dieser Datenbank gehört. */
export async function removeOrphanWorkDirs(log: (msg: string) => void = () => undefined): Promise<number> {
  const started = Date.now();
  let removed = 0;
  for (const a of AREAS) {
    const root = dataPath(a.area);
    const names = await readdir(root).catch(() => [] as string[]);
    const candidates = names.flatMap((name) => {
      const owner = a.owner(name);
      return owner === null ? [] : [{ name, owner }];
    });
    if (candidates.length === 0) continue;
    const running = await prisma.job.findMany({ where: { type: { in: a.jobTypes }, status: "RUNNING" }, select: { payload: true } });
    const inUse = new Set(running.map((j) => (j.payload as Record<string, unknown> | null)?.[a.payloadKey]));
    for (const { name, owner } of candidates) {
      if (inUse.has(owner)) continue;
      const p = assertDataPath(path.join(root, name), root);
      // lstat: einem Link nie folgen.
      const s = await lstat(p).catch(() => null);
      if (!s || !(a.kind === "dir" ? s.isDirectory() : s.isFile())) continue;
      // Der Ordner der GitHub-Sicherung heißt bei jedem Lauf gleich: Eben erst angelegt, gehört er einem Lauf, der nach der Abfrage begann.
      if (s.mtimeMs >= started) continue;
      try {
        await rm(p, { recursive: true, force: true });
        removed++;
      } catch (err) {
        log(`Arbeitsdatei ${a.area}/${name} nicht löschbar: ${String(err)}`);
      }
    }
  }
  return removed;
}

/** Beim Start des Workers, nach `requeueOwnOrphans` (sonst gälten die Reste des Vorgängers noch als in Gebrauch). */
export async function cleanupWorkDirsAtStart(log: (msg: string) => void): Promise<number> {
  const owner = await checkDataDirOwnership();
  if (!owner.ok) {
    log(owner.reason);
    return 0;
  }
  return removeOrphanWorkDirs(log);
}
