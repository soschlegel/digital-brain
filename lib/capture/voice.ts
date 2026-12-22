/**
 * Sprachnotiz aus der Schnelleingabe (docs/komponenten/schnelleingang.md).
 *
 * Kein eigener Transkriptionsweg: Die Aufnahme kommt über den normalen
 * Datei-Upload als Audiodatei an den Ort, `requestTranscription` stößt die
 * VORHANDENE Transkription an (Rechte, Anfragegrenze, Weg am Ort, Job auf
 * der eigenen Bahn). Dazu kommt nur ein kleiner Folge-Job
 * `capture.voicenote`: Er wartet, bis das Transkript fertig ist, und legt
 * dann im Namen der Person eine Notiz am Ort der Datei an (createNote →
 * lib/access). Der Transkriptionslauf weckt ihn beim Fertigwerden
 * (`wakeVoiceNote`); bis dahin stellt er sich selbst zurück, ohne Versuche
 * zu verbrauchen.
 */
import { z } from "zod";

import { backgroundActorOf, type Actor } from "@/lib/access";
import { createNote } from "@/lib/content/notes";
import { referenceMarkdown } from "@/lib/content/reference-parse";
import { getFile } from "@/lib/content/files";
import { ValidationError } from "@/lib/errors";
import { enqueue, JobDeferredError } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";
import { paragraphsOf } from "@/lib/transcription/format";
import { segmentsFromJson } from "@/lib/transcription/parse";
import { isMediaFile, originLine, requestTranscription } from "@/lib/transcription/service";

import { wofuerField, wofuerLine } from "./service";
import { voiceNoteKey } from "./voice-wake";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Nach der Transkription einer Sprachnotiz die Notiz anlegen (lib/capture/voice.ts). */
    "capture.voicenote": { fileId: string; version: number; userId: string; wofuer: string; requestedAt: string };
  }
}

/** Ein Transkript braucht so lange höchstens; danach gibt der Folge-Job auf. */
const GIVE_UP_MS = 48 * 3600_000;
/** Rückfall-Abstand, falls das Wecken ausbleibt (z. B. Worker neu gestartet). */
const RECHECK_MS = 60_000;

const startInput = z.object({ fileId: z.string().min(1).max(100), wofuer: wofuerField });

/**
 * Nach dem Hochladen der Aufnahme: Transkription anstoßen (EDITOR am Ort,
 * Weg eingerichtet — sonst Fehlermeldung, die Datei bleibt) und den
 * Folge-Job einreihen. Nur für Audio, nur eigene, frische Aufnahmen.
 */
export async function startVoiceNote(actor: Actor, raw: unknown): Promise<{ fileId: string; already: boolean }> {
  const input = startInput.parse(raw);
  const file = await getFile(actor, input.fileId);
  if (!isMediaFile(file.name, file.mimeType)) throw new ValidationError("Das ist keine Aufnahme.");
  const row = await prisma.fileEntry.findUnique({ where: { id: file.id }, select: { createdById: true, version: true } });
  if (!row || row.createdById !== actor.userId) throw new ValidationError("Das ist keine eigene Aufnahme.");
  const r = await requestTranscription(actor, file.id);
  await enqueue(
    "capture.voicenote",
    { fileId: file.id, version: row.version, userId: actor.userId, wofuer: input.wofuer, requestedAt: new Date().toISOString() },
    { dedupeKey: voiceNoteKey(file.id, row.version), maxAttempts: 3 },
  );
  return { fileId: file.id, already: r.already };
}

/** Titel aus den ersten Worten (höchstens 60 Zeichen, an einer Wortgrenze). */
export function voiceTitle(text: string, fallback: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (!line) return fallback;
  if (line.length <= 60) return line;
  const cut = line.slice(0, 60);
  const space = cut.lastIndexOf(" ");
  return `${(space > 20 ? cut.slice(0, space) : cut).replace(/[,;:.\s]+$/, "")}…`;
}

