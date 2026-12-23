/**
 * Daten der Schnelleingabe auf „/“ — für die volle und die ruhige
 * Startansicht dieselben (Ziele mit Schreibrecht, fester Eingang, gemerkte
 * Art und gemerktes Ziel, Fokus über `?schnellnotiz=1`, Knopf „Diktieren“
 * hervorgehoben über `&sprache=1`). Nur auf dem Server.
 */
import { cookies } from "next/headers";

import type { Actor } from "@/lib/access";
import { getCaptureInbox } from "@/lib/capture/settings";
import { listNoteTargets, parseQuickKind, QUICK_NOTE_KIND_COOKIE, QUICK_NOTE_TARGET_COOKIE } from "@/lib/overview/service";
import { loadWritableChoices } from "@/lib/places/choices";

export async function loadQuickNoteProps(actor: Actor, sp: { schnellnotiz?: string; sprache?: string }) {
  const [targets, places, capture] = await Promise.all([
    listNoteTargets(actor),
    loadWritableChoices(actor, "colon"),
    // Schnelleingang: fester Eingang (nur wenn dort noch Schreibrecht besteht).
    getCaptureInbox(actor).catch(() => ({ state: "none" as const })),
  ]);
  const jar = await cookies();
  const remembered = jar.get(QUICK_NOTE_TARGET_COOKIE)?.value ?? "";
  const defaultKind = parseQuickKind(jar.get(QUICK_NOTE_KIND_COOKIE)?.value);
  const defaultTarget = targets.some((t) => t.value === remembered) ? remembered : (targets[0]?.value ?? "");
  // Verknüpfung „Schnellnotiz“ der installierten App (app/manifest.ts) und „Neu“ unten: Textfeld gleich im Fokus.
  const focusQuickNote = Boolean(sp.schnellnotiz);
  // Verknüpfung „Diktieren“: Knopf hervorheben. Automatisch starten geht nicht verlässlich —
  // die Erkennung braucht einen Tipp der Person, und das Öffnen über die Verknüpfung zählt nicht als solcher.
  const dictateNow = sp.sprache === "1";
  return { targets, places, capture, defaultTarget, defaultKind, focusQuickNote, dictateNow };
}

export type QuickNoteProps = Awaited<ReturnType<typeof loadQuickNoteProps>>;
