/**
 * Auswahl und Rückfrage beim Verschieben — reine Funktionen für das
 * Formular (components/content/move-form.tsx) und die Tests. Ohne Datenbank,
 * im Browser nutzbar.
 */
import type { PickerProject } from "@/lib/places/picker";
import type { ProjectColor } from "@/lib/projects/colors";
import type { ProjectIcon } from "@/lib/projects/icons";

/** Beschreibbare Orte eines Projekts (aus lib/access listWritablePlaces). */
export type MoveChoiceProject = {
  id: string;
  name: string;
  slug: string;
  places: Array<{ topicId: string | null; topicName: string | null }>;
  /** Für die Ortswahl (Farbkachel, Symbol, „ausgeblendet“); fehlt = Rückfall. */
  color?: ProjectColor;
  icon?: ProjectIcon | null;
  hidden?: boolean;
};

/**
 * Daten der Ortswahl (`PlacePicker`) aus den Verschiebe-Zielen: aktuelles
 * Projekt zuerst, der aktuelle Ort fehlt (außer `includeCurrent`), Werte wie
 * im bisherigen `<select>` (`moveOptionValue`).
 */
export function movePickerProjects(
  projects: readonly MoveChoiceProject[],
  current: { projectId: string; topicId: string | null },
  opts: { includeCurrent?: boolean } = {},
): PickerProject[] {
  const ordered = [...projects.filter((p) => p.id === current.projectId), ...projects.filter((p) => p.id !== current.projectId)];
  const out: PickerProject[] = [];
  for (const p of ordered) {
    const isOwn = p.id === current.projectId;
    const keep = (topicId: string | null) => opts.includeCurrent || !isOwn || (topicId ?? null) !== (current.topicId ?? null);
    const direct = p.places.some((pl) => pl.topicId === null && keep(null)) ? moveOptionValue(p.id, null) : null;
    const topics = p.places.filter((pl) => pl.topicId !== null && keep(pl.topicId)).map((pl) => ({ id: pl.topicId!, name: pl.topicName ?? "", value: moveOptionValue(p.id, pl.topicId) }));
    if (direct === null && topics.length === 0) continue;
    out.push({ id: p.id, name: p.name, color: p.color ?? "graublau", icon: p.icon ?? null, hidden: Boolean(p.hidden) && !isOwn, archived: false, direct, topics });
  }
  return out;
}

export type MoveOption = { value: string; label: string; projectId: string; topicId: string | null; current: boolean };
export type MoveGroup = { label: string; projectId: string; options: MoveOption[] };

/** Wert einer Option: `<projektId>|<topicId>` (leer = direkt am Projekt). */
export function moveOptionValue(projectId: string, topicId: string | null): string {
  return `${projectId}|${topicId ?? ""}`;
}

/**
 * Gruppen für `<optgroup>`: das aktuelle Projekt zuerst (Beschriftungen wie
 * bisher „Projekt (ohne Topic)“, „Topic: …“), danach die anderen Projekte
 * mit dem Projektnamen in jeder Option — so bleibt jede Beschriftung
 * eindeutig, auch bei vielen Projekten. Der aktuelle Ort fehlt, außer mit
 * `includeCurrent` (Dateien: Ordnerwechsel am selben Ort).
 */
export function moveGroups(
  projects: readonly MoveChoiceProject[],
  current: { projectId: string; topicId: string | null },
  opts: { includeCurrent?: boolean } = {},
): MoveGroup[] {
  const own = projects.filter((p) => p.id === current.projectId);
  const others = projects.filter((p) => p.id !== current.projectId);
  const groups: MoveGroup[] = [];
  for (const p of [...own, ...others]) {
    const isOwn = p.id === current.projectId;
    const options: MoveOption[] = [];
    for (const pl of p.places) {
      const isCurrent = isOwn && (pl.topicId ?? null) === (current.topicId ?? null);
      if (isCurrent && !opts.includeCurrent) continue;
      const base = isOwn ? (pl.topicId ? `Topic: ${pl.topicName}` : "Projekt (ohne Topic)") : pl.topicId ? `${p.name} › ${pl.topicName}` : `${p.name} (ohne Topic)`;
      options.push({
        value: moveOptionValue(p.id, pl.topicId),
        label: isCurrent ? `${base} — aktueller Ort` : base,
        projectId: p.id,
        topicId: pl.topicId,
        current: isCurrent,
      });
    }
    if (options.length > 0) groups.push({ label: isOwn ? `${p.name} (dieses Projekt)` : p.name, projectId: p.id, options });
  }
  return groups;
}

/** Gibt es außer dem aktuellen Ort irgendein Ziel? (Sonst entfällt „Verschieben“.) */
export function hasMoveTarget(projects: readonly MoveChoiceProject[], current: { projectId: string; topicId: string | null }): boolean {
  return moveGroups(projects, current).length > 0;
}

export type MoveKind ="note" | "file" | "link" | "diagram" | "repo";

