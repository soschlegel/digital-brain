/**
 * Sind die externen Programme vorhanden? Gemeinsam für die Transkription
 * (ffmpeg, whisper-cli) und die Texterkennung (tesseract, pdftoppm;
 * lib/ocr/settings.ts).
 *
 * Gesucht wird nur die Datei, gestartet wird nichts: Ein Probestart lädt das
 * Programm samt Bibliotheken von der Platte (ffmpeg: über 200 Dateien) und
 * hielt die Administration beim ersten Aufruf so lange auf. Auch er meldete nur
 * „nicht gefunden“ als fehlend, weil ein ausgelasteter Rechner sonst einen
 * Auftrag endgültig scheitern ließ (#142). Ein Programm, das da ist, aber nicht
 * läuft, meldet der eigentliche Lauf.
 */
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import path from "node:path";

import { toolBin, type ToolName } from "./tools";

type Env = Record<string, string | undefined>;

async function isExecutableFile(file: string): Promise<boolean> {
  try {
    if (!(await stat(file)).isFile()) return false;
    // `.mjs` (Schein-Programme der Tests) startet Node, das x-Recht braucht es nicht.
    await access(file, file.endsWith(".mjs") ? constants.R_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Findet `spawn` (ohne Shell) dieses Programm? Ein Pfad wird direkt geprüft,
 * ein bloßer Name in den Ordnern aus PATH. Unter Windows ergänzt `spawn` ohne
 * Endung nur .com und .exe, kein .cmd/.bat.
 */
export async function programFound(bin: string, env: Env = process.env): Promise<boolean> {
  const names = process.platform === "win32" && !path.extname(bin) ? [`${bin}.com`, `${bin}.exe`] : [bin];
  const isPath = path.basename(bin) !== bin;
  const dirs = isPath ? [""] : (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) if (await isExecutableFile(path.join(dir, name))) return true;
  }
  return false;
}

export function toolAvailable(name: ToolName, env: Env = process.env): Promise<boolean> {
  return programFound(toolBin(name, env), env);
}
