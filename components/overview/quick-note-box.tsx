/**
 * Schnelleingabe auf „/“ (volle und ruhige Startansicht): dieselbe
 * `QuickNote` mit festem Eingang, Mikrofon und Umschalter Notiz | Aufgabe;
 * ohne Schreibrecht ein Hinweis. Daten aus `loadQuickNoteProps`.
 */
import { quickNoteAction, startVoiceNoteAction, undoCaptureAction } from "@/app/(app)/overview-actions";

import { QuickNote } from "./quick-note";
import type { QuickNoteProps } from "./quick-note-props";

export function QuickNoteBox({ q, similar }: { q: QuickNoteProps; similar: boolean }) {
  if (q.targets.length === 0) {
    return <p className="muted">Du hast nirgends Schreibrecht — Notizen lassen sich nur in Projekten mit Recht „Bearbeiten“ anlegen.</p>;
  }
  const { capture } = q;
  return (
    <QuickNote
      key={q.recordNow ? "sprache" : q.focusQuickNote ? "fokus" : "normal"}
      action={quickNoteAction}
      inbox={capture.state === "ok" ? { value: capture.target, label: capture.label, projectId: capture.projectId, topicId: capture.topicId } : null}
      undo={capture.state === "ok" ? undoCaptureAction : null}
      voice={q.voice ? { start: startVoiceNoteAction, autoStart: q.recordNow } : null}
      targets={q.targets.map((t) => ({ value: t.value, label: t.label }))}
      places={q.places}
      defaultTarget={q.defaultTarget}
      defaultKind={q.defaultKind}
      autoFocus={q.focusQuickNote}
      similar={similar}
      collapsible
    />
  );
}