const KIND_WORD: Record<MoveKind, string> = { note: "Notiz", file: "Datei", link: "Link", diagram: "Grafik", repo: "Repo" };

function inhalte(n: number): string {
  return n === 1 ? "1 Inhalt" : `${n} Inhalte`;
}

/** Hinweis an „Verschieben“ einer Notiz mit eigenen Anhängen (vor der Wahl des Ziels, deshalb mit der Ausnahme). */
export function moveAttachmentsText(n: number): string {
  return n === 1
    ? "Der eingebettete Anhang dieser Notiz wandert mit, außer am Ziel gibt es schon eine Datei mit diesem Namen."
    : `Die ${n} eingebetteten Anhänge dieser Notiz wandern mit, außer am Ziel gibt es schon eine Datei mit demselben Namen.`;
}

/** Warum ein Anhang beim Verschieben seiner Notiz am alten Ort blieb. */
export type LeftAttachmentReason = "name" | "shared" | "error";

export const LEFT_ATTACHMENT_TEXT: Record<LeftAttachmentReason, string> = {
  name: "Am neuen Ort gibt es schon eine Datei mit diesem Namen.",
  shared: "Auch andere Notizen verwenden ihn.",
  error: "Er ließ sich nicht verschieben. Du kannst ihn einzeln verschieben.",
};

/**
 * Die Seite wechselt beim Verschieben zum neuen Ort; die Kennungen der
 * zurückgebliebenen Anhänge reisen deshalb in der Adresse mit (geht auch
 * ohne JavaScript). Texte und Namen bestimmt die Seite selbst
 * (`leftAttachments`, move-many.ts).
 */
export function leftAttachmentsQuery(ids: readonly string[]): string {
  return ids.length > 0 ? `?geblieben=${ids.join(",")}` : "";
}

/** `?geblieben=…` lesen; Unbrauchbares fällt weg, höchstens 100. */
export function parseLeftAttachments(v: string | string[] | undefined): string[] {
  const list = (Array.isArray(v) ? v.join(",") : (v ?? "")).split(",").filter((s) => /^[a-z0-9]{1,100}$/i.test(s));
  return [...new Set(list)].slice(0, 100);
}

/**
 * Rückfrage beim Wechsel des Projekts: wer den Inhalt danach sieht, was am
 * alten Ort bleibt, bei Repos die neue Clone-Adresse. Innerhalb des
 * Projekts: keine Rückfrage (null) — außer es gibt öffentliche Links, die
 * beim Verschieben erlöschen (lib/shares).
 */
export function moveConfirmText(input: {
  kind: MoveKind;
  title: string;
  from: { projectId: string; projectName: string };
  to: { projectId: string; projectName: string; placeLabel: string };
  /** Nur Notizen: Verweise/eingebettete Anhänge auf Inhalte des alten Projekts. */
  referencesIntoOld?: number;
  /** Nur Notizen: eigene Anhänge, die mitwandern. */
  attachments?: number;
  /** Nur Repos: neue Clone-Adresse. */
  newCloneUrl?: string;
  /** Notizen und Links: Zahl offener öffentlicher Links (erlöschen beim Verschieben). */
  publicShares?: number;
}): string | null {
  const sharesNote =
    input.publicShares && input.publicShares > 0
      ? input.publicShares === 1
        ? "Der öffentliche Link erlischt dabei — wer ihn hat, sieht danach nichts mehr. Bei Bedarf danach neu teilen."
        : `Die ${input.publicShares} öffentlichen Links erlöschen dabei — wer sie hat, sieht danach nichts mehr. Bei Bedarf danach neu teilen.`
      : null;
  if (input.to.projectId === input.from.projectId) {
    return sharesNote ? `${KIND_WORD[input.kind]} „${input.title}“ nach „${input.to.placeLabel}“ verschieben?\n\n${sharesNote}` : null;
  }
  const parts = [
    `${KIND_WORD[input.kind]} „${input.title}“ nach „${input.to.placeLabel}“ verschieben?`,
    `Danach sehen sie die Mitglieder von „${input.to.projectName}“, nicht mehr die von „${input.from.projectName}“.`,
  ];
  if (input.attachments) parts.push(moveAttachmentsText(input.attachments));
  if (input.referencesIntoOld && input.referencesIntoOld > 0) {
    parts.push(
      `Diese Notiz verweist auf ${inhalte(input.referencesIntoOld)} in „${input.from.projectName}“ (Verweise, eingebettete Bilder oder Dateien) – die bleiben dort. Wer nur „${input.to.projectName}“ lesen darf, sieht sie nicht.`,
    );
  }
  if (input.newCloneUrl) {
    parts.push(`Die Clone-Adresse ändert sich auf ${input.newCloneUrl} — wer geklont hat, muss die Adresse anpassen (git remote set-url).`);
  }
  if (sharesNote) parts.push(sharesNote);
  return parts.join("\n\n");
}
