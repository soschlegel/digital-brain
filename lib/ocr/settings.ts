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
import { runTool, ToolError } from "@/lib/transcription/tools";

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

const availability = new Map<string, { ok: boolean; at: number }>();

/** Ist das Programm vorhanden und startbar? (`--version`/`-v`, 60 s zwischengespeichert.) */
export async function ocrToolAvailable(tool: OcrTool, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  const bin = ocrBin(tool, env);
  const cached = availability.get(bin);
  if (cached && Date.now() - cached.at < 60_000) return cached.ok;
  let ok = false;
  try {
    await runTool(bin, [tool === "tesseract" ? "--version" : "-v"], { timeoutMs: 10_000, env, maxStdout: 4096 });
    ok = true;
  } catch (err) {
    // Ältere pdftoppm-Versionen beenden `-v` mit Code ≠ 0 — gestartet ist es trotzdem.
    // Dasselbe gilt für das Zeitlimit: Mit nice 19 braucht der Start auf einem
    // ausgelasteten Rechner auch mal über 10 s (#142). „Nicht verfügbar“ ließe
    // die Erkennung des Scans aus bzw. gäbe ihn gleich an das Bildmodell.
    ok = err instanceof ToolError && (err.kind === "failed" || err.kind === "timeout");
  }
  availability.set(bin, { ok, at: Date.now() });
  return ok;
}

/** Nur für Tests. */
export function resetOcrAvailability(): void {
  availability.clear();
}

export type OcrStatus = { enabled: boolean; tesseract: boolean; pdftoppm: boolean; ready: boolean; reason: string | null };

export async function ocrStatus(): Promise<OcrStatus> {
  const [enabled, tesseract, pdftoppm] = await Promise.all([isOcrEnabled(), ocrToolAvailable("tesseract"), ocrToolAvailable("pdftoppm")]);
  let reason: string | null = null;
  if (!enabled) reason = "Die Texterkennung ist ausgeschaltet (Administration).";
  else if (!tesseract) reason = "Tesseract ist auf diesem Server nicht verfügbar (TESSERACT_BIN).";
  // Ohne pdftoppm gehen nur Bilder; das ist kein Grund, alles abzuschalten.
  return { enabled, tesseract, pdftoppm, ready: reason === null, reason };
}
