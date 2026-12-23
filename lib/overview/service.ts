/**
 * Startseite „Übersicht“: zuletzt Geändertes über alle lesbaren Orte,
 * Schreibziele für die Schnellnotiz, Schnellnotiz anlegen.
 *
 * Rechte ausschließlich über lib/access: Die Listen filtern mit
 * `readableWhere` direkt in der Datenbankabfrage (nie nachträglich), die
 * Schnellnotiz legt über den Notizen-Dienst an (EDITOR am Ziel prüft dort
 * `requireContentRole`).
 */
import type { MemberRole } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { atLeast, listVisibleProjects, readableWhere, type Actor } from "@/lib/access";
import { createBookmark } from "@/lib/bookmarks/service";
import { bookmarkHref, contentBase, fileHref, noteHref, type ContentPlace } from "@/lib/content/links";
import { createNote } from "@/lib/content/notes";
import { titleFromText } from "@/lib/drops/service";
import { ValidationError } from "@/lib/errors";
import { repoHref } from "@/lib/git/links";
import { hiddenProjectIds } from "@/lib/navigation/hidden";
import { prisma } from "@/lib/prisma";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";
import { createTask } from "@/lib/tasks/service";
import { ACTIVE_TOPIC_WHERE } from "@/lib/content/archive-filter";

export type RecentKind = "NOTE" | "FILE" | "DIAGRAM" | "REPO" | "BOOKMARK";

export type RecentItem = {
  kind: RecentKind;
  id: string;
  title: string;
  href: string;
  /** Zeitpunkt der letzten Änderung (bei Repos: des letzten Pushs). */
  at: Date;
  /** „angelegt“, „geändert“, „Push“ … */
  action: string;
  /** Wer zuletzt geändert hat (Name oder E-Mail), falls bekannt. */
  who: string | null;
  /** Kennung dieser Person — die Übersicht lässt eigene Änderungen ohne Namen. */
  whoId: string | null;
  projectId: string;
  topicId: string | null;
  projectName: string;
  /** Wirksame Farbe des Projekts (Punkt in der Zeile). */
  projectColor: ProjectColor;
  topicName: string | null;
  place: ContentPlace;
};

type UserRef = { id: string; name: string | null; email: string } | null | undefined;

function whoOf(u: UserRef): { who: string | null; whoId: string | null } {
  return u ? { who: u.name ?? u.email, whoId: u.id } : { who: null, whoId: null };
}

const placeSelect = { project: { select: { slug: true, name: true, color: true } }, topic: { select: { slug: true, name: true } } } as const;

type PlaceRow = { projectId: string; topicId: string | null; project: { slug: string; name: string; color: string | null }; topic: { slug: string; name: string } | null };

function placeFields(r: PlaceRow) {
  const place: ContentPlace = { projectSlug: r.project.slug, topicSlug: r.topic?.slug ?? null };
  return {
    projectId: r.projectId,
    topicId: r.topicId,
    projectName: r.project.name,
    projectColor: projectColorOf({ id: r.projectId, color: r.project.color }),
    topicName: r.topic?.name ?? null,
    place,
  };
}

export const RECENT_MAX = 50;

/**
 * Die jüngsten Änderungen an Notizen, Dateien, Grafiken, Links und die letzten
 * Pushes in eigene Repos — nur aus Orten, die der Akteur lesen darf. Jede
 * Quellart liefert höchstens `limit` Zeilen (bereits gefiltert), danach wird
 * zusammengeführt und gekürzt.
 */
