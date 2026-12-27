/**
 * Instanzweite Einstellung „Transkription auf diesem Server“
 * (InstanceSetting `transcription.local`, Standard AUS) und der Zustand der
 * Modelle (`transcription.model.<name>`).
 *
 * Nur Admins über die Web-Sitzung (wie die übrigen Schalter der
 * Administration), mit AuditLog. Der Modellabruf läuft nur auf
 * ausdrückliche Admin-Aktion als Job im Worker.
 */
import { z } from "zod";

import { canAdministrate, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { enqueue } from "@/lib/jobs/queue";
import { prisma, type Db } from "@/lib/prisma";

import { toolAvailable } from "./availability";
import { isModelName, modelPresent, removeModel, WHISPER_MODEL_NAMES, WHISPER_MODELS, type WhisperModelName } from "./models";
import { isLanguage, LANGUAGES, type TranscriptionLanguage } from "./tools";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Whisper-Modell laden und prüfen (lib/transcription/models.ts). */
    "transcription.model.download": { model: WhisperModelName };
  }
}

export const LOCAL_KEY = "transcription.local";

export type LocalSettings = { enabled: boolean; model: WhisperModelName; language: TranscriptionLanguage };

const DEFAULTS: LocalSettings = { enabled: false, model: "base", language: "de" };

function requireAdminSession(actor: Actor): void {
  if (actor.kind !== "session" || !canAdministrate(actor)) throw new AccessDeniedError();
}

export async function getLocalSettings(db: Db = prisma): Promise<LocalSettings> {
  const row = await db.instanceSetting.findUnique({ where: { key: LOCAL_KEY } });
  const v = (row?.value && typeof row.value === "object" && !Array.isArray(row.value) ? row.value : {}) as Record<string, unknown>;
  return {
    enabled: v.enabled === true,
    model: isModelName(v.model) ? v.model : DEFAULTS.model,
    language: isLanguage(v.language) ? v.language : DEFAULTS.language,
  };
}

export const localSettingsInput = z.object({
  enabled: z.boolean(),
  model: z.enum(WHISPER_MODEL_NAMES, { error: "Modellgröße wählen." }),
  language: z.enum(LANGUAGES, { error: "Sprache wählen." }),
});

/** Ändert nur, was übergeben wird: Der Schalter und das Formular (Modell, Sprache) speichern getrennt. */
export async function setLocalSettings(actor: Actor, raw: Partial<z.input<typeof localSettingsInput>>): Promise<LocalSettings> {
  requireAdminSession(actor);
  const patch = localSettingsInput.partial().parse(raw);
  return prisma.$transaction(async (tx) => {
    const input: LocalSettings = { ...(await getLocalSettings(tx)), ...patch };
    await tx.instanceSetting.upsert({ where: { key: LOCAL_KEY }, create: { key: LOCAL_KEY, value: input }, update: { value: input } });
    await audit({ actor, action: "settings.transcription", entityType: "InstanceSetting", entityId: LOCAL_KEY, details: input }, tx);
    return input;
  });
}

// ---------------------------------------------------------------------------
// Modelle
// ---------------------------------------------------------------------------

export type ModelState = { state: "downloading" | "ready" | "failed"; bytes: number; total: number; error: string | null; at: string };

const modelKey = (name: WhisperModelName) => `transcription.model.${name}`;

export async function getModelState(name: WhisperModelName): Promise<ModelState | null> {
  const row = await prisma.instanceSetting.findUnique({ where: { key: modelKey(name) } });
  if (!row?.value || typeof row.value !== "object") return null;
  return row.value as unknown as ModelState;
}

export async function writeModelState(name: WhisperModelName, state: Omit<ModelState, "at">): Promise<void> {
  const value = { ...state, at: new Date().toISOString() };
  await prisma.instanceSetting.upsert({ where: { key: modelKey(name) }, create: { key: modelKey(name), value }, update: { value } });
}

