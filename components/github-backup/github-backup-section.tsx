/**
 * Abschnitt „Sicherung nach GitHub“ auf der Übersicht eines Projekts bzw.
 * Topics (lib/github-backup). Sichtbar für alle mit Leserecht, sobald ein
 * Ziel eingerichtet ist (wer liest, soll wissen, dass Inhalte nach GitHub
 * gehen), und für alle, die einrichten dürfen. „Jetzt sichern“ ab EDITOR,
 * Einrichten/Ändern/Entfernen nur für Verwalter (private Projekte: nur der
 * Eigentümer). Die Dienste prüfen jede Aktion erneut.
 */
import { removeGithubBackupAction, runGithubBackupAction, saveGithubBackupAction } from "@/app/(app)/projekte/github-backup-actions";
import { HelpLink } from "@/components/HelpLink";
import { ChevronIcon, CloudIcon } from "@/components/shell/icons";
import { RowIcon } from "@/components/ui/rows";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/components/labels";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import type { Actor } from "@/lib/access";
import { getGithubBackup, type GithubBackupTargetView } from "@/lib/github-backup/service";

function LastRun({ t }: { t: GithubBackupTargetView }) {
  if (t.state === "running") return <p className="text-sm">Sicherung läuft …</p>;
  const queued = t.state === "queued" ? <p className="text-sm">Sicherung ist eingereiht …</p> : null;
  if (t.status === "NEVER") {
    return (
      <>
        {queued}
        <p className="text-sm text-muted">Noch nicht gesichert.</p>
      </>
    );
  }
  if (t.status === "FAILED") {
    return (
      <>
        {queued}
        <p className="text-sm text-danger" role="status" data-testid="github-backup-error">
          Letzte Sicherung am {formatDateTime(t.lastRunAt)} fehlgeschlagen: {t.lastError}
        </p>
        {t.lastSuccessAt && <p className="text-xs text-muted">Zuletzt erfolgreich: {formatDateTime(t.lastSuccessAt)}</p>}
      </>
    );
  }
  return (
    <>
      {queued}
      <p className="text-sm" role="status" data-testid="github-backup-ok">
        Gesichert am {formatDateTime(t.lastRunAt)} —{" "}
        {t.lastChanged ? (
          <>
            neuer Commit <code className="font-mono text-xs">{t.lastCommit?.slice(0, 10)}</code>
          </>
        ) : (
          <>keine Änderungen seit dem letzten Stand</>
        )}
      </p>
      {t.lastSkippedCount > 0 && (
        <div className="text-sm text-danger">
          {t.lastSkippedCount} Datei(en) über 100 MB ausgelassen (zu groß für GitHub):
          <ul className="ml-5 list-disc break-all">
            {t.lastSkipped.map((p) => (
              <li key={p} className="font-mono text-xs">
                {p}
              </li>
            ))}
            {t.lastSkippedCount > t.lastSkipped.length && <li>… und {t.lastSkippedCount - t.lastSkipped.length} weitere</li>}
          </ul>
        </div>
      )}
    </>
  );
}

