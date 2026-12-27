/**
 * Instanzweiter Schalter „Texterkennung für Scans und Fotos“
 * (InstanceSetting `ocr.enabled`, Standard AN — die Erkennung läuft lokal,
 * nichts verlässt den Server) und Zustand der Programme.
 *
 * Nur Admins über die Web-Sitzung schalten, mit AuditLog. Ausschalten stoppt
 * neue Läufe sofort (der Worker prüft vor jedem Lauf); schon erkannter Text
 * bleibt. Einschalten reiht den Bestand ein (lib/insights/backfill.ts).
 */
import { canAdministrate, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { AccessDeniedError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";
import { programStarts, resetToolAvailability } from "@/lib/transcription/availability";

import { ocrBin, type OcrTool } from "./config";

export const OCR_ENABLED_KEY = "ocr.enabled";

export async function isOcrEnabled(db: Db = prisma): Promise<boolean> {
  const row = await db.instanceSetting.findUnique({ where: { key: OCR_ENABLED_KEY } });
  return row?.value !== false;
}

/** Schaltet die Texterkennung; liefert, ob sich etwas geändert hat. */
export async function writeOcrEnabled(actor: Actor, enabled: boolean): Promise<boolean> {
  if (actor.kind !== "session" || !canAdministrate(actor)) throw new AccessDeniedError();
  return prisma.$transaction(async (tx) => {
    const before = await isOcrEnabled(tx);
    await tx.instanceSetting.upsert({ where: { key: OCR_ENABLED_KEY }, create: { key: OCR_ENABLED_KEY, value: enabled }, update: { value: enabled } });
    await audit({ actor, action: "settings.ocr", entityType: "InstanceSetting", entityId: OCR_ENABLED_KEY, details: { enabled } }, tx);
    return before !== enabled;
  });
}

/** Ist das Programm vorhanden und startbar? (Regeln: lib/transcription/availability.ts.) */
export function ocrToolAvailable(tool: OcrTool, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  return programStarts(ocrBin(tool, env), [tool === "tesseract" ? "--version" : "-v"], env);
}

/** Nur für Tests. */
export const resetOcrAvailability = resetToolAvailability;

export type OcrStatus = { enabled: boolean; tesseract: boolean; pdftoppm: boolean; ready: boolean; reason: string | null };

export async function ocrStatus(): Promise<OcrStatus> {
  const [enabled, tesseract, pdftoppm] = await Promise.all([isOcrEnabled(), ocrToolAvailable("tesseract"), ocrToolAvailable("pdftoppm")]);
  let reason: string | null = null;
  if (!enabled) reason = "Die Texterkennung ist ausgeschaltet (Administration).";
  else if (!tesseract) reason = "Tesseract ist auf diesem Server nicht verfügbar (TESSERACT_BIN).";
  // Ohne pdftoppm gehen nur Bilder; das ist kein Grund, alles abzuschalten.
  return { enabled, tesseract, pdftoppm, ready: reason === null, reason };
}
