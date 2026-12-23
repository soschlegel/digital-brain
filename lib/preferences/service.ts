/**
 * Persönliche Einstellungen der Oberfläche (docs/komponenten/oberflaeche.md):
 * Farbschema, Punkte der Navigation, Reihenfolge der Projekte. Je Person in
 * `UserPreference`; fehlt die Zeile, gelten die Standardwerte. Rein
 * persönlich — kein Audit, keine Rechte an Inhalten. Nur über eine
 * Web-Sitzung änderbar (API-Keys haben hier nichts zu suchen).
 */
import { cache } from "react";
import { z } from "zod";

import type { Actor } from "@/lib/access";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { NAV_ITEMS, NAV_KEYS, navKeyField, toggleNav, type NavKey } from "./nav";
import { startViewField, startViewOf, type StartView } from "./start-view";
import { PROJECT_ORDERS, THEMES, projectOrderField, themeField, type ProjectOrder, type Theme } from "./theme";

export type Preferences = { theme: Theme; navHidden: NavKey[]; navShown: NavKey[]; projectOrder: ProjectOrder };

export const DEFAULT_PREFERENCES: Preferences = { theme: "system", navHidden: [], navShown: [], projectOrder: "alphabetisch" };

/** Schalter: echtes boolean (Server Action) oder „1“/„0“ aus einem Formular ohne JavaScript. */
const onField = z.union([z.boolean(), z.enum(["0", "1"]).transform((v) => v === "1")]);

const isNavKey =(k: string): k is NavKey => (NAV_KEYS as readonly string[]).includes(k);

/** Gespeicherte Werte tolerant lesen: Unbekanntes (alte Schlüssel, Handarbeit) fällt weg bzw. auf den Standard. */
function normalize(row: { theme: string; navHidden: string[]; navShown: string[]; projectOrder: string } | null): Preferences {
  if (!row) return DEFAULT_PREFERENCES;
  return {
    theme: (THEMES as readonly string[]).includes(row.theme) ? (row.theme as Theme) : "system",
    navHidden: row.navHidden.filter(isNavKey),
    navShown: row.navShown.filter(isNavKey),
    projectOrder: (PROJECT_ORDERS as readonly string[]).includes(row.projectOrder) ? (row.projectOrder as ProjectOrder) : "alphabetisch",
  };
}

export async function getPreferences(userId: string): Promise<Preferences> {
  return normalize(await prisma.userPreference.findUnique({ where: { userId } }));
}

function requireWeb(actor: Actor) {
  if (actor.kind !== "session") throw new AccessDeniedError();
}

async function save(userId: string, data: Partial<Preferences>): Promise<Preferences> {
  const row = await prisma.userPreference.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return normalize(row);
}

export async function setTheme(actor: Actor, raw: unknown): Promise<Theme> {
  requireWeb(actor);
  const theme = themeField.parse(raw);
  await save(actor.userId, { theme });
  return theme;
}

export async function setProjectOrder(actor: Actor, raw: unknown): Promise<ProjectOrder> {
  requireWeb(actor);
  const projectOrder = projectOrderField.parse(raw);
  await save(actor.userId, { projectOrder });
  return projectOrder;
}

/** Einen Punkt der Navigation ein- oder ausschalten. „Übersicht“ bleibt immer. */
export async function setNavItem(actor: Actor, rawKey: unknown, rawOn: unknown): Promise<Preferences> {
  requireWeb(actor);
  const key = navKeyField.parse(rawKey);
  const on = onField.parse(rawOn);
  if (NAV_ITEMS.find((it) => it.key === key)?.fixed && !on) throw new ValidationError("Die Übersicht lässt sich nicht ausblenden.");
  const current = await getPreferences(actor.userId);
  return save(actor.userId, toggleNav(current, key, on));
}

/** Posteingang: Verläufe zusammenfassen (Standard an). Bewusst nicht in `Preferences` — nur der Posteingang braucht es. */
export async function getMailThreads(userId: string): Promise<boolean> {
  const row = await prisma.userPreference.findUnique({ where: { userId }, select: { mailThreads: true } });
  return row?.mailThreads ?? true;
}

export async function setMailThreads(actor: Actor, rawOn: unknown): Promise<boolean> {
  requireWeb(actor);
  const mailThreads = onField.parse(rawOn);
  await prisma.userPreference.upsert({ where: { userId: actor.userId }, create: { userId: actor.userId, mailThreads }, update: { mailThreads } });
  return mailThreads;
}

export type StartPrefs = { startView: StartView; similarShown: boolean };

export const DEFAULT_START_PREFS: StartPrefs = { startView: "alles", similarShown: true };

/**
 * Startansicht und Schalter „Ähnliches anzeigen“ (Standard: volle Übersicht,
 * Ähnliches an). Bewusst nicht in `Preferences`: Das Layout liest beides auf
 * jeder Seite, die Einstellungsseiten der Navigation brauchen es nicht.
 */
export async function getStartPrefs(userId: string): Promise<StartPrefs> {
  const row = await prisma.userPreference.findUnique({ where: { userId }, select: { startView: true, similarShown: true } });
  return row ? { startView: startViewOf(row.startView), similarShown: row.similarShown } : DEFAULT_START_PREFS;
}

/**
 * Wie `getStartPrefs`, je Seitendarstellung einmal (React `cache`): Layout
 * (Zähler), Startseite und der Abschnitt „Ähnliches“ fragen sonst je einzeln.
 * Ein Fehler ergibt die Standardwerte — eine Einstellung darf keine Seite verhindern.
 */
export const startPrefsOfRender = cache(async (userId: string): Promise<StartPrefs> => getStartPrefs(userId).catch(() => DEFAULT_START_PREFS));

export async function setStartView(actor: Actor, raw: unknown): Promise<StartView> {
  requireWeb(actor);
  const startView = startViewField.parse(raw);
  await prisma.userPreference.upsert({ where: { userId: actor.userId }, create: { userId: actor.userId, startView }, update: { startView } });
  return startView;
}

export async function setSimilarShown(actor: Actor, rawOn: unknown): Promise<boolean> {
  requireWeb(actor);
  const similarShown = onField.parse(rawOn);
  await prisma.userPreference.upsert({ where: { userId: actor.userId }, create: { userId: actor.userId, similarShown }, update: { similarShown } });
  return similarShown;
}

/** Eigene Angaben fürs Profil (Name und E-Mail kommen vom Anmeldeanbieter). */
export async function getOwnProfile(actor: Actor) {
  requireWeb(actor);
  return prisma.user.findUniqueOrThrow({
    where: { id: actor.userId },
    select: { name: true, email: true, role: true, createdAt: true, lastLoginAt: true, totpEnabledAt: true },
  });
}
