/**
 * Auswahl der Zugriffe eines API-Keys — gemeinsam für „Neuer Key“ und
 * „Key bearbeiten“. Feldnamen `scope:p:<projektId>` / `scope:t:<topicId>`
 * mit READ/WRITE (leer = kein Zugriff) und `transfer`; ausgewertet in
 * actions.ts (`scopesFromForm`), geprüft im Dienst (lib/auth/api-keys.ts).
 * Ohne Hooks, damit Server- und Client-Komponenten sie nutzen können.
 */
import type { TransferAccess } from "@/lib/access/types";

export type ScopeTarget = {
  projectId: string;
  projectName: string;
  /** Darf der Nutzer Inhalte am Projekt selbst lesen? */
  projectReadable: boolean;
  topics: Array<{ id: string; name: string }>;
};

type Access = "READ" | "WRITE";

/** Ein Scope, dessen Ziel der Nutzer nicht mehr lesen darf — nur zur Anzeige, wird beim Speichern entfernt. */
export type LostScope = { label: string; access: Access };

export const ACCESS_LABEL: Record<Access, string> = { READ: "Lesen", WRITE: "Schreiben" };

function AccessSelect({ name, label, value }: { name: string; label: string; value?: Access }) {
  return (
    <select name={name} defaultValue={value ?? ""} className="input w-auto py-1" aria-label={label}>
      <option value="">—</option>
      <option value="READ">Lesen</option>
      <option value="WRITE">Schreiben</option>
    </select>
  );
}

export function ScopePicker({
  targets,
  selected,
  lost = [],
}: {
  targets: ScopeTarget[];
  /** Vorauswahl: `p:<projektId>` bzw. `t:<topicId>` → Zugriff. */
  selected?: Readonly<Record<string, Access>>;
  lost?: LostScope[];
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="label">Zugriff</legend>
      <p className="muted">Ein Projekt-Recht gilt für alle Topics des Projekts. Ohne Auswahl hat der Key keinen Zugriff.</p>
      {targets.length === 0 && <p className="muted">Du hast noch keine Projekte.</p>}
      {targets.map((t) => (
        <div key={t.projectId} className="rounded-md border border-line p-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">{t.projectName}</span>
            {t.projectReadable ? (
              <AccessSelect name={`scope:p:${t.projectId}`} label={`Zugriff auf Projekt ${t.projectName}`} value={selected?.[`p:${t.projectId}`]} />
            ) : (
              <span className="text-xs text-muted">nur einzelne Topics</span>
            )}
          </div>
          {t.topics.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1 border-l border-line pl-3">
              {t.topics.map((topic) => (
                <li key={topic.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm">{topic.name}</span>
                  <AccessSelect name={`scope:t:${topic.id}`} label={`Zugriff auf Topic ${topic.name}`} value={selected?.[`t:${topic.id}`]} />
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      {lost.length > 0 && (
        <div className="rounded-md border border-danger/40 p-2" data-testid="lost-scopes">
          <p className="text-sm font-medium">Kein Zugriff mehr</p>
          <p className="muted text-xs">
            Auf diese Ziele hast du selbst keinen Zugriff mehr — der Key also auch nicht. Beim Speichern werden sie entfernt.
          </p>
          <ul className="mt-1 flex flex-col gap-1">
            {lost.map((l) => (
              <li key={l.label} className="text-sm text-muted line-through">
                {l.label}: {ACCESS_LABEL[l.access]}
              </li>
            ))}
          </ul>
        </div>
      )}
    </fieldset>
  );
}

/** Schalter `topicCreate` (Standard aus): Key darf per MCP Topics anlegen. */
export function TopicCreateToggle({ id, checked = false }: { id: string; checked?: boolean }) {
  return (
    <div>
      <label className="flex items-center gap-2 text-sm" htmlFor={id}>
        <input id={id} type="checkbox" name="topicCreate" value="on" defaultChecked={checked} />
        Darf Topics anlegen
      </label>
      <p className="muted mt-1 text-xs">
        Der KI-Assistent darf neue Topics anlegen — nur in Projekten, für die oben „Schreiben“ am ganzen Projekt gewählt ist
        und die du selbst verwalten darfst. Umbenennen, Löschen und Mitglieder bleiben der Web-App vorbehalten.
      </p>
    </div>
  );
}

/** Schalter `repoWrite` (Standard aus): Key darf per MCP in Repos committen (Regel 5b). */
export function RepoWriteToggle({ id, checked = false }: { id: string; checked?: boolean }) {
  return (
    <div>
      <label className="flex items-center gap-2 text-sm" htmlFor={id}>
        <input id={id} type="checkbox" name="repoWrite" value="on" defaultChecked={checked} />
        Darf in Repos schreiben (Commits)
      </label>
      <p className="muted mt-1 text-xs">
        Der KI-Assistent darf Dateien direkt in eigene Repos committen — nur dort, wo oben „Schreiben“ gewählt ist und du selbst
        bearbeiten darfst; nie in Spiegel. Ohne diesen Schalter bleiben Repos für den Assistenten schreibgeschützt (git push mit
        dem Key als Passwort geht unabhängig davon).
      </p>
    </div>
  );
}

/** Schalter `fileFromUrl` (Standard aus): Key darf per MCP Dateien von Adressen laden lassen (Regel 5c). */
export function FileFromUrlToggle({ id, checked = false }: { id: string; checked?: boolean }) {
  return (
    <div>
      <label className="flex items-center gap-2 text-sm" htmlFor={id}>
        <input id={id} type="checkbox" name="fileFromUrl" value="on" defaultChecked={checked} />
        Darf Dateien von Adressen laden
      </label>
      <p className="muted mt-1 text-xs">
        Der KI-Assistent darf eine Datei von einer öffentlichen https-Adresse direkt hier ablegen lassen — nur dort, wo oben
        „Schreiben“ gewählt ist, und nur, wenn ein Admin „Zielseiten gespeicherter Links abrufen“ eingeschaltet hat. Der Server
        ruft dafür eine Adresse auf, die der Assistent wählt; schalte das nur ein, wenn du es brauchst.
      </p>
    </div>
  );
}

export function TransferSelect({ id, value = "NONE" }: { id: string; value?: TransferAccess }) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        Transfer (persönliche Ablage)
      </label>
      <select id={id} name="transfer" defaultValue={value} className="input">
        <option value="NONE">Aus</option>
        <option value="SEND">Ablegen (Texte an deine Geräte schicken)</option>
        <option value="READ_SEND">Lesen und ablegen</option>
      </select>
      <p className="muted mt-1 text-xs">
        Unabhängig von den Projekten oben. „Lesen“ gibt dem KI-Assistenten Einblick in alles, was du gerade in den Transfer gelegt hast.
      </p>
    </div>
  );
}
