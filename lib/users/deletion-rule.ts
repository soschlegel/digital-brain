/**
 * Regel „Nutzer löschbar?“ (rein, ohne Datenbank; geprüft in
 * tests/misc/user-deletion.test.ts). Gelöscht werden darf nur, wer noch
 * nichts hinterlassen hat: Sonst verlören Inhalte ihren Urheber (die
 * Fremdschlüssel stehen auf SetNull), Projekte ihren Eigentümer (Restrict)
 * oder das AuditLog den Handelnden. Für solche Nutzer bleibt das Sperren.
 */

/** Spuren eines Nutzers, die ein Löschen verhindern — je Art die Anzahl. */
export const FOOTPRINT_LABELS = {
  ownedProjects: "Projekte als Eigentümer",
  notes: "Notizen angelegt oder geändert",
  noteVersions: "Notiz-Versionen",
  files: "Dateien",
  fileVersions: "Datei-Versionen",
  diagrams: "Grafiken",
  diagramVersions: "Grafik-Versionen",
  repos: "Repos",
  bookmarks: "Links angelegt oder geändert",
  drops: "Einträge im Transfer",
  calendarEntries: "Termine eingetragen",
  githubBackups: "Sicherungen nach GitHub eingerichtet",
  llmAssignments: "KI-Einstellungen geändert",
  assignedTasks: "Aufgaben zugewiesen",
  invitedUsers: "Nutzer eingeladen",
  auditLogs: "Einträge im Protokoll (z. B. Anmeldung, Schlüssel, MFA)",
} as const;

export type FootprintKind = keyof typeof FOOTPRINT_LABELS;
export type UserFootprint = Record<FootprintKind, number>;

export const EMPTY_FOOTPRINT: UserFootprint = Object.fromEntries(Object.keys(FOOTPRINT_LABELS).map((k) => [k, 0])) as UserFootprint;

export type DeletionCheck =
  | { ok: true }
  | {
      ok: false;
      reason: "self" | "lastAdmin" | "content";
      /** Kurze Begründung für die Oberfläche. */
      message: string;
      /** Bei „content“: gefundene Spuren in Worten (z. B. „Notizen angelegt oder geändert: 2“). */
      traces: string[];
    };

/** Spuren in Worten, nur die vorhandenen. */
export function describeFootprint(fp: UserFootprint): string[] {
  return (Object.keys(FOOTPRINT_LABELS) as FootprintKind[]).filter((k) => fp[k] > 0).map((k) => `${FOOTPRINT_LABELS[k]}: ${fp[k]}`);
}

/**
 * Darf dieser Nutzer gelöscht werden?
 * - nie sich selbst,
 * - nie den letzten aktiven Admin,
 * - nur ohne jede Spur (`UserFootprint` überall 0).
 * Mitgliedschaften, API-Keys, Repo-Zugriffstokens, Sitzungen, Konten, Push-Abos und persönliche
 * Einstellungen sind keine Spuren — sie gehören nur der Person und werden
 * mitgelöscht.
 */
export function userDeletionCheck(input: { isSelf: boolean; isLastActiveAdmin: boolean; footprint: UserFootprint }): DeletionCheck {
  if (input.isSelf) return { ok: false, reason: "self", message: "Dich selbst kannst du nicht löschen.", traces: [] };
  if (input.isLastActiveAdmin) return { ok: false, reason: "lastAdmin", message: "Der letzte aktive Admin kann nicht gelöscht werden.", traces: [] };
  const traces = describeFootprint(input.footprint);
  if (traces.length > 0) return { ok: false, reason: "content", message: "Hat bereits Inhalte oder Spuren – nur sperren möglich.", traces };
  return { ok: true };
}
