import { z } from "zod";

import { latestReleaseId } from "./release-notes-data";

/**
 * Laufender Stand der App (docs/komponenten/betrieb.md, „Version und Bau“).
 *
 * Nur für angemeldete Nutzer bzw. gültige API-Keys: Öffentliche Seiten,
 * die Anmeldung und `/api/health` nennen die Version bewusst nicht, damit
 * Fremde nicht ablesen können, welcher Stand läuft.
 */

/** Kennung des neuesten Eintrags in CHANGELOG.md, z. B. „2026-12-29.6“; null ohne Einträge. */
export function appVersion(): string | null {
  return latestReleaseId();
}

export type BuildInfo = { commit: string | null; builtAt: Date | null };

const commitSchema = z.string().trim().regex(/^[0-9a-f]{7,40}$/i);
const builtAtSchema = z.string().trim().pipe(z.iso.datetime({ offset: true }));

/**
 * Commit (7 Zeichen) und Bauzeit des Images aus APP_COMMIT und
 * APP_BUILD_TIME (Build-Argumente im Dockerfile). Fehlt ein Wert oder ist er
 * unbrauchbar, ist er null — lokal ist das der Normalfall, kein Fehler.
 */
export function buildInfo(env: Record<string, string | undefined> = process.env): BuildInfo {
  const commit = commitSchema.safeParse(env.APP_COMMIT);
  const builtAt = builtAtSchema.safeParse(env.APP_BUILD_TIME);
  return {
    commit: commit.success ? commit.data.slice(0, 7).toLowerCase() : null,
    builtAt: builtAt.success ? new Date(builtAt.data) : null,
  };
}
