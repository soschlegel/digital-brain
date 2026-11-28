/**
 * Größengrenzen des MCP-Zugangs — gemeinsam für den HTTP-Handler
 * (Anfragegröße) und die Datei-Werkzeuge (Inhalt eines Uploads).
 */
import { maxUploadBytes } from "@/lib/content/storage";

/** Anfragekörper ohne Schreibrecht (und vor der Prüfung des Keys). */
export const MCP_MAX_BODY_BYTES = 1024 * 1024;

/** Standardgrenze für Uploads über MCP (Inhalt nach dem Dekodieren). */
const DEFAULT_MCP_UPLOAD_BYTES = 10 * 1024 * 1024;

/**
 * Größter Dateiinhalt, den `upload_file`/`replace_file` annehmen:
 * `MCP_MAX_UPLOAD_BYTES` (Standard 10 MB), höchstens `MAX_UPLOAD_BYTES`.
 * Base64 im JSON macht daraus rund 4/3 — Uploads über MCP sind für Texte
 * und kleinere Dateien gedacht, große Dateien gehören in die Oberfläche.
 */
export function mcpUploadLimit(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.MCP_MAX_UPLOAD_BYTES);
  const wanted = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_MCP_UPLOAD_BYTES;
  return Math.min(wanted, maxUploadBytes());
}

/**
 * Anfragegrenze für Keys mit Schreibrecht: ein Upload als Base64 (4/3)
 * plus Rest der Anfrage. Gilt erst NACH der Prüfung des Keys.
 */
export function mcpWriteBodyLimit(env: NodeJS.ProcessEnv = process.env): number {
  return Math.ceil(mcpUploadLimit(env) / 3) * 4 + MCP_MAX_BODY_BYTES;
}