export async function listRecentChanges(
  actor: Actor,
  opts: {
    limit?: number;
    /** Nur dieser Ort (Übersicht eines Projekts bzw. Topics): `topicId` fehlt = Projekt samt sichtbaren Topics. */
    place?: { projectId: string; topicId?: string | null };
  } = {},
): Promise<RecentItem[]> {
  const limit = Math.min(Math.max(1, Math.floor(opts.limit ?? 15)), RECENT_MAX);
  const readable = await readableWhere(actor, opts.place ? { projectId: opts.place.projectId } : {});
  // Über alle Orte: ohne die Projekte, die die Person ausgeblendet hat (am Ort selbst zählt das nicht).
  const hidden = opts.place ? [] : [...(await hiddenProjectIds(actor.userId))];
  const base = opts.place
    ? { AND: [readable, { projectId: opts.place.projectId, ...(opts.place.topicId !== undefined ? { topicId: opts.place.topicId } : {}) }] }
    : hidden.length
      ? { AND: [readable, { projectId: { notIn: hidden } }] }
      : readable;
  // Archivierte Topics (Regel 7a) fehlen wie in Listen — außer auf ihrer eigenen Seite (dort ist der Ort gewählt).
  const where = opts.place?.topicId !== undefined && opts.place.topicId !== null ? base : { AND: [base, ACTIVE_TOPIC_WHERE] };
  // Einzeln archivierte Notizen und Links (Regel 7b) erscheinen nie unter „Zuletzt geändert“.
  const entryWhere = { AND: [where, { archivedAt: null }] };

  const [notes, files, diagrams, repos, bookmarks] = await Promise.all([
    prisma.note.findMany({
      where: entryWhere,
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: {
        id: true,
        title: true,
        version: true,
        updatedAt: true,
        projectId: true,
        topicId: true,
        ...placeSelect,
        updatedBy: { select: { id: true, name: true, email: true } },
      },
    }),
    prisma.fileEntry.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: {
        id: true,
        name: true,
        folder: true,
        version: true,
        updatedAt: true,
        projectId: true,
        topicId: true,
        ...placeSelect,
        versions: { orderBy: { version: "desc" }, take: 1, select: { author: { select: { id: true, name: true, email: true } } } },
      },
    }),
    prisma.diagram.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: {
        id: true,
        title: true,
        version: true,
        updatedAt: true,
        projectId: true,
        topicId: true,
        ...placeSelect,
        versions: { orderBy: { version: "desc" }, take: 1, select: { author: { select: { id: true, name: true, email: true } } } },
      },
    }),
    prisma.repo.findMany({
      where: { AND: [where, { lastPushedAt: { not: null } }] },
      orderBy: { lastPushedAt: "desc" },
      take: limit,
      select: { id: true, name: true, slug: true, lastPushedAt: true, projectId: true, topicId: true, ...placeSelect },
    }),
    prisma.bookmark.findMany({
      where: entryWhere,
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: {
        id: true,
        title: true,
        version: true,
        updatedAt: true,
        projectId: true,
        topicId: true,
        ...placeSelect,
        updatedBy: { select: { id: true, name: true, email: true } },
      },
    }),
  ]);

  // Wer hat zuletzt gepusht? Steht nur im AuditLog (Kanal API-Key).
  const pushers = new Map<string, ReturnType<typeof whoOf>>();
  if (repos.length > 0) {
    const logs = await prisma.auditLog.findMany({
      where: { action: "repo.push", entityType: "Repo", entityId: { in: repos.map((r) => r.id) } },
      orderBy: { createdAt: "desc" },
      take: repos.length * 5,
      select: { entityId: true, user: { select: { id: true, name: true, email: true } } },
    });
    for (const l of logs) if (!pushers.has(l.entityId)) pushers.set(l.entityId, whoOf(l.user));
  }

  const items: RecentItem[] = [
    ...notes.map((n): RecentItem => {
      const p = placeFields(n);
      return {
        kind: "NOTE",
        id: n.id,
        title: n.title,
        href: noteHref(p.place, n.id),
        at: n.updatedAt,
        action: n.version === 1 ? "angelegt" : "geändert",
        ...whoOf(n.updatedBy),
        ...p,
      };
    }),
    ...files.map((f): RecentItem => {
      const p = placeFields(f);
      return {
        kind: "FILE",
        id: f.id,
        title: f.folder ? `${f.folder}/${f.name}` : f.name,
        href: fileHref(p.place, f.id),
        at: f.updatedAt,
        action: f.version === 1 ? "hochgeladen" : "geändert",
        ...whoOf(f.versions[0]?.author),
        ...p,
      };
    }),
    ...diagrams.map((d): RecentItem => {
      const p = placeFields(d);
      return {
        kind: "DIAGRAM",
        id: d.id,
        title: d.title,
        href: `${contentBase(p.place)}/grafiken/${d.id}`,
        at: d.updatedAt,
        action: d.version === 1 ? "angelegt" : "geändert",
        ...whoOf(d.versions[0]?.author),
        ...p,
      };
    }),
    ...repos.map((r): RecentItem => {
      const p = placeFields(r);
      return {
        kind: "REPO",
        id: r.id,
        title: r.name,
        href: repoHref(p.place, r.slug),
        at: r.lastPushedAt!,
        action: "Push",
        ...(pushers.get(r.id) ?? whoOf(null)),
        ...p,
      };
    }),
    ...bookmarks.map((b): RecentItem => {
      const p = placeFields(b);
      return {
        kind: "BOOKMARK",
        id: b.id,
        title: b.title,
        // Eintrag in der App, nicht die Zieladresse.
        href: bookmarkHref(p.place, b.id),
        at: b.updatedAt,
        action: b.version === 1 ? "gespeichert" : "geändert",
        ...whoOf(b.updatedBy),
        ...p,
      };
    }),
  ];
  items.sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id));
  return items.slice(0, limit);
}

/** Cookie mit dem zuletzt gewählten Ziel der Schnellnotiz (nur Vorauswahl — Rechte prüft der Dienst). */
export const QUICK_NOTE_TARGET_COOKIE = "db_schnellnotiz_ziel";

/** Cookie mit der zuletzt gewählten Art der Schnelleingabe („Notiz“ oder „Aufgabe“), nur Vorauswahl. */
export const QUICK_NOTE_KIND_COOKIE = "db_schnellnotiz_art";
export const QUICK_KINDS = ["notiz", "aufgabe"] as const;
export type QuickKind = (typeof QUICK_KINDS)[number];
export const quickKindField = z.enum(QUICK_KINDS);

