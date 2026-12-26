/**
 * Eigene Änderungen dieses Tabs, damit ein Klick die Seite nur EINMAL lädt:
 * Die Server Action (`revalidatePath`) liefert die neu gerenderte Seite schon
 * in ihrer Antwort mit; das Ereignis, das dieselbe Änderung über den
 * Echtzeitkanal meldet, brächte nichts Neues. Andere Tabs und Geräte kennen
 * die Kennung nicht und laden wie bisher neu.
 *
 * Das Ereignis trifft oft VOR der Antwort ein. Deshalb steht hier der
 * Ausgang als Promise: `true` = die Seite zeigt die Änderung, `false` =
 * gescheitert oder ungewiss (z. B. Verbindung weg, nachdem gespeichert
 * wurde) — dann zählt das Ereignis doch.
 */
const outcomes = new Map<string, Promise<boolean>>();

/** So lange nach dem Ende gilt eine Kennung noch als eigene; danach lädt ein sehr spätes Ereignis eben neu. */
const KEEP_MS = 60_000;

function newChangeId(): string {
  // Nicht crypto.randomUUID: gibt es nur über https bzw. localhost.
  const part = () => Math.random().toString(36).slice(2, 12).padEnd(10, "0");
  return `${Date.now().toString(36)}-${part()}-${part()}`;
}

/**
 * Server Action mit einer neuen Kennung ausführen. Nur für Actions, die sie
 * an `withChangeId` weitergeben und bei Erfolg `revalidatePath` für die
 * offene Seite aufrufen.
 */
export async function runOwnChange<T extends { ok: boolean }>(action: (changeId: string) => Promise<T>): Promise<T> {
  const id = newChangeId();
  const result = action(id);
  outcomes.set(
    id,
    result.then(
      (r) => r.ok,
      () => false,
    ),
  );
  try {
    return await result;
  } finally {
    setTimeout(() => outcomes.delete(id), KEEP_MS);
  }
}

/** Ausgang der eigenen Änderung zu dieser Kennung; `null` = fremdes Ereignis. */
export function ownChangeOutcome(changeId: string | undefined): Promise<boolean> | null {
  return (changeId && outcomes.get(changeId)) || null;
}
