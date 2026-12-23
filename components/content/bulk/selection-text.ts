/**
 * Texte des Auswahlmodus und des Sammel-Verschiebens — rein, im Browser
 * nutzbar und direkt testbar (tests/content/move-many-text.test.ts).
 */
import type { ToastInput } from "@/components/ui/toast-store";
import type { ArchiveManyReport } from "@/lib/content/archive";
import type { MoveManyEffect, MoveManyEntry, MoveManyReport, MoveManyType } from "@/lib/content/move-many";
import type { MarkInboxReport } from "@/lib/inbox/service";

export type SelectItem = { type: MoveManyType; id: string; title: string };

export function selectionCountText(n: number): string {
  return n === 0 ? "Nichts ausgewählt" : `${n} ausgewählt`;
}

function eintraege(n: number): string {
  return n === 1 ? "1 Eintrag" : `${n} Einträge`;
}

/** Beschriftung des Knopfs nach der Vorschau. */
export function moveButtonLabel(n: number): string {
  return n === 0 ? "Nichts zu verschieben" : `${eintraege(n)} verschieben`;
}

/** Kurzfassung der Vorschau: „5 lassen sich verschieben · 1 liegt schon dort · 2 gehen nicht“. */
export function previewSummary(counts: MoveManyReport["counts"]): string {
  const parts = [counts.move === 1 ? "1 lässt sich verschieben" : `${counts.move} lassen sich verschieben`];
  if (counts.here > 0) parts.push(counts.here === 1 ? "1 liegt schon dort" : `${counts.here} liegen schon dort`);
  if (counts.rejected > 0) parts.push(counts.rejected === 1 ? "1 geht nicht" : `${counts.rejected} gehen nicht`);
  return parts.join(" · ");
}

/** Zustand eines Eintrags in der Vorschau in Worten. */
export function entryStatusText(e: Pick<MoveManyEntry, "status" | "reason">): string {
  switch (e.status) {
    case "move":
      return "wird verschoben";
    case "moved":
      return "verschoben";
    case "here":
      return "liegt schon dort";
    case "rejected":
      return `geht nicht: ${e.reason ?? "unbekannter Grund"}`;
  }
}

/** Rückmeldung nach dem Verschieben: „3 verschoben nach ‚Ablage‘ · Öffnen“. */
export function toastOfReport(report: MoveManyReport, kind: MoveManyType): ToastInput {
  const n = report.counts.move;
  if (n === 0) return { message: report.counts.rejected > 0 ? "Nichts verschoben — Gründe stehen über der Liste." : "Nichts verschoben — alles lag schon dort." };
  const rest = report.counts.rejected > 0 ? ` (${report.counts.rejected} nicht — siehe Liste)` : "";
  return { message: `${n} verschoben nach „${report.target.label}“${rest}`, link: { label: "Öffnen", href: report.target.hrefs[kind] }, durationMs: 10_000 };
}

/**
 * Folgen, die für ALLE zu verschiebenden Einträge gleich lauten (etwa der
 * Projektwechsel), einmal oben statt in jeder Zeile — die Liste bleibt kurz.
 * Erst ab zwei Einträgen; jeder Eintrag behält seine übrigen Folgen.
 */
export function splitCommonEffects(entries: MoveManyEntry[]): { common: MoveManyEffect[]; effectsOf: (e: MoveManyEntry) => MoveManyEffect[] } {
  const moving = entries.filter((e) => e.status === "move" || e.status === "moved");
  if (moving.length < 2) return { common: [], effectsOf: (e) => e.effects };
  const common = moving[0].effects.filter((f) => moving.every((e) => e.effects.some((g) => g.text === f.text)));
  const texts = new Set(common.map((f) => f.text));
  return { common, effectsOf: (e) => (e.status === "move" || e.status === "moved" ? e.effects.filter((f) => !texts.has(f.text)) : e.effects) };
}

/** Rückmeldung nach „Als gesichtet markieren“ im Auswahlmodus. */
export function inboxMarkToast(r: Pick<MarkInboxReport, "changed" | "unchanged" | "rejected">): ToastInput {
  const n = r.changed.length;
  const parts = [n === 0 ? "Nichts geändert" : `${eintraege(n)} als gesichtet markiert`];
  if (r.unchanged.length) parts.push(`${r.unchanged.length} war${r.unchanged.length === 1 ? "" : "en"} es schon`);
  if (r.rejected.length) parts.push(`${r.rejected.length} ging${r.rejected.length === 1 ? "" : "en"} nicht`);
  return { message: parts.join(" · ") };
}

/** Rückmeldung nach „Archivieren“ bzw. „Wiederherstellen“ mehrerer Einträge. */
export function archiveToast(r: Pick<ArchiveManyReport, "archived" | "counts">): ToastInput {
  const n = r.counts.done;
  const parts = [n === 0 ? "Nichts geändert" : `${eintraege(n)} ${r.archived ? "archiviert" : "wiederhergestellt"}`];
  if (r.counts.same) parts.push(`${r.counts.same} war${r.counts.same === 1 ? "" : "en"} es schon`);
  if (r.counts.rejected) parts.push(`${r.counts.rejected} ging${r.counts.rejected === 1 ? "" : "en"} nicht`);
  return { message: parts.join(" · ") };
}
