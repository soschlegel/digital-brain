/**
 * Klein und ohne weitere Abhängigkeiten, damit der Transkriptionslauf
 * (lib/transcription/run.ts) den Folge-Job einer Sprachnotiz wecken kann,
 * ohne den ganzen Schnelleingang zu laden (lib/capture/voice.ts).
 */
import { wakeIfDue } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";

export function voiceNoteKey(fileId: string, version: number): string {
  return `capture.voicenote:${fileId}:${version}`;
}

/** Transkript fertig oder gescheitert: wartenden Folge-Job sofort fällig stellen (sonst prüft er minütlich). */
export async function wakeVoiceNote(fileId: string, version: number): Promise<void> {
  const now = new Date();
  const res = await prisma.job.updateMany({ where: { dedupeKey: voiceNoteKey(fileId, version), status: "PENDING" }, data: { runAt: now } });
  await wakeIfDue("capture.voicenote", now, res.count);
}