/** „Modell laden“ (Admin): Job einstellen. Ein laufender Abruf desselben Modells wird nicht verdoppelt. */
export async function requestModelDownload(actor: Actor, name: string): Promise<void> {
  requireAdminSession(actor);
  if (!isModelName(name)) throw new ValidationError("Unbekanntes Modell.");
  await writeModelState(name, { state: "downloading", bytes: 0, total: WHISPER_MODELS[name].bytes, error: null });
  await enqueue("transcription.model.download", { model: name }, { dedupeKey: `transcription.model:${name}`, maxAttempts: 1 });
  await audit({ actor, action: "transcription.model.download", entityType: "InstanceSetting", entityId: modelKey(name), details: { model: name } });
}

/** Modelldatei löschen (Admin), z. B. um Platz zu sparen. */
export async function deleteModel(actor: Actor, name: string): Promise<void> {
  requireAdminSession(actor);
  if (!isModelName(name)) throw new ValidationError("Unbekanntes Modell.");
  await removeModel(name);
  await prisma.instanceSetting.deleteMany({ where: { key: modelKey(name) } });
  await audit({ actor, action: "transcription.model.delete", entityType: "InstanceSetting", entityId: modelKey(name), details: { model: name } });
}

// ---------------------------------------------------------------------------
// Zustand des lokalen Wegs
// ---------------------------------------------------------------------------

export type LocalStatus = LocalSettings & {
  ffmpeg: boolean;
  whisper: boolean;
  modelReady: boolean;
  /** Alles da und eingeschaltet. */
  ready: boolean;
  /** Was fehlt (für Knopf und Administration). */
  reason: string | null;
};

export async function localStatus(): Promise<LocalStatus> {
  const s = await getLocalSettings();
  const [ffmpeg, whisper, modelReady] = await Promise.all([toolAvailable("ffmpeg"), toolAvailable("whisper"), modelPresent(s.model)]);
  let reason: string | null = null;
  if (!s.enabled) reason = "Transkription auf diesem Server ist ausgeschaltet (Administration).";
  else if (!whisper) reason = "whisper.cpp ist auf diesem Server nicht verfügbar (WHISPER_CPP_BIN).";
  else if (!ffmpeg) reason = "ffmpeg ist auf diesem Server nicht verfügbar (FFMPEG_BIN).";
  else if (!modelReady) reason = `Das Modell „${s.model}“ ist noch nicht geladen (Administration).`;
  return { ...s, ffmpeg, whisper, modelReady, ready: reason === null, reason };
}

/** Für die Administration: alle Modelle mit Zustand. */
export async function modelOverview(): Promise<Array<{ name: WhisperModelName; present: boolean; state: ModelState | null }>> {
  return Promise.all(WHISPER_MODEL_NAMES.map(async (name) => ({ name, present: await modelPresent(name), state: await getModelState(name) })));
}

/** Für die Datenschutzerklärung: Endpunkte mit Transkription nach Art (ohne Namen), Server-Weg an? */
export async function transcriptionLegalState(): Promise<{ local: boolean; external: boolean; server: boolean }> {
  const [rows, s] = await Promise.all([
    prisma.llmEndpoint.groupBy({ by: ["location"], where: { enabled: true, supportsTranscription: true, provider: "OPENAI_COMPATIBLE" } }),
    getLocalSettings(),
  ]);
  return { local: rows.some((r) => r.location === "LOCAL"), external: rows.some((r) => r.location === "EXTERNAL"), server: s.enabled };
}

export const LANGUAGE_LABEL: Record<TranscriptionLanguage, string> = {
  auto: "automatisch erkennen",
  de: "Deutsch",
  en: "Englisch",
  fr: "Französisch",
  es: "Spanisch",
  it: "Italienisch",
  nl: "Niederländisch",
  pl: "Polnisch",
  pt: "Portugiesisch",
  tr: "Türkisch",
  ru: "Russisch",
  uk: "Ukrainisch",
  sv: "Schwedisch",
  da: "Dänisch",
  no: "Norwegisch",
  fi: "Finnisch",
  cs: "Tschechisch",
};
