/**
 * Text der Mitteilung „Wieder da“ (rein, tests/resurface/when.test.ts).
 * Gleiches Format wie die Erinnerungen (lib/reminders/plan.ts, PushMessage);
 * ohne „Inhalt in der Mitteilung zeigen“ neutral.
 */
import type { PushMessage } from "@/lib/reminders/plan";

import type { ResurfaceSourceType } from "./service";

export type ResurfaceMessageItem = { type: ResurfaceSourceType; id: string; title: string; href: string; placeLabel: string };

const KIND_LABEL = { NOTE: "Notiz", BOOKMARK: "Link", FILE: "Datei" } as const satisfies Record<ResurfaceSourceType, string>;

const TITLE_MAX = 120;
const BODY_LINES = 4;

function cut(s: string, max: number): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** Anker des Abschnitts auf der Übersicht. */
export const RESURFACE_ANCHOR = "/#wieder-da";

export function composeResurfaceMessage(items: readonly ResurfaceMessageItem[], showContent: boolean): PushMessage | null {
  if (items.length === 0) return null;
  if (!showContent) {
    return { title: "Digital Brain", body: items.length === 1 ? "Ein Eintrag ist wieder da." : `${items.length} Einträge sind wieder da.`, url: RESURFACE_ANCHOR, tag: "db-wieder-da" };
  }
  if (items.length === 1) {
    const it = items[0];
    return {
      title: cut(`Wieder da: ${it.title}`, TITLE_MAX),
      body: `${KIND_LABEL[it.type]} · ${it.placeLabel}`,
      url: it.href,
      tag: `db-wieder-${it.id}`,
    };
  }
  const lines = items.slice(0, BODY_LINES).map((it) => `• ${cut(it.title, 80)}`);
  if (items.length > BODY_LINES) lines.push(`… und ${items.length - BODY_LINES} weitere`);
  return { title: `Wieder da: ${items.length} Einträge`, body: lines.join("\n"), url: RESURFACE_ANCHOR, tag: "db-wieder-da" };
}