/** Markdown-Sonderzeichen im Transkript entschärfen (wie „Als Notiz übernehmen“). */
function escapeMd(s: string): string {
  return s.replace(/([\\`*_[\]<>#])/g, "\\$1");
}

export function voiceNoteMarkdown(opts: { wofuer: string; paragraphs: string[]; sourceLink: string; origin: string | null; problem: string | null }): string {
  const parts: string[] = [];
  if (opts.wofuer) parts.push(wofuerLine(opts.wofuer));
  if (opts.problem) parts.push(`_${escapeMd(opts.problem)}_`);
  for (const p of opts.paragraphs) parts.push(escapeMd(p));
  parts.push(`_Sprachnotiz: ${opts.sourceLink}${opts.origin ? ` · ${escapeMd(opts.origin)}` : ""}_`);
  return parts.join("\n\n") + "\n";
}

export type VoiceNoteOutcome = "created" | "gone" | "canceled" | "timeout" | "denied";

/** Folge-Job: Transkript fertig → Notiz; noch in Arbeit → später wieder. */
export async function runVoiceNoteJob(payload: { fileId: string; version: number; userId: string; wofuer: string; requestedAt: string }, now = new Date()): Promise<VoiceNoteOutcome> {
  const file = await prisma.fileEntry.findUnique({ where: { id: payload.fileId } });
  if (!file) return "gone";
  const fv = await prisma.fileVersion.findUnique({ where: { fileId_version: { fileId: file.id, version: payload.version } }, select: { id: true } });
  const t = fv ? await prisma.transcript.findUnique({ where: { fileVersionId: fv.id } }) : null;
  const age = now.getTime() - new Date(payload.requestedAt).getTime();
  if (!t) return age > GIVE_UP_MS ? "timeout" : "gone";
  if (t.state === "CANCELED") return "canceled";
  if (t.state === "QUEUED" || t.state === "RUNNING" || t.state === "WAITING") {
    if (age > GIVE_UP_MS) return "timeout";
    throw new JobDeferredError(new Date(now.getTime() + RECHECK_MS), "Sprachnotiz wartet auf das Transkript");
  }
  const actor = await backgroundActorOf(payload.userId);
  if (!actor) return "denied";
  const segments = t.state === "DONE" ? segmentsFromJson(t.segments) : [];
  const paragraphs = paragraphsOf(segments).map((p) => p.text);
  const when = t.requestedAt.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
  const fallback = `Sprachnotiz ${when}`;
  const problem =
    paragraphs.length > 0
      ? null
      : t.state === "DONE"
        ? "In der Aufnahme wurde keine Sprache erkannt."
        : `Die Aufnahme ließ sich nicht in Text umwandeln: ${t.error ?? "unbekannter Fehler"}`;
  // Herkunft ohne Datum: Ein Datum im Text gälte in der Notiz sonst als erkannter Termin.
  const content = voiceNoteMarkdown({
    wofuer: wofuerField.parse(payload.wofuer ?? ""),
    paragraphs,
    // Linktext ohne den Dateinamen: Der trägt Datum und Uhrzeit der Aufnahme, und die
    // Datumserkennung schlug daraus an jeder Sprachnotiz einen Termin vor.
    sourceLink: referenceMarkdown({ type: "FILE", id: file.id, title: "Aufnahme" }),
    origin: t.state === "DONE" && paragraphs.length > 0 ? originLine({ origin: t.origin, endpointName: t.endpointName, model: t.model, finishedAt: null, version: t.version }) : null,
    problem,
  });
  try {
    await createNote(actor, { projectId: file.projectId, topicId: file.topicId, title: voiceTitle(paragraphs.join(" "), fallback).slice(0, 200), content });
  } catch (err) {
    // Recht verloren oder Projekt archiviert: keine Notiz, die Aufnahme bleibt als Datei.
    console.error("[sprachnotiz] Notiz nicht angelegt:", err instanceof Error ? err.message : err);
    return "denied";
  }
  return "created";
}
