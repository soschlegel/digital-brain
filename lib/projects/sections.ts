/**
 * Abschnitte eines Projekts bzw. Topics (Leiste links, schmal Reiterzeile):
 * „Inhalt“ und „Einstellungen“. Rein — die Rechte kommen als Werte aus
 * lib/access (`canManage`; `counts` null = kein Leserecht am Ort selbst).
 * Die Seiten prüfen ihre Rechte trotzdem selbst (404).
 */
import type { PlaceCounts } from "@/lib/content/place-counts";

export type PlaceSectionItem = { href: string; label: string; exact?: boolean; count?: number; countLabel?: string; testId: string };

export function placeSections({
  base,
  counts,
  canManage,
  shareHref = null,
}: {
  base: string;
  counts: PlaceCounts | null;
  canManage: boolean;
  /** Teilen-Seite des Topics, wenn der Leser dort teilen oder Links verwalten darf (Projekte sind nicht teilbar). */
  shareHref?: string | null;
}): {
  content: PlaceSectionItem[];
  settings: PlaceSectionItem[];
} {
  const content: PlaceSectionItem[] = [{ href: base, label: "Übersicht", exact: true, testId: "section-uebersicht" }];
  if (counts) {
    content.push(
      { href: `${base}/notizen`, label: "Notizen", count: counts.notes, countLabel: counts.notes === 1 ? "1 Notiz" : `${counts.notes} Notizen`, testId: "section-notizen" },
      {
        href: `${base}/aufgaben`,
        label: "Aufgaben",
        count: counts.openTasks,
        countLabel: counts.openTasks === 1 ? "1 offene Aufgabe" : `${counts.openTasks} offene Aufgaben`,
        testId: "section-aufgaben",
      },
      { href: `${base}/links`, label: "Links", testId: "section-links" },
      { href: `${base}/dateien`, label: "Dateien", testId: "section-dateien" },
      { href: `${base}/grafiken`, label: "Grafiken", testId: "section-grafiken" },
      { href: `${base}/repos`, label: "Repos", testId: "section-repos" },
    );
  }
  const settings: PlaceSectionItem[] = [];
  if (canManage) {
    settings.push(
      { href: `${base}/profil`, label: "Profil", testId: "section-profil" },
      { href: `${base}/mitglieder`, label: "Mitglieder", testId: "section-mitglieder" },
      { href: `${base}/ki`, label: "KI-Auswertung", testId: "section-ki" },
    );
  }
  // Exportieren darf jeder, der etwas am Ort sieht; die Seite zeigt nur, was erlaubt ist.
  settings.push({ href: `${base}/sicherung`, label: "Export und Sicherung", testId: "section-sicherung" });
  // Zuletzt: Schmal führt der Reiter „Einstellungen“ auf den ersten Eintrag, und der soll im Topic bleiben.
  if (shareHref) settings.push({ href: shareHref, label: "Öffentlich teilen", testId: "section-teilen" });
  return { content, settings };
}
