/**
 * Verwaiste Anmerkungen in der gelesenen Notiz: Ihre Aufgabenzeile wurde
 * entfernt oder ganz neu geschrieben (lib/tasks/remarks.ts). Nur sichtbar,
 * wenn es welche gibt; zuordnen und löschen nur mit Schreibrecht.
 */
import { assignRemarkAction, deleteRemarkAction } from "@/app/(app)/projekte/task-actions";
import { ActionForm } from "@/components/action-form";
import { serverCodeRenderer } from "@/components/content/code-block-server";
import { Markdown } from "@/components/content/markdown";
import { HelpLink } from "@/components/HelpLink";
import type { Actor } from "@/lib/access";
import { ORPHAN_REMARKS_ANCHOR } from "@/lib/tasks/links";
import { listOrphanRemarks } from "@/lib/tasks/remarks";
import { listTasks } from "@/lib/tasks/service";

export async function OrphanRemarks({ actor, note }: { actor: Actor; note: { id: string; canEdit: boolean } }) {
  const remarks = await listOrphanRemarks(actor, note.id);
  if (remarks.length === 0) return null;
  const free = note.canEdit ? (await listTasks(actor, { noteId: note.id, status: "all", limit: 1000 })).filter((t) => !t.hasRemark).sort((a, b) => a.line - b.line) : [];
  return (
    <section className="card flex min-w-0 flex-col gap-3" aria-labelledby={ORPHAN_REMARKS_ANCHOR} data-testid="orphan-remarks">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={ORPHAN_REMARKS_ANCHOR} className="scroll-mt-20 font-semibold">
          Anmerkungen ohne Aufgabe <span className="font-normal text-muted">({remarks.length})</span>
        </h3>
        <HelpLink to="aufgabeAnmerkung" className="text-xs" />
      </div>
      <p className="muted">Die Aufgabe dazu wurde in der Notiz gelöscht oder ganz neu geschrieben. Die Anmerkung ist noch da.</p>
      <ul className="flex min-w-0 flex-col divide-y divide-line">
        {remarks.map((r) => (
          <li key={r.id} className="flex min-w-0 flex-col gap-3 py-3 first:pt-0 last:pb-0" data-testid="orphan-remark">
            <p className="text-sm text-muted [overflow-wrap:anywhere]">
              Früher bei: <span className="font-medium text-ink">{r.taskText}</span>
            </p>
            <details>
              <summary className="cursor-pointer select-none py-3 text-sm sm:py-1">Anmerkung zeigen</summary>
              <div className="min-w-0 pt-2">
                <Markdown diagrams renderCode={serverCodeRenderer}>
                  {r.content}
                </Markdown>
              </div>
            </details>
            {note.canEdit && (
              <div className="flex flex-wrap items-end gap-3">
                {free.length > 0 && (
                  <ActionForm action={assignRemarkAction.bind(null, r.id)} submitLabel="Zuordnen" submitClassName="btn" className="flex min-w-0 flex-1 flex-wrap items-end gap-3">
                    <label className="flex min-w-0 flex-1 basis-60 flex-col gap-1 text-xs text-muted">
                      Aufgabe in dieser Notiz
                      <select name="taskId" className="input min-w-0 text-ink" required defaultValue="">
                        <option value="" disabled>
                          Aufgabe wählen …
                        </option>
                        {free.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.done ? "✓ " : ""}
                            {t.text}
                          </option>
                        ))}
                      </select>
                    </label>
                  </ActionForm>
                )}
                <ActionForm action={deleteRemarkAction.bind(null, r.id)} submitLabel="Löschen" submitClassName="btn-danger" confirm={`Anmerkung zu „${r.taskText}“ endgültig löschen?`}>
                  {null}
                </ActionForm>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
