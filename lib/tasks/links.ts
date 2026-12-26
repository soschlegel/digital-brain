/** Adressen rund um Aufgaben — ohne Dienste, damit auch lib/content und die Suche sie ohne Ringimport nutzen. */

/** Detailansicht einer Aufgabe mit ihrer Anmerkung. */
export function taskDetailHref(taskId: string): string {
  return `/aufgaben/${encodeURIComponent(taskId)}`;
}

/** Abschnitt „Anmerkungen ohne Aufgabe“ der gelesenen Notiz (components/tasks/orphan-remarks.tsx). */
export const ORPHAN_REMARKS_ANCHOR = "anmerkungen-ohne-aufgabe";
