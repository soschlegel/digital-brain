/**
 * Schnelleingang: fester Eingang je Person (docs/komponenten/schnelleingang.md).
 *
 * Ein Ort (Projekt oder Topic), in den Schnelleingabe, Teilen und
 * Sprachnotizen ohne Rückfrage schreiben. Gespeichert in `UserPreference`
 * (zwei Spalten ohne Fremdschlüssel). Ob der Ort noch gilt, entscheidet
 * ausschließlich lib/access — bei JEDEM Lesen: Recht verloren, Projekt
 * archiviert oder Ort gelöscht → „nicht verfügbar“, und alle Wege fallen auf
 * die bisherige Ortswahl zurück. Nie wird an einen anderen Ort geschrieben
 * als den eingestellten; das Schreiben selbst prüft der jeweilige Dienst
 * (createNote, createBookmark, createFile, createTask) noch einmal.
 */
import { z } from "zod";

import { requireContentRole, type Actor } from "@/lib/access";
import { AccessDeniedError, ArchivedProjectError, NotFoundError, ValidationError } from "@/lib/errors";
import { parseTargetValue, targetValue } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";
import { placeWay } from "@/lib/transcription/service";
import { setupProblem } from "@/lib/transcription/rules";

export type CaptureInbox =
  | { state: "none" }
  | {
      state: "ok";
      /** Wert im Format der Schnellnotiz (`projektId` bzw. `projektId:topicId`). */
      target: string;
      projectId: string;
      topicId: string | null;
      /** „Projekt › Topic“ bzw. „Projekt“. */
      label: string;
      projectSlug: string;
      topicSlug: string | null;
    }
  | {
      state: "unavailable";
      /** Für die Einstellungen: warum der Eingang gerade nicht greift (verrät nichts über unsichtbare Orte). */
      reason: string;
    };

const NONE: CaptureInbox = { state: "none" };

/**
 * Der wirksame Eingang des Akteurs. Prüft EDITOR am Ort über lib/access
 * (`requireContentRole`; archiviert → gesperrt, Topic muss zum Projekt
 * gehören). Wirft nie wegen eines ungültigen Orts — der Aufrufer fällt dann
 * auf die Ortswahl zurück.
 */
export async function getCaptureInbox(actor: Actor): Promise<CaptureInbox> {
  const row = await prisma.userPreference.findUnique({ where: { userId: actor.userId }, select: { captureProjectId: true, captureTopicId: true } });
  if (!row?.captureProjectId) return NONE;
  const place = { projectId: row.captureProjectId, topicId: row.captureTopicId };
  try {
    await requireContentRole(actor, place, "EDITOR");
  } catch (err) {
    if (err instanceof ArchivedProjectError) {
      return { state: "unavailable", reason: err.scope === "topic" ? "Das Topic des Eingangs ist archiviert." : "Das Projekt des Eingangs ist archiviert." };
    }
    if (err instanceof NotFoundError || err instanceof AccessDeniedError) {
      return { state: "unavailable", reason: "Den Ort gibt es nicht mehr, oder du darfst dort nicht mehr schreiben." };
    }
    throw err;
  }
  const [project, topic] = await Promise.all([
    prisma.project.findUnique({ where: { id: place.projectId }, select: { name: true, slug: true } }),
    place.topicId ? prisma.topic.findUnique({ where: { id: place.topicId }, select: { name: true, slug: true } }) : null,
  ]);
  if (!project || (place.topicId && !topic)) return { state: "unavailable", reason: "Den Ort gibt es nicht mehr, oder du darfst dort nicht mehr schreiben." };
  return {
    state: "ok",
    target: targetValue(place.projectId, place.topicId),
    projectId: place.projectId,
    topicId: place.topicId,
    label: topic ? `${project.name} › ${topic.name}` : project.name,
    projectSlug: project.slug,
    topicSlug: topic?.slug ?? null,
  };
}

const targetField = z.string().trim().max(210);

/**
 * Eingang setzen (`""` = keiner). Nur über die Web-Sitzung (persönliche
 * Einstellung, kein API-Key). Ein Ort ohne Schreibrecht ist wie unbekannt.
 */
export async function setCaptureInbox(actor: Actor, raw: unknown): Promise<CaptureInbox> {
  if (actor.kind !== "session") throw new AccessDeniedError();
  const value = targetField.parse(raw ?? "");
  if (value === "") {
    await prisma.userPreference.upsert({
      where: { userId: actor.userId },
      create: { userId: actor.userId, captureProjectId: null, captureTopicId: null },
      update: { captureProjectId: null, captureTopicId: null },
    });
    return NONE;
  }
  const place = parseTargetValue(value);
  if (!place) throw new ValidationError("Ungültiger Ort.");
  try {
    await requireContentRole(actor, place, "EDITOR");
  } catch (err) {
    if (err instanceof ArchivedProjectError) {
      throw new ValidationError(err.scope === "topic" ? "Das Topic ist archiviert — dort lässt sich nichts ablegen." : "Das Projekt ist archiviert — dort lässt sich nichts ablegen.");
    }
    if (err instanceof NotFoundError || err instanceof AccessDeniedError) throw new ValidationError("Bitte einen Ort wählen, an dem du schreiben darfst.");
    throw err;
  }
  const data = { captureProjectId: place.projectId, captureTopicId: place.topicId };
  await prisma.userPreference.upsert({ where: { userId: actor.userId }, create: { userId: actor.userId, ...data }, update: data });
  return getCaptureInbox(actor);
}

/**
 * Lässt sich am Eingang eine Sprachnotiz transkribieren? Nur, wenn am Ort
 * ein Weg eingerichtet ist (Endpunkt mit Fähigkeit bzw. Server-Weg mit
 * Modell) — genau die Prüfung, die auch „Transkribieren“ vorher macht.
 * Ein Endpunkt, der gerade nicht erreicht wird, zählt als eingerichtet
 * (der Auftrag wartet dann).
 */
export async function captureVoiceAvailable(inbox: CaptureInbox): Promise<boolean> {
  if (inbox.state !== "ok") return false;
  try {
    const way = await placeWay({ projectId: inbox.projectId, topicId: inbox.topicId });
    return setupProblem(way.mode, way.endpoint, way.local) === null;
  } catch {
    return false;
  }
}
