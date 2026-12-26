/**
 * Push-Ziel eines eigenen Repos (lib/git/push-mirror-service.ts):
 *  - `PushTargetStatus`: dezenter Stand auf der Repo-Seite (für alle mit
 *    Leserecht, sobald ein Ziel eingerichtet ist) mit den Knöpfen, die der
 *    Akteur nutzen darf.
 *  - `PushTargetSettings`: Abschnitt „Push-Ziel“ in den Repo-Einstellungen;
 *    Einrichten/Ändern/Entfernen nur für Verwalter.
 * Die Dienste prüfen jede Aktion erneut; das Token erscheint nie.
 */
import {
  forcePushTargetAction,
  pullFromTargetAction,
  pushToTargetAction,
  removePushTargetAction,
  savePushTargetAction,
} from "@/app/(app)/projekte/repo-actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { formatDateTime } from "@/components/labels";
import { Guide } from "@/components/ui/guide";
import type { PushTargetInfo, PushTargetView } from "@/lib/git/push-mirror-service";

function short(oid: string | null): string {
  return oid ? oid.slice(0, 8) : "—";
}

function StateLine({ t }: { t: PushTargetView }) {
  if (!t.enabled) return <span className="text-muted">ausgeschaltet</span>;
  if (t.state === "running") return <span>wird übertragen …</span>;
  const queued = t.state === "queued" ? <span className="text-muted"> · Übertragung eingereiht …</span> : null;
  switch (t.status) {
    case "NEVER":
      return <span className="text-muted">noch nicht übertragen{queued}</span>;
    case "OK":
      return (
        <span data-testid="push-target-ok">
          zuletzt übertragen {formatDateTime(t.lastSuccessAt)} · <code className="font-mono text-xs">{short(t.lastPushedCommit)}</code>
          {queued}
        </span>
      );
    case "BEHIND":
      return (
        <span className="text-danger" data-testid="push-target-behind">
          Ziel ist weiter als das Brain{queued}
        </span>
      );
    case "DIVERGED":
      return (
        <span className="text-danger" data-testid="push-target-diverged">
          Ziel weicht ab{queued}
        </span>
      );
    case "FAILED":
      return (
        <span className="text-danger" data-testid="push-target-failed">
          letzte Übertragung fehlgeschlagen{queued}
        </span>
      );
  }
}

/** Hinweise zur Abweichung bzw. zum Fehler, mit Link zum Pull Request bzw. zum Anlegen. */
function Details({ t }: { t: PushTargetView }) {
  return (
    <>
      {t.status === "FAILED" && t.lastError && (
        <p className="text-sm text-danger" role="status" data-testid="push-target-error">
          {formatDateTime(t.lastRunAt)}: {t.lastError}
        </p>
      )}
      {(t.status === "DIVERGED" || t.status === "BEHIND") && (
        <div className="flex flex-col gap-1 text-sm" data-testid="push-target-divergence">
          {t.status === "DIVERGED" && (
            <p>
              Am Ziel gibt es Commits, die im Brain fehlen — nichts wurde überschrieben.
              {t.sideBranch && (
                <>
                  {" "}
                  Der Brain-Stand liegt am Ziel im Branch <code className="font-mono text-xs">{t.sideBranch}</code>.
                </>
              )}
            </p>
          )}
          {t.divergenceNote && <p className="text-muted">{t.divergenceNote}</p>}
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            {t.pullRequestUrl && (
              <a href={t.pullRequestUrl} target="_blank" rel="noopener noreferrer" className="link" data-testid="push-target-pr">
                Pull Request ansehen
              </a>
            )}
            {t.actionUrl && (
              <a href={t.actionUrl} target="_blank" rel="noopener noreferrer" className="link" data-testid="push-target-action">
                {/github\.com/.test(t.actionUrl) ? "Pull Request anlegen" : /merge_requests/.test(t.actionUrl) ? "Merge Request anlegen" : "Ziel-Repo öffnen"}
              </a>
            )}
          </p>
        </div>
      )}
    </>
  );
}

/** Knöpfe je nach Recht: übertragen (EDITOR), holen (EDITOR, Web), erzwingen (Verwalter). */
function Buttons({ repoId, info }: { repoId: string; info: PushTargetInfo }) {
  const t = info.target;
  if (!t || info.archived) return null;
  const off = t.status === "DIVERGED" || t.status === "BEHIND";
  return (
    <div className="flex flex-wrap items-start gap-2" data-testid="push-target-buttons">
      {info.canRun && t.enabled && (
        <ActionForm action={pushToTargetAction.bind(null, repoId)} submitLabel="Jetzt übertragen" submitClassName="btn" className="inline-flex" resetOnSuccess={false}>
          {null}
        </ActionForm>
      )}
      {info.canPull && (
        <ActionForm action={pullFromTargetAction.bind(null, repoId)} submitLabel="Stand vom Ziel holen" submitClassName="btn" className="inline-flex" resetOnSuccess={false}>
          {null}
        </ActionForm>
      )}
      {info.canConfigure && off && (
        <ActionForm
          action={forcePushTargetAction.bind(null, repoId)}
          submitLabel="Brain-Stand erzwingen"
          submitClassName="btn-danger"
          className="inline-flex"
          resetOnSuccess={false}
          confirm={`Den Branch „${t.branch ?? ""}“ am Ziel mit dem Brain-Stand überschreiben? Commits, die nur am Ziel liegen, verschwinden dort aus dem Branch. Hat sich das Ziel seit der letzten Prüfung erneut geändert, bricht die App ab.`}
        >
          <input type="hidden" name="confirm" value="ja" />
        </ActionForm>
      )}
    </div>
  );
}

