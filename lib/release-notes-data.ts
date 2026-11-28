import { readFileSync } from "node:fs";
import path from "node:path";

import { parseReleaseNotes, type Release } from "./release-notes";

/**
 * Die Neuigkeiten dieser Version: `CHANGELOG.md` im Arbeitsverzeichnis der
 * App (das Dockerfile kopiert sie ins Image). Im Betrieb einmal gelesen, in
 * der Entwicklung bei jedem Aufruf. Nur für Seiten und Route-Handler.
 */
const FILE = path.join(process.cwd(), "CHANGELOG.md");

let cached: Release[] | null = null;

function load(): Release[] {
  let text = "";
  try {
    text = readFileSync(FILE, "utf8");
  } catch {
    console.warn("[neuigkeiten] CHANGELOG.md nicht gefunden:", FILE);
    return [];
  }
  const { releases, errors } = parseReleaseNotes(text);
  if (errors.length > 0) console.warn("[neuigkeiten] CHANGELOG.md:", errors.join("; "));
  return releases;
}

/** Alle Releases, neueste zuerst. */
export function releaseNotes(): Release[] {
  if (process.env.NODE_ENV !== "production") return load();
  cached ??= load();
  return cached;
}

/** Kennung des neuesten Release, null ohne Einträge. */
export function latestReleaseId(): string | null {
  return releaseNotes()[0]?.id ?? null;
}
