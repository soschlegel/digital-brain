/**
 * Zuweisung der LLM-Endpunkte je Ort (Projekt bzw. Topic).
 *
 * `effectiveLlm` / `effectiveLlmMany` sind die EINZIGE Stelle, die
 * entscheidet, welcher Endpunkt an einem Ort wirkt — Antworten in der Suche
 * und Zusammenfassungen im Worker fragen nur hier (Regeln in ./rules.ts).
 * Wer die Zuweisung ändern darf, entscheidet lib/access (Verwalter des
 * Ortes über die Web-Sitzung).
 */
import type { TranscriptionMode } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { canAdministrate, requireProjectManager, requireTopicManager, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

import { placeKey, resolveEffective, type AssignmentRow, type EffectiveLlm, type EndpointInfo } from "./rules";

export type Place = { projectId: string; topicId?: string | null };

const endpointSelect = { id: true, name: true, provider: true, location: true, model: true, enabled: true, supportsVision: true, supportsTranscription: true } as const;

async function endpointMap(ids: Iterable<string>, db: Db): Promise<Map<string, EndpointInfo>> {
  const list = [...new Set(ids)];
  if (list.length === 0) return new Map();
  const rows = await db.llmEndpoint.findMany({ where: { id: { in: list } }, select: endpointSelect });
  return new Map(rows.map((r) => [r.id, r]));
}

const rowOf = (r: AssignmentRow | undefined | null): AssignmentRow | null =>
  r
    ? {
        endpointId: r.endpointId,
        answers: r.answers,
        summaries: r.summaries,
        transcribe: r.transcribe,
        transcriptionMode: r.transcriptionMode,
        autoTranscribe: r.autoTranscribe,
        suggestions: r.suggestions,
        readImages: r.readImages,
      }
    : null;

/**
 * Wirksame KI-Einstellung für viele Orte auf einmal (z. B. die Treffer einer
 * Suche). Schlüssel: `placeKey(place)`. Kennt ein Topic sein Projekt nicht
 * (falsches Paar), gilt „keine KI“.
 */
export async function effectiveLlmMany(places: readonly Place[], db: Db = prisma): Promise<Map<string, EffectiveLlm>> {
  const projectIds = [...new Set(places.map((p) => p.projectId))];
  const topicIds = [...new Set(places.flatMap((p) => (p.topicId ? [p.topicId] : [])))];
  if (projectIds.length === 0) return new Map();
  const rows = await db.llmAssignment.findMany({
    where: { OR: [{ placeKey: { in: projectIds.map((id) => `project:${id}`) } }, { placeKey: { in: topicIds.map((id) => `topic:${id}`) } }] },
    select: {
      placeKey: true,
      projectId: true,
      topicId: true,
      endpointId: true,
      answers: true,
      summaries: true,
      transcribe: true,
      transcriptionMode: true,
      autoTranscribe: true,
      suggestions: true,
      readImages: true,
    },
  });
  const byKey = new Map(rows.map((r) => [r.placeKey, r]));
  const topics = topicIds.length ? await db.topic.findMany({ where: { id: { in: topicIds } }, select: { id: true, projectId: true } }) : [];
  const topicProject = new Map(topics.map((t) => [t.id, t.projectId]));
  const endpoints = await endpointMap(
    rows.flatMap((r) => (r.endpointId ? [r.endpointId] : [])),
    db,
  );
  const out = new Map<string, EffectiveLlm>();
  for (const p of places) {
    const key = placeKey(p);
    if (out.has(key)) continue;
    if (p.topicId && topicProject.get(p.topicId) !== p.projectId) {
      out.set(key, resolveEffective(null, null, endpoints));
      continue;
    }
    out.set(key, resolveEffective(rowOf(byKey.get(`project:${p.projectId}`)), p.topicId ? rowOf(byKey.get(`topic:${p.topicId}`)) : null, endpoints));
  }
  return out;
}

/** Wirksame KI-Einstellung an EINEM Ort. */
export async function effectiveLlm(place: Place, db: Db = prisma): Promise<EffectiveLlm> {
  return (await effectiveLlmMany([place], db)).get(placeKey(place))!;
}

// ---------------------------------------------------------------------------
// Einstellung je Ort (Verwalter)
// ---------------------------------------------------------------------------

export type EndpointChoice = EndpointInfo & { selectable: boolean };

export type PlaceLlmSettings = {
  kind: "project" | "topic";
  /** Eigene Zeile: null = keine (Topic erbt, Projekt = keine KI). */
  own: {
    endpointId: string | null;
    answers: boolean;
    summaries: boolean;
    transcribe: boolean;
    transcriptionMode: TranscriptionMode;
    autoTranscribe: boolean;
    suggestions: boolean;
    readImages: boolean;
  } | null;
  effective: EffectiveLlm;
  /** Nur Topic: was das Projekt vorgibt (für „vom Projekt erben“). */
  inherited: EffectiveLlm | null;
  /** Auswahl: allgemein wählbare, eingeschaltete Endpunkte (Admins: alle eingeschalteten) plus der aktuell zugewiesene. */
  choices: EndpointChoice[];
};

/** `view` (Einstellungen ansehen) bleibt im archivierten Projekt erlaubt, ändern nicht (Regel 7). */
async function requirePlaceManager(actor: Actor, place: Place, action: "change" | "view" = "change"): Promise<"project" | "topic"> {
  if (place.topicId) {
    const { topic } = await requireTopicManager(actor, place.topicId, action);
    if (topic.projectId !== place.projectId) throw new NotFoundError();
    return "topic";
  }
  await requireProjectManager(actor, place.projectId, action);
  return "project";
}

/** Einstellungen eines Ortes für die Verwaltungsseite — nur Verwalter (MANAGER, Web-Sitzung). */
export async function getPlaceLlmSettings(actor: Actor, place: Place): Promise<PlaceLlmSettings> {
  const kind = await requirePlaceManager(actor, place, "view");
  const ownRow = await prisma.llmAssignment.findUnique({ where: { placeKey: placeKey(place) } });
  const [effective, inherited] = await Promise.all([effectiveLlm(place), kind === "topic" ? effectiveLlm({ projectId: place.projectId }) : Promise.resolve(null)]);
  const admin = canAdministrate(actor);
  const rows = await prisma.llmEndpoint.findMany({
    where: { OR: [{ enabled: true, ...(admin ? {} : { selectable: true }) }, ...(ownRow?.endpointId ? [{ id: ownRow.endpointId }] : [])] },
    select: { ...endpointSelect, selectable: true },
    orderBy: { name: "asc" },
  });
  return {
    kind,
    own: ownRow
      ? {
          endpointId: ownRow.endpointId,
          answers: ownRow.answers,
          summaries: ownRow.summaries,
          transcribe: ownRow.transcribe,
          transcriptionMode: ownRow.transcriptionMode,
          autoTranscribe: ownRow.autoTranscribe,
          suggestions: ownRow.suggestions,
          readImages: ownRow.readImages,
        }
      : null,
    effective,
    inherited,
    choices: rows,
  };
}

export const placeLlmInput = z.object({
  /** "inherit" (nur Topic: eigene Zeile entfernen), "none" oder eine Endpunkt-Id. */
  mode: z.string().trim().min(1, "Bitte eine Auswahl treffen.").max(100),
  answers: z.boolean(),
  summaries: z.boolean(),
  /** Transkription über den Endpunkt (nur wirksam, wenn er die Fähigkeit hat). */
  transcribe: z.boolean().default(false),
  /** Weg der Transkription und Automatik — gelten auch ohne Endpunkt (Weg über den Server). */
  transcriptionMode: z.enum(["ENDPOINT_THEN_LOCAL", "ENDPOINT_ONLY", "LOCAL_ONLY"]).default("ENDPOINT_THEN_LOCAL"),
  autoTranscribe: z.boolean().default(false),
  /** Stufe 2: Termine und Aufgaben vorschlagen; Scans und Fotos lesen (nur wirksam mit Fähigkeit „Bild“). */
  suggestions: z.boolean().default(false),
  readImages: z.boolean().default(false),
});

/**
 * Setzt die KI-Einstellung eines Ortes. Nur Verwalter des Ortes über die
 * Web-Sitzung; der Endpunkt muss eingeschaltet und allgemein wählbar sein
 * (Admins dürfen jeden eingeschalteten wählen). Liefert, ob nun eine
 * Zusammenfassung im Hintergrund möglich ist (dann stellt der Aufrufer den
 * Nachzieh-Lauf ein).
 */
export async function setPlaceLlm(
  actor: Actor,
  place: Place,
  raw: z.input<typeof placeLlmInput>,
): Promise<{ summariesActive: boolean; suggestionsActive: boolean; readImagesActive: boolean; autoTranscribe: boolean }> {
  const input = placeLlmInput.parse(raw);
  const kind = await requirePlaceManager(actor, place);
  const key = placeKey(place);
  if (input.mode === "inherit" && kind !== "topic") throw new ValidationError("Nur ein Topic kann die Einstellung des Projekts erben.");
  let endpointId: string | null = null;
  if (input.mode !== "inherit" && input.mode !== "none") {
    const ep = await prisma.llmEndpoint.findUnique({ where: { id: input.mode } });
    const current = await prisma.llmAssignment.findUnique({ where: { placeKey: key }, select: { endpointId: true } });
    // Unbekannt, ausgeschaltet oder nicht freigegeben: gleiche Meldung (kein Ausforschen).
    const allowed = ep && ep.enabled && (ep.selectable || canAdministrate(actor) || current?.endpointId === ep.id);
    if (!allowed) throw new ValidationError("Dieser KI-Endpunkt steht nicht zur Auswahl.");
    endpointId = ep.id;
  }
  await prisma.$transaction(async (tx) => {
    if (input.mode === "inherit") {
      await tx.llmAssignment.deleteMany({ where: { placeKey: key } });
    } else {
      const data = {
        endpointId,
        answers: endpointId ? input.answers : false,
        summaries: endpointId ? input.summaries : false,
        transcribe: endpointId ? input.transcribe : false,
        suggestions: endpointId ? input.suggestions : false,
        readImages: endpointId ? input.readImages : false,
        transcriptionMode: input.transcriptionMode,
        autoTranscribe: input.autoTranscribe,
        updatedById: actor.userId,
      };
      await tx.llmAssignment.upsert({
        where: { placeKey: key },
        create: { placeKey: key, projectId: place.projectId, topicId: place.topicId ?? null, ...data },
        update: data,
      });
    }
    await audit(
      {
        actor,
        action: "llm.assignment",
        entityType: place.topicId ? "Topic" : "Project",
        entityId: place.topicId ?? place.projectId,
        projectId: place.projectId,
        topicId: place.topicId ?? null,
        details: {
          mode: input.mode === "inherit" || input.mode === "none" ? input.mode : "endpoint",
          endpointId,
          answers: input.answers,
          summaries: input.summaries,
          transcribe: input.transcribe,
          transcriptionMode: input.transcriptionMode,
          autoTranscribe: input.autoTranscribe,
          suggestions: input.suggestions,
          readImages: input.readImages,
        },
      },
      tx,
    );
  });
  const eff = await effectiveLlm(place);
  return {
    summariesActive: Boolean(eff.endpoint && eff.features.summaries),
    suggestionsActive: Boolean(eff.endpoint && eff.features.suggestions),
    readImagesActive: Boolean(eff.endpoint && eff.features.readImages),
    autoTranscribe: eff.transcription.auto,
  };
}