/** Dezenter Stand auf der Repo-Seite; nichts, solange kein Ziel eingerichtet ist. */
export function PushTargetStatus({ repoId, info }: { repoId: string; info: PushTargetInfo }) {
  const t = info.target;
  if (!t) return null;
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="push-target-status" data-status={t.status}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-muted">Push-Ziel:</span>
        {t.webUrl ? (
          <a href={t.webUrl} target="_blank" rel="noopener noreferrer" className="link break-all font-mono text-xs">
            {t.host}
          </a>
        ) : (
          <span className="break-all font-mono text-xs">{t.host}</span>
        )}
        <span className="text-muted">·</span>
        <StateLine t={t} />
      </p>
      <Details t={t} />
      <Buttons repoId={repoId} info={info} />
    </div>
  );
}

/** Abschnitt „Push-Ziel“ in den Einstellungen eines eigenen Repos. */
export function PushTargetSettings({ repoId, info, defaultBranch }: { repoId: string; info: PushTargetInfo; defaultBranch: string }) {
  const t = info.target;
  return (
    <section className="card flex flex-col gap-3" data-testid="push-target">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Push-Ziel</h3>
        <HelpLink to="pushZiel" compact />
      </div>
      <p className="muted text-sm">
        Überträgt den Standard-Branch <code className="font-mono text-xs">{defaultBranch}</code> nach jedem Schreiben ins Brain an ein anderes Git-Repo
        (GitHub, GitLab, Gitea, Codeberg oder einen eigenen Server, nur https). Andere Branches und Tags bleiben im Brain. Weicht das Ziel ab, überschreibt
        das Brain nichts, sondern legt seinen Stand in den Branch <code className="font-mono text-xs">brain/{defaultBranch}</code>.
      </p>
      {t ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm">
            Ziel: <span className="break-all font-mono text-xs">{t.url}</span>
            {t.username && <span className="text-muted"> · Benutzer {t.username}</span>}
            {t.configuredBy && <span className="text-muted"> · eingerichtet von {t.configuredBy}</span>}
          </p>
          <PushTargetStatus repoId={repoId} info={info} />
        </div>
      ) : (
        <p className="text-sm text-muted" data-testid="push-target-none">
          Kein Push-Ziel eingerichtet.{!info.canConfigure && " Einrichten können Verwalter dieses Ortes (in privaten Projekten der Eigentümer)."}
        </p>
      )}

      {info.canConfigure && (
        <>
          <Guide title="Anleitung: Ziel auf GitHub einrichten" testId="push-target-guide">
            <ol className="ml-5 list-decimal">
              <li>Auf GitHub ein Repo anlegen — am besten leer (ohne README), dann ist der erste Push ein einfacher Fast-Forward.</li>
              <li>
                Ein <strong>fein abgestuftes Token</strong> (Settings → Developer settings → Fine-grained tokens) nur für dieses Repo erzeugen:{" "}
                <strong>Contents: Read and write</strong>; optional <strong>Pull requests: Read and write</strong> — dann legt das Brain bei einer Abweichung
                den Pull Request selbst an. Mit Ablaufdatum.
              </li>
              <li>
                Hier die Adresse <code className="font-mono text-xs">https://github.com/besitzer/name.git</code> und das Token eintragen; Benutzername leer
                lassen.
              </li>
            </ol>
            <p className="text-muted">
              GitLab: Projekt-Token mit „write_repository“, Benutzername beliebig (z. B. <code>oauth2</code>). Gitea/Codeberg: Token mit Schreibrecht auf
              Repos und den eigenen Benutzernamen.
            </p>
          </Guide>
          <ActionForm action={savePushTargetAction.bind(null, repoId)} submitLabel={t ? "Push-Ziel speichern" : "Push-Ziel einrichten"} resetOnSuccess={false} requireChange={Boolean(t)}>
            <div>
              <label className="label" htmlFor="push-url">
                Adresse des Ziel-Repos <span className="font-normal text-muted">(nur https://, ohne Zugangsdaten)</span>
              </label>
              <input
                id="push-url"
                name="url"
                required
                maxLength={2000}
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="input"
                defaultValue={t?.url ?? ""}
                placeholder="https://github.com/besitzer/name.git"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="push-token">
                  Zugriffstoken {t?.hasToken && <span className="font-normal text-muted">(leer lassen = bisheriges behalten)</span>}
                </label>
                <input
                  id="push-token"
                  name="token"
                  type="password"
                  autoComplete="off"
                  maxLength={4000}
                  className="input"
                  placeholder={t?.hasToken ? "•••••••• (hinterlegt)" : ""}
                />
                {t?.hasToken && (
                  <label className="mt-1 flex items-center gap-1 text-xs">
                    <input type="checkbox" name="removeToken" /> Token entfernen
                  </label>
                )}
              </div>
              <div>
                <label className="label" htmlFor="push-user">
                  Benutzername <span className="font-normal text-muted">(nur, wenn der Server ihn verlangt)</span>
                </label>
                <input
                  id="push-user"
                  name="username"
                  maxLength={200}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="off"
                  className="input"
                  defaultValue={t?.username ?? ""}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="enabled" defaultChecked={t ? t.enabled : true} /> Eingeschaltet (nach jedem Schreiben übertragen)
            </label>
          </ActionForm>
          {t && (
            <ActionForm
              action={removePushTargetAction.bind(null, repoId)}
              submitLabel="Push-Ziel entfernen"
              submitClassName="btn-danger"
              confirm="Push-Ziel entfernen? Das Ziel-Repo bleibt unverändert; das Brain überträgt nur nicht mehr dorthin."
            >
              {null}
            </ActionForm>
          )}
        </>
      )}
    </section>
  );
}