export async function GithubBackupSection({ actor, projectId, topicId, kind }: { actor: Actor; projectId: string; topicId?: string; kind: "Projekt" | "Topic" }) {
  const view = await getGithubBackup(actor, { projectId, topicId });
  const t = view.target;
  if (!t && !view.canConfigure) return null;
  const idPrefix = topicId ? "gh-topic" : "gh-project";
  const place = topicId ?? null;
  return (
    // Eingeklappt: Die Sicherung ist eine Nebensache der Übersicht. Nur ein
    // fehlgeschlagener Lauf klappt sie von selbst auf.
    // Eine Zeile der Liste „Export und Sicherung“; aufgeklappt Ziel, Stand und Einrichtung.
    <li>
    <details className="group" data-testid="github-backup" open={t?.status === "FAILED"}>
      <summary className="flex cursor-pointer list-none items-center gap-3.5 px-4 py-3 hover:bg-surface-2/60 [&::-webkit-details-marker]:hidden">
        <RowIcon>
          <CloudIcon size={18} />
        </RowIcon>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[0.9375rem] font-medium">Sicherung nach GitHub</span>
          <span className={`text-[0.8125rem] ${t?.status === "FAILED" ? "text-danger" : "text-muted"}`} data-testid="github-backup-summary">
            {!t ? "nicht eingerichtet" : t.status === "FAILED" ? "letzter Lauf fehlgeschlagen" : t.lastSuccessAt ? `zuletzt ${formatDateTime(t.lastSuccessAt)}` : "eingerichtet"}
          </span>
        </span>
        <ChevronIcon className="text-muted transition-transform group-open:rotate-90" />
      </summary>
      <div className="flex flex-col gap-3 px-4 pb-4 pt-1 sm:pl-[4.25rem]">
      <LiveRefresh types={["github.backup"]} projectId={projectId} topicId={topicId ?? null} />
      <div className="flex justify-end">
        <HelpLink to="githubSicherung" compact />
      </div>
      <p className="muted text-sm">
        Eine Kopie {kind === "Projekt" ? "dieses Projekts (mit allen Topics, die die einrichtende Person lesen darf)" : "dieses Topics"} in einem privaten
        GitHub-Repo — wie der Export: Notizen als Markdown, Dateien im Original, Grafiken als Quelltext. Die Inhalte verlassen dabei diese Instanz Richtung
        GitHub. Nur in eine Richtung: Es gibt keine Wiederherstellung aus GitHub in die App.
      </p>

      {t && (
        <div className="flex flex-col gap-1" data-testid="github-backup-target">
          <p className="text-sm">
            Ziel:{" "}
            <a href={t.webUrl} target="_blank" rel="noopener noreferrer" className="link font-mono">
              {t.label}
            </a>{" "}
            · Branch <span className="font-mono">{t.branch}</span>
            {t.configuredBy && <span className="text-muted"> · eingerichtet von {t.configuredBy}</span>}
          </p>
          <LastRun t={t} />
        </div>
      )}

      {t && view.canRun && (
        <ActionForm action={runGithubBackupAction.bind(null, projectId, place)} submitLabel="Jetzt sichern" submitClassName="btn" resetOnSuccess={false}>
          {null}
        </ActionForm>
      )}

      {view.canConfigure && (
        <details className="flex flex-col gap-3" open={!t}>
          <summary className="cursor-pointer text-sm font-medium">{t ? "Ziel ändern" : "Ziel einrichten"}</summary>
          <div className="mt-2 flex flex-col gap-3">
            <ol className="ml-5 list-decimal text-sm text-muted">
              <li>Auf GitHub ein neues, <strong>privates</strong> Repo anlegen (am besten leer).</li>
              <li>
                Ein <strong>fein abgestuftes Token</strong> (Fine-grained personal access token) nur für dieses eine Repo erzeugen, Berechtigung{" "}
                <strong>Contents: Read and write</strong>, mit Ablaufdatum.
              </li>
              <li>Repo und Token hier eintragen. Vor dem Speichern und vor jeder Sicherung prüft die App, dass das Repo privat ist.</li>
            </ol>
            <ActionForm action={saveGithubBackupAction.bind(null, projectId, place)} submitLabel={t ? "Ziel speichern" : "Ziel einrichten"}>
              <div>
                <label className="label" htmlFor={`${idPrefix}-repo`}>
                  Repo <span className="font-normal text-muted">(besitzer/name oder https://github.com/besitzer/name)</span>
                </label>
                <input
                  id={`${idPrefix}-repo`}
                  name="repo"
                  required
                  maxLength={300}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="input"
                  defaultValue={t?.label}
                  placeholder="besitzer/sicherung"
                />
              </div>
              <div>
                <label className="label" htmlFor={`${idPrefix}-branch`}>
                  Branch
                </label>
                <input
                  id={`${idPrefix}-branch`}
                  name="branch"
                  maxLength={200}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="input"
                  defaultValue={t?.branch ?? "main"}
                />
              </div>
              <div>
                <label className="label" htmlFor={`${idPrefix}-token`}>
                  Zugriffstoken {t && <span className="font-normal text-muted">(leer lassen = bisheriges behalten)</span>}
                </label>
                <input
                  id={`${idPrefix}-token`}
                  name="token"
                  type="password"
                  autoComplete="off"
                  required={!t}
                  maxLength={400}
                  className="input"
                  placeholder={t ? "•••••••• (hinterlegt)" : ""}
                />
              </div>
            </ActionForm>
            {t && (
              <ActionForm
                action={removeGithubBackupAction.bind(null, projectId, place)}
                submitLabel="Ziel entfernen"
                submitClassName="btn-danger"
                confirm={`Sicherung nach ${t.label} entfernen? Das Repo auf GitHub bleibt unverändert; die App sichert nur nicht mehr dorthin.`}
              >
                {null}
              </ActionForm>
            )}
          </div>
        </details>
      )}
      </div>
    </details>
    </li>
  );
}
