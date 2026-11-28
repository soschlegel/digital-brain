/**
 * Grenzen der Transfer-Ablage (Umgebungsvariablen, alle optional).
 *
 *   DROP_TTL_HOURS          Lebensdauer eines Eintrags (Standard 24)
 *   MAX_DROP_BYTES          größte Datei je Eintrag (Standard = MAX_UPLOAD_BYTES)
 *   MAX_DROPS_PER_USER      Einträge je Nutzer (Standard 200)
 *   MAX_DROP_TOTAL_BYTES    Summe aller Dateien je Nutzer (Standard 2 GB)
 */
import { maxUploadBytes } from "@/lib/content/storage";

function positiveNumber(raw: string | undefined): number | null {
  const v = Number(raw);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** Höchstlänge eines Text-Eintrags in Zeichen (bewusst fest: Texte sind Notizzettel, keine Dateien). */
export const MAX_DROP_TEXT_CHARS = 200_000;

export function dropTtlHours(): number {
  return positiveNumber(process.env.DROP_TTL_HOURS) ?? 24;
}

export function dropTtlMs(): number {
  return Math.round(dropTtlHours() * 3600_000);
}

export function maxDropBytes(): number {
  const v = positiveNumber(process.env.MAX_DROP_BYTES);
  return v ? Math.floor(v) : maxUploadBytes();
}

export function maxDropsPerUser(): number {
  const v = positiveNumber(process.env.MAX_DROPS_PER_USER);
  return v ? Math.floor(v) : 200;
}

export function maxDropTotalBytes(): number {
  const v = positiveNumber(process.env.MAX_DROP_TOTAL_BYTES);
  return v ? Math.floor(v) : 2 * 1024 * 1024 * 1024;
}
