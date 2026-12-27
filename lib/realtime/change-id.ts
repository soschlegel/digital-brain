/**
 * Kennung einer einzelnen Änderung: Der Browser denkt sie sich aus und gibt
 * sie seiner Server Action mit, `publish` legt sie in den Umschlag jedes
 * Ereignisses, das dabei entsteht. So erkennt genau der Tab, der die Änderung
 * ausgelöst hat, sein eigenes Ereignis wieder (components/realtime/own-changes.ts).
 * Die Versionsnummer taugt dafür nicht: Anmerkungen und „Checkliste“ melden
 * `note.updated` mit unveränderter Version.
 *
 * Nur eine Zufallskennung, keine Berechtigung und kein Bezug zur Person;
 * andere Empfänger ignorieren sie.
 */
import { AsyncLocalStorage } from "node:async_hooks";

import { z } from "zod";

const store = new AsyncLocalStorage<string>();
const changeIdInput = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);

/** `fn` ausführen; Ereignisse daraus tragen die Kennung. Unbrauchbare Werte vom Browser gelten als fehlend. */
export function withChangeId<T>(raw: unknown, fn: () => Promise<T>): Promise<T> {
  const parsed = changeIdInput.safeParse(raw);
  return parsed.success ? store.run(parsed.data, fn) : fn();
}

export function currentChangeId(): string | undefined {
  return store.getStore();
}