/** Gespeicherte Art lesen; Unbekanntes oder Fehlendes → „notiz“. */
export function parseQuickKind(raw: string | undefined | null): QuickKind {
  const r = quickKindField.safeParse(raw);
  return r.success ? r.data : "notiz";
}

export type NoteTarget ={ value: string; projectId: string; topicId: string | null; label: string };

/** Wert eines Ziels im Formular: `projektId` bzw. `projektId:topicId`. */
export function targetValue(projectId: string, topicId: string | null): string {
  return topicId ? `${projectId}:${topicId}` : projectId;
}

export function parseTargetValue(value: string): { projectId: string; topicId: string | null } | null {
  const m = /^([a-z0-9]{1,100})(?::([a-z0-9]{1,100}))?$/i.exec(value.trim());
  return m ? { projectId: m[1], topicId: m[2] ?? null } : null;
}

/** Orte, an denen der Akteur Notizen anlegen darf (EDITOR), nach Projekt und Topic sortiert. */
export async function listNoteTargets(actor: Actor): Promise<NoteTarget[]> {
  const views = await listVisibleProjects(actor);
  const out: NoteTarget[] = [];
  for (const v of views) {
    if (atLeast(v.role, "EDITOR")) out.push({ value: targetValue(v.project.id, null), projectId: v.project.id, topicId: null, label: v.project.name });
    for (const t of v.topics) {
      const role: MemberRole = v.topicRoles.get(t.id) ?? "NONE";
      if (atLeast(role, "EDITOR")) out.push({ value: targetValue(v.project.id, t.id), projectId: v.project.id, topicId: t.id, label: `${v.project.name} › ${t.name}` });
    }
  }
  return out;
}

export const quickNoteInput = z.object({
  target: z.string().trim().min(1, "Bitte ein Ziel wählen.").max(210),
  title: z.string().trim().max(200, "Titel ist zu lang (höchstens 200 Zeichen).").default(""),
  content: z.string().max(1_000_000, "Notiz ist zu lang.").refine((s) => s.trim().length > 0, "Text fehlt."),
});
export type QuickNoteInput = z.input<typeof quickNoteInput>;

/**
 * Schnellnotiz: Titel optional (sonst erste Textzeile bzw. „Schnellnotiz
 * <Datum>“). Das Recht am Ziel prüft createNote (EDITOR).
 */
export async function createQuickNote(actor: Actor, raw: QuickNoteInput, now = new Date()) {
  const input = quickNoteInput.parse(raw);
  const target = parseTargetValue(input.target);
  if (!target) throw new ValidationError("Ungültiges Ziel.");
  const fallback = `Schnellnotiz ${now.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })}`;
  const title = input.title || titleFromText(input.content, fallback);
  return createNote(actor, { projectId: target.projectId, topicId: target.topicId, title, content: input.content });
}

export const quickTaskInput = z.object({
  target: z.string().trim().min(1, "Bitte ein Ziel wählen.").max(210),
  // Die Länge der Zeile prüft createTask (eine Zeile, höchstens 500 Zeichen).
  text: z.string().max(10_000, "Aufgabe ist zu lang."),
});
export type QuickTaskInput = z.input<typeof quickTaskInput>;

/**
 * Schnelleingabe „Aufgabe“: eine Zeile `- [ ] …` in die Sammel-Notiz
 * „Aufgaben“ des gewählten Orts (wird bei Bedarf angelegt) — derselbe Weg
 * wie „+ Aufgabe“ im Reiter. Zeitangaben und `@Name` wirken wie in der
 * Notiz. Schreibrecht (EDITOR, nicht archiviert) prüft createTask über
 * lib/access.
 */
export async function createQuickTask(actor: Actor, raw: QuickTaskInput) {
  const input = quickTaskInput.parse(raw);
  const target = parseTargetValue(input.target);
  if (!target) throw new ValidationError("Ungültiges Ziel.");
  return createTask(actor, { projectId: target.projectId, topicId: target.topicId, text: input.text });
}

/**
 * Schnellnotiz bzw. Teilen-Ziel „Als Link speichern“: dasselbe Ziel-Format,
 * angelegt über den Links-Dienst (EDITOR am Ziel, Adressprüfung, doppelte
 * Adresse → DuplicateBookmarkError). Titel optional (sonst automatisch aus
 * dem geteilten Titel, der Beschreibung bzw. der Adresse, lib/bookmarks/title.ts).
 */
export async function createQuickBookmark(actor: Actor, raw: { target: string; url: string; title?: string; description?: string; sharedTitle?: string }) {
  const target = parseTargetValue(z.string().max(210).parse(raw.target));
  if (!target) throw new ValidationError("Bitte ein Ziel wählen.");
  return createBookmark(actor, {
    projectId: target.projectId,
    topicId: target.topicId,
    url: raw.url,
    title: raw.title ?? "",
    description: raw.description ?? "",
    sharedTitle: raw.sharedTitle,
  });
}
