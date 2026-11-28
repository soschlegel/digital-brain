import { ZodError } from "zod";

import { isAppError } from "@/lib/errors";

/** Rückgabe aller Server Actions mit Formular (useActionState). */
export type ActionState = {
  ok: boolean;
  error?: string;
  message?: string;
  /** Einmalig anzuzeigender Wert (z. B. neuer API-Key im Klartext). */
  secret?: string;
  /** Zählt hoch, damit Formulare nach Erfolg zurückgesetzt werden können. */
  seq?: number;
};

export const initialActionState: ActionState = { ok: false };

/** Fachliche Fehler und Eingabefehler werden zur Meldung, alles andere fliegt weiter. */
export function errorMessage(err: unknown): string | null {
  if (isAppError(err)) return err.message;
  if (err instanceof ZodError) return err.issues.map((i) => i.message).join(" ");
  return null;
}

export async function runAction(fn: () => Promise<Partial<ActionState> | void>): Promise<ActionState> {
  try {
    const res = await fn();
    return { ok: true, seq: Date.now(), ...(res ?? {}) };
  } catch (err) {
    const msg = errorMessage(err);
    if (msg === null) throw err;
    return { ok: false, error: msg, seq: Date.now() };
  }
}

/** Formularfeld als String ("" wenn fehlend). */
export function field(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === "string" ? v : "";
}
