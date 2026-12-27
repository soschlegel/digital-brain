/**
 * Begleitdateien des Exports (README, Links, Aufgaben, Repos, Kopf der
 * Notizen) — rein, damit testbar. Alles ist für Menschen ohne die App
 * lesbar; maschinenlesbar zusätzlich links.json und dateien.json.
 */
import { formatBytes } from "@/lib/content/storage";

import { markdownUrl, relativeHref } from "./names";
import type { ExportBookmark, ExportFile, ExportNote, ExportPlace, ExportPlan, ExportRemark } from "./types";

const dateTime = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" });

export function formatDateTime(d: Date): string {
  return dateTime.format(d);
}

/** Text für Markdown entschärfen (Listen, Linktexte, Überschriften). */
export function mdText(s: string): string {
  return s.replace(/[\r\n]+/g, " ").replace(/[\\`*_[\]<>#|]/g, (c) => `\\${c}`);
}

/** YAML-Wert: JSON-Zeichenkette ist gültiges YAML (doppelt gequotet). */
function yaml(v: string | number | null): string {
  if (v === null) return "null";
  return typeof v === "number" ? String(v) : JSON.stringify(v);
}

/** Notiz mit YAML-Kopf (Titel, Id, Zeiten, Autor als Anzeigename, Version). */
export function noteDocument(note: ExportNote, content: string): string {
  const head = [
    "---",
    `title: ${yaml(note.title)}`,
    `id: ${yaml(note.id)}`,
    `created: ${yaml(note.createdAt.toISOString())}`,
    `updated: ${yaml(note.updatedAt.toISOString())}`,
    `author: ${yaml(note.author)}`,
    `last_edited_by: ${yaml(note.editor)}`,
    `version: ${yaml(note.version)}`,
    // Nur wenn gesetzt: Exporte bisheriger Notizen bleiben Byte für Byte gleich (GitHub-Sicherung ohne Scheinänderungen).
    ...(note.checklist ? ["checklist: true"] : []),
    // Archiviert (Regel 7b): ebenso nur, wenn gesetzt.
    ...(note.archived ? ["archived: true"] : []),
    // Ebenso nur mit Stichworten; JSON-Liste ist gültiges YAML.
    ...(note.tags?.length ? [`tags: ${JSON.stringify(note.tags)}`] : []),
    "---",
    "",
  ].join("\n");
  return `${head}${content}${content.endsWith("\n") ? "" : "\n"}`;
}

export function linksMarkdown(place: ExportPlace): string {
  const lines = [`# Links — ${mdText(place.name)}`, ""];
  for (const b of place.bookmarks) {
    lines.push(`- [${mdText(b.title)}](${markdownUrl(b.url)})`);
    if (b.description.trim()) for (const l of b.description.trim().split(/\r?\n/)) lines.push(`  ${mdText(l)}`);
    lines.push(
      `  \`${b.url.replace(/`/g, "%60")}\` · geändert ${formatDateTime(b.updatedAt)}${b.tags?.length ? ` · Stichworte: ${b.tags.map(mdText).join(", ")}` : ""}${b.archived ? " · archiviert" : ""}`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

export function linksJson(place: ExportPlace): string {
  const items = place.bookmarks.map((b: ExportBookmark) => ({
    id: b.id,
    url: b.url,
    title: b.title,
    description: b.description,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
    author: b.author,
    // Nur mit Stichworten, damit bisherige Exporte gleich bleiben.
    ...(b.tags?.length ? { tags: b.tags } : {}),
    ...(b.archived ? { archived: true } : {}),
  }));
  return `${JSON.stringify(items, null, 2)}\n`;
}

/**
 * Stichworte der Dateien eines Orts: nur Dateien mit Stichworten, `path`
 * relativ zu dateien.json. Eigene Datei, weil das Original im Export
 * unverändert bleibt und keinen Kopf wie eine Notiz tragen kann.
 */
export function filesJson(place: Pick<ExportPlace, "dir" | "files">): string {
  const prefix = place.dir ? `${place.dir}/` : "";
  const items = place.files
    .filter((f: ExportFile) => f.tags.length > 0)
    .map((f) => ({ id: f.id, name: f.name, path: f.path.slice(prefix.length), tags: f.tags }));
  return `${JSON.stringify(items, null, 2)}\n`;
}

function dueLabel(t: { dueDate: Date | null; dueTime: string | null }): string {
  if (!t.dueDate) return "";
  return ` — fällig ${t.dueDate.toISOString().slice(0, 10)}${t.dueTime ? ` ${t.dueTime}` : ""}`;
}

/** Anmerkung als Absätze innerhalb eines Listenpunkts (zwei Leerzeichen Einzug halten sie dort). */
function remarkLines(content: string): string[] {
  const body = content.replace(/\s+$/, "").split("\n");
  return ["", "  **Anmerkung:**", "", ...body.map((l) => (l.trim() ? `  ${l}` : "")), ""];
}

/**
 * Aufgabenübersicht eines Orts; Notiz-Verweise relativ zu `tasksPath`.
 * Anmerkungen (`remarks`, Verweise schon umgeschrieben) stehen bei ihrer
 * Aufgabe, verwaiste am Ende. Ohne Anmerkungen bleibt die Datei Byte für
 * Byte wie früher (GitHub-Sicherung ohne Scheinänderungen).
 */
export function tasksMarkdown(place: ExportPlace, tasksPath: string, remarks: readonly ExportRemark[] = []): string {
  const listed = new Set(place.tasks.map((t) => t.id));
  const remarkOf = new Map(remarks.flatMap((r) => (r.taskId ? [[r.taskId, r.content] as const] : [])));
  // Auch, wessen Aufgabe zwischen Plan und Öffnen verschwand: nichts still weglassen.
  const orphans = remarks.filter((r) => !r.taskId || !listed.has(r.taskId));
  const notes = new Map(place.notes.map((n) => [n.id, n]));
  // Kästchen aus Checklisten sind keine Aufgaben — eigener Abschnitt am Ende, wie in der App ausgeblendet.
  const isChecklist = (t: ExportPlace["tasks"][number]) => notes.get(t.noteId)?.checklist ?? false;
  // Kästchen archivierter Notizen (Regel 7b) fehlen in der App unter „Aufgaben“ — hier ein eigener Abschnitt.
  const isArchived = (t: ExportPlace["tasks"][number]) => notes.get(t.noteId)?.archived ?? false;
  const archived = place.tasks.filter(isArchived);
  const tasks = place.tasks.filter((t) => !isChecklist(t) && !isArchived(t));
  const checklist = place.tasks.filter((t) => isChecklist(t) && !isArchived(t));
  const open = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);
  const from = (noteId: string) => {
    const note = notes.get(noteId);
    return note ? ` · aus [${mdText(note.title)}](${relativeHref(tasksPath, note.path)})` : "";
  };
  const line = (t: ExportPlace["tasks"][number]) => {
    const remark = remarkOf.get(t.id);
    return [`- [${t.done ? "x" : " "}] ${mdText(t.text)}${dueLabel(t)}${from(t.noteId)}`, ...(remark ? remarkLines(remark) : [])].join("\n");
  };
  return [
    `# Aufgaben — ${mdText(place.name)}`,
    "",
    "Übersicht aus den Notizen dieses Orts. Maßgeblich sind die Zeilen `- [ ] …` in den Notizen selbst.",
    ...(remarks.length ? ["Anmerkungen zu Aufgaben stehen nur hier, nicht in den Notizen."] : []),
    "",
    `## Offen (${open.length})`,
    "",
    ...(open.length ? open.map(line) : ["Keine."]),
    "",
    `## Erledigt (${done.length})`,
    "",
    ...(done.length ? done.map(line) : ["Keine."]),
    "",
    ...(checklist.length ? [`## Aus Checklisten (${checklist.length})`, "", ...checklist.map(line), ""] : []),
    ...(archived.length ? [`## Aus archivierten Notizen (${archived.length})`, "", ...archived.map(line), ""] : []),
    ...(orphans.length
      ? [
          `## Anmerkungen ohne Aufgabe (${orphans.length})`,
          "",
          "Die zugehörige Zeile gibt es in der Notiz nicht mehr.",
          "",
          ...orphans.map((r) => [`- ${mdText(r.taskText)}${from(r.noteId)}`, ...remarkLines(r.content)].join("\n")),
          "",
        ]
      : []),
  ].join("\n");
}

export function reposMarkdown(place: ExportPlace): string {
  const lines = [
    `# Repositories — ${mdText(place.name)}`,
    "",
    "Die Git-Repositories sind nicht im Export enthalten (sie können sehr groß sein).",
    "Mit `git clone <Adresse>` und einem API-Key als Passwort lässt sich jedes vollständig",
    "samt Verlauf abholen.",
    "",
  ];
  for (const r of place.repos) {
    lines.push(`## ${mdText(r.name)}`, "");
    if (r.description.trim()) lines.push(mdText(r.description.trim()), "");
    lines.push(`- Art: ${r.kind === "HOSTED" ? "eigenes Repository" : "Spiegel (nur lesen)"}`);
    lines.push(`- Standard-Branch: ${mdText(r.defaultBranch)}`);
    lines.push(`- Clone-Adresse: \`${r.cloneUrl}\``);
    if (r.remoteUrl) lines.push(`- Quelle des Spiegels: \`${r.remoteUrl}\``);
    lines.push("");
  }
  return lines.join("\n");
}

export type ArchiveStats = {
  /** Umgeschriebene Verweise (relativ im ZIP bzw. Link-Adresse). */
  rewritten: number;
  /** Verweise, deren Ziel nicht im Export liegt (unverändert gelassen). */
  unresolved: number;
  /** Dateien, deren Inhalt in der Ablage fehlte (ausgelassen). */
  missingFiles: string[];
  /** Inhalte, die während des Exports gelöscht oder verschoben wurden. */
  vanished: number;
};

/** Abweichungen des README für die Sicherung nach GitHub (lib/github-backup). */
export type ReadmeOptions = {
  /** "zip" (Standard): Archiv zum Herunterladen; "git": Stand im GitHub-Repo. */
  target?: "zip" | "git";
  /** Ausgelassene Dateien (zu groß für GitHub) und die Datei im Repo, die sie nennt. */
  omitted?: { count: number; listPath: string };
};

/** README-Zeile zu archivierten Topics und Einträgen (Regel 7a/7b); leer, wenn es keine gibt. */
function archivedPlacesLine(plan: ExportPlan): string[] {
  const topics = plan.places.filter((p) => p.topicId && p.archived).map((p) => `„${mdText(p.name)}“`);
  const entries = plan.places.reduce((n, p) => n + p.notes.filter((x) => x.archived).length + p.bookmarks.filter((x) => x.archived).length, 0);
  const out: string[] = [];
  if (topics.length) out.push(`- Archivierte Topics (in der App nur lesbar): ${topics.join(", ")}`);
  if (entries) out.push(`- Archivierte Notizen und Links (im Kopf bzw. in links.json mit \`archived: true\`): ${entries}`);
  return out;
}

export function readmeMarkdown(plan: ExportPlan, stats: ArchiveStats, opts: ReadmeOptions = {}): string {
  const what = plan.scope === "project" ? `Projekt „${mdText(plan.project.name)}“` : `Topic „${mdText(plan.topic?.name ?? "")}“ im Projekt „${mdText(plan.project.name)}“`;
  const c = plan.counts;
  const git = opts.target === "git";
  const intro = git
    ? [
        `# Sicherung aus Digital Brain`,
        "",
        // Bewusst ohne Zeitpunkt: Der Stand soll sich nur mit den Inhalten ändern,
        // sonst entstünde bei jedem Lauf ein Commit. Den Zeitpunkt trägt der Commit.
        `Dieses Repository enthält eine Kopie des ${what}; den Zeitpunkt nennt der jeweilige Commit.`,
        "Digital Brain ersetzt den Stand bei jeder Sicherung vollständig; Gelöschtes verschwindet aus dem Stand und bleibt im Verlauf.",
        "Maßgeblich sind die Inhalte in der App — Änderungen hier fließen nicht zurück, eine Sicherung bricht ab, wenn der Branch hier geändert wurde.",
        "Enthalten ist genau das, was die Person, die die Sicherung eingerichtet hat, zu diesem Zeitpunkt lesen durfte.",
        "Alles ist ohne die App nutzbar: Notizen als Markdown, Dateien im Original, Grafiken als Quelltext.",
        "",
      ]
    : [
        `# Export aus Digital Brain`,
        "",
        `Dieses Archiv enthält das ${what}, erstellt am ${formatDateTime(plan.createdAt)}.`,
        "Enthalten ist genau das, was die exportierende Person zu diesem Zeitpunkt lesen durfte.",
        "Alles ist ohne die App nutzbar: Notizen als Markdown, Dateien im Original, Grafiken als Quelltext.",
        "",
      ];
  const lines = [
    ...intro,
    "## Inhalt",
    "",
    `- Notizen: ${c.notes}`,
    `- Dateien: ${c.files}`,
    `- Links: ${c.bookmarks}`,
    `- Grafiken: ${c.diagrams}`,
    `- Aufgaben: ${c.tasks}`,
    `- Repositories (nur Adressen): ${c.repos}`,
    ...(plan.scope === "project" ? [`- Topics: ${c.topics}`] : []),
    // Nur wenn es welche gibt (Sicherung ohne Scheinänderungen).
    ...archivedPlacesLine(plan),
    `- Größe der Inhalte (unkomprimiert, ungefähr): ${formatBytes(plan.estimatedBytes)}`,
    "",
    "## Aufbau",
    "",
    "Je Ort (Projekt-Wurzel bzw. `topics/<kurzname>/`) gibt es:",
    "",
    "- `notizen/<titel>.md` — Markdown mit Kopf (Titel, Id, angelegt, geändert, Autor, Version); nur die aktuelle Fassung.",
    "- `dateien/<ordner>/<name>` — Originaldateien der aktuellen Version in der Ordnerstruktur der App.",
    // Nur wenn es die Datei gibt (Sicherung ohne Scheinänderungen).
    ...(plan.places.some((p) => p.filesJson) ? ["- `dateien.json` — Stichworte der Dateien (nur Dateien mit Stichworten)."] : []),
    "- `links.md` und `links.json` — gesammelte Links (lesbar bzw. vollständig).",
    "- `grafiken/<titel>.mmd` (Mermaid) bzw. `<titel>.excalidraw` (Excalidraw, in excalidraw.com zu öffnen), dazu `<titel>.png`, falls eine Vorschau gespeichert war.",
    "- `aufgaben.md` — offene und erledigte Aufgaben als Übersicht.",
    "- `repos.md` — Repositories mit Clone-Adresse.",
    "",
    "Dateinamen sind aus den Titeln abgeleitet und für alle Betriebssysteme bereinigt; gleiche Namen tragen den Zusatz „ (2)“, „ (3)“ … .",
    "",
    "## Verweise",
    "",
    `Verweise zwischen Inhalten wurden auf relative Pfade ${git ? "im Repository" : "im Archiv"} umgeschrieben (${stats.rewritten}); Verweise auf Links zeigen direkt auf die Web-Adresse.`,
    stats.unresolved > 0
      ? `${stats.unresolved} Verweis(e) zeigen auf Inhalte, die nicht ${git ? "in der Sicherung" : "im Export"} liegen (anderer Ort, kein Leserecht, gelöscht${git ? " oder zu groß" : ""}) — sie sind unverändert geblieben und funktionieren nur in der App.`
      : `Alle Verweise auf Inhalte zeigen auf Dateien ${git ? "im Repository" : "im Archiv"}.`,
    "",
    "## Nicht enthalten",
    "",
    "- Ältere Versionen von Notizen, Dateien und Grafiken.",
    "- Git-Repositories selbst (siehe `repos.md`).",
    "- Abgerufener Text der Zielseiten von Links (fremder Inhalt).",
    "- Mitglieder, Rechte, Einstellungen, Suchindex, Transfer-Ablage.",
  ];
  if (plan.rootOmitted) lines.push("- Inhalte direkt am Projekt (nur Leserecht an einzelnen Topics).");
  if (plan.scope === "project") lines.push(`- Topics, die die ${git ? "einrichtende" : "exportierende"} Person nicht lesen darf.`);
  if (opts.omitted && opts.omitted.count > 0) {
    lines.push(`- ${opts.omitted.count} Datei(en), die für GitHub zu groß sind (über 100 MB) — aufgezählt in \`${opts.omitted.listPath}\`.`);
  }
  if (stats.missingFiles.length > 0) {
    lines.push(`- ${stats.missingFiles.length} Datei(en), deren Inhalt in der Ablage fehlte:`);
    for (const p of stats.missingFiles.slice(0, 50)) lines.push(`  - \`${p}\``);
    if (stats.missingFiles.length > 50) lines.push(`  - … und ${stats.missingFiles.length - 50} weitere`);
  }
  if (stats.vanished > 0) lines.push(`- ${stats.vanished} Inhalt(e), die während des Exports gelöscht oder verschoben wurden (als leere Hinweise enthalten).`);
  lines.push(
    "",
    git
      ? "Diese Kopie ersetzt nicht die Sicherung der Instanz und lässt sich nicht in die App zurückspielen. Zum Wiederherstellen dient die Sicherung der Datenbank und des Datenordners."
      : "Der Export ist keine Sicherung der Instanz. Zum Wiederherstellen dient die Sicherung der Datenbank und des Datenordners.",
    "",
  );
  return lines.join("\n");
}
