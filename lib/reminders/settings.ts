/**
 * Persönliche Einstellungen der Erinnerungen (Tabelle ReminderSettings).
 * Jede Person ändert nur ihre eigenen — über die Web-Sitzung, nie über
 * API-Keys (es ist Kontoverwaltung, keine Inhaltsarbeit).
 */
import { z } from "zod";

import { listVisibleProjects, type Actor } from "@/lib/access";
import { AccessDeniedError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { DEFAULT_PREFS, type ReminderPrefs } from "./plan";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Uhrzeit als HH:MM.");

export const LEAD_CHOICES = [0, 5, 10, 15, 30, 60, 120] as const;

export const prefsInput = z.object({
  showContent: z.boolean(),
  leadMinutes: z.number().int().refine((n) => (LEAD_CHOICES as readonly number[]).includes(n), "Ungültiger Vorlauf."),
  dailyTime: hhmm,
  quietStart: hhmm,
  quietEnd: hhmm,
  includeUnassigned: z.boolean(),
  appBadge: z.boolean(),
});
export type PrefsInput = z.infer<typeof prefsInput>;

const placeKey = z.string().regex(/^[pt]:[A-Za-z0-9_-]{1,100}$/, "Ungültiger Ort.");

function requireSession(actor: Actor): void {
  if (actor.kind !== "session") throw new AccessDeniedError();
}

/** Einstellungen der Person (Standardwerte, wenn nie gespeichert). */
export async function getReminderPrefs(userId: string): Promise<ReminderPrefs> {
  const row = await prisma.reminderSettings.findUnique({ where: { userId } });
  if (!row) return { ...DEFAULT_PREFS, mutedPlaces: [] };
  return {
    showContent: row.showContent,
    leadMinutes: row.leadMinutes,
    dailyTime: row.dailyTime,
    quietStart: row.quietStart,
    quietEnd: row.quietEnd,
    includeUnassigned: row.includeUnassigned,
    appBadge: row.appBadge,
    mutedPlaces: row.mutedPlaces,
  };
}

/** Speichert nur, was übergeben wird: Zeiten kommen aus dem Formular, jeder Schalter für sich. */
export async function setReminderPrefs(actor: Actor, raw: Partial<PrefsInput>): Promise<ReminderPrefs> {
  requireSession(actor);
  const data = prefsInput.partial().parse(raw);
  await prisma.reminderSettings.upsert({ where: { userId: actor.userId }, create: { userId: actor.userId, ...data }, update: data });
  return getReminderPrefs(actor.userId);
}

export type MutablePlace = { key: string; label: string; muted: boolean };

/** Orte, die die Person sieht — zum Stummschalten (Projekt direkt und je Topic). */
export async function listMutablePlaces(actor: Actor): Promise<MutablePlace[]> {
  requireSession(actor);
  const [views, prefs] = await Promise.all([listVisibleProjects(actor), getReminderPrefs(actor.userId)]);
  const muted = new Set(prefs.mutedPlaces);
  const out: MutablePlace[] = [];
  for (const v of views) {
    if (v.role !== "NONE") out.push({ key: `p:${v.project.id}`, label: v.project.name, muted: muted.has(`p:${v.project.id}`) });
    for (const t of v.topics) out.push({ key: `t:${t.id}`, label: `${v.project.name} › ${t.name}`, muted: muted.has(`t:${t.id}`) });
  }
  return out;
}

/**
 * „Hier nicht erinnern“ ein/aus für einen Ort, den die Person sieht.
 * Nicht mehr sichtbare Orte fallen beim Speichern aus der Liste.
 */
export async function setPlaceMuted(actor: Actor, rawKey: string, muted: boolean): Promise<void> {
  requireSession(actor);
  const key = placeKey.parse(rawKey);
  const places = await listMutablePlaces(actor);
  if (!places.some((p) => p.key === key)) throw new NotFoundError("Ort nicht gefunden.");
  const visible = new Set(places.map((p) => p.key));
  const current = (await getReminderPrefs(actor.userId)).mutedPlaces.filter((k) => visible.has(k) && k !== key);
  const next = muted ? [...current, key] : current;
  await prisma.reminderSettings.upsert({
    where: { userId: actor.userId },
    create: { userId: actor.userId, mutedPlaces: next },
    update: { mutedPlaces: next },
  });
}
