import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";

import type { ActionState } from "@/lib/action";

/**
 * Verbindungsabbruch bei Server Actions: Ohne Netz, bei einem Neustart des
 * Servers oder einer abgerissenen Antwort wirft der Aufruf im Browser. Fängt
 * das niemand, ersetzt React die ganze Seite durch die Fehlerseite — samt
 * Eingaben. Hier wird daraus eine Meldung an Ort und Stelle.
 *
 * Nach so einem Abbruch NICHT `router.refresh()` aufrufen: Next.js weicht bei
 * unerreichbarem Server auf ein volles Laden aus, übrig bleibt die Fehlerseite
 * des Browsers. Den wahren Stand holt `LiveRefresh` (Ereignis der eigenen
 * Änderung bzw. Wiederverbinden).
 */
export type FailureText = {
  /** Was (vermutlich) nicht geschehen ist. */
  result?: string;
  /** Was jetzt zu tun ist. */
  retry?: string;
};

/** Anlegen ist nicht wiederholbar: Kam nur die Antwort nicht an, stünde beim zweiten Versuch alles doppelt da. */
export const MAYBE_ADDED: FailureText = { result: "wahrscheinlich nicht gespeichert", retry: "Bitte kurz in der Liste nachsehen und dann erneut versuchen." };

/** Meldung zu einer geworfenen Server Action. Umleitungen und Ähnliches von Next.js fliegen weiter. */
export function actionFailure(err: unknown, { result = "nicht gespeichert", retry = "Bitte erneut versuchen." }: FailureText = {}): string {
  unstable_rethrow(err);
  // Neuer Stand der App ausgerollt, während diese Seite offen war: Erneut versuchen hilft nicht.
  if (unstable_isUnrecognizedActionError(err)) return `Die App wurde inzwischen aktualisiert – ${result}. Bitte die Seite neu laden.`;
  // Mit Kennung (`digest`) hat der Server geantwortet: ein Fehler dort, keine Frage der Verbindung.
  const reached = err instanceof Error && "digest" in err && typeof err.digest === "string";
  return `${reached ? "Fehler auf dem Server" : "Keine Verbindung"} – ${result}. ${retry}`;
}

export type FormAction<S extends ActionState> = (state: S, form: FormData) => Promise<S>;

/**
 * Formular-Action für `useActionState`, die einen Abbruch als `error` meldet.
 * Auf dem Server bleibt es die Server Action selbst, sonst ginge das Formular
 * ohne JavaScript nicht mehr (React schreibt ihre Kennung ins HTML).
 */
export function guardFormAction<S extends ActionState>(action: FormAction<S>, text?: FailureText): FormAction<S> {
  if (typeof window === "undefined") return action;
  return async (state, form) => {
    try {
      return await action(state, form);
    } catch (err) {
      const failed: ActionState = { ok: false, error: actionFailure(err, text), seq: Date.now() };
      return failed as S; // alle weiteren Felder der Zustände sind freiwillig
    }
  };
}

/** Antwortet der Server gerade? Vor einem `router.refresh()` ohne offene Echtzeitverbindung. */
export async function serverReachable(): Promise<boolean> {
  try {
    return (await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(5_000) })).ok;
  } catch {
    return false;
  }
}
