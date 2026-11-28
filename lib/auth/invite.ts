/**
 * Einladungs-Regeln (rein): Wer darf sich anmelden?
 * Nur Nutzer, die ein Admin vorher angelegt hat; kein automatisches Anlegen.
 */
import { z } from "zod";

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Ungültige E-Mail-Adresse.")).pipe(z.string().max(254));

export function normalizeEmail(raw: string | null | undefined): string | null {
  const parsed = emailSchema.safeParse(raw ?? "");
  return parsed.success ? parsed.data : null;
}

export type SignInDecision = { ok: true } | { ok: false; reason: "no-email" | "unverified" | "not-invited" | "blocked" };

/**
 * Entscheidung für eine Anmeldung.
 * - `emailVerified`: Bestätigt der Anbieter die Adresse? (Google:
 *   `email_verified`; GitHub liefert nur bestätigte Adressen.) false lehnt ab.
 * - `known`: der vorhandene Nutzer mit dieser E-Mail oder null.
 */
export function decideSignIn(input: {
  email: string | null | undefined;
  emailVerified: boolean;
  known: { status: "INVITED" | "ACTIVE" | "BLOCKED" } | null;
}): SignInDecision {
  const email = normalizeEmail(input.email);
  if (!email) return { ok: false, reason: "no-email" };
  if (!input.emailVerified) return { ok: false, reason: "unverified" };
  if (!input.known) return { ok: false, reason: "not-invited" };
  if (input.known.status === "BLOCKED") return { ok: false, reason: "blocked" };
  return { ok: true };
}
