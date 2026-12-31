"use client";

/**
 * Auswahl der Zugriffe eines API-Keys — gemeinsam für „Neuer Key“ und
 * „Key bearbeiten“. Feldnamen `scope:p:<projektId>` / `scope:t:<topicId>`
 * mit READ/WRITE (leer = kein Zugriff) und `transfer`; ausgewertet in
 * actions.ts (`scopesFromForm`), geprüft im Dienst (lib/auth/api-keys.ts).
 *
 * Speichern ersetzt die Zugriffe als Ganzes. Filter und Aufklappen blenden
 * deshalb nur aus (`hidden`, `<details>`) und hängen nie ein Feld aus: Ein
 * fehlendes Feld entzöge dem Key still das Recht.
 */
import { useEffect, useRef, useState } from "react";

import { ChevronIcon } from "@/components/shell/icons";
import type { TransferAccess } from "@/lib/access/types";

import { ACCESS_LABEL, matchTarget, selectionSummary, type Access, type LostScope, type ScopeTarget, type ScopeValues } from "./scopes";

const FIELD_PREFIX = "scope:";

function AccessSelect({ target, label, value, className = "" }: { target: string; label: string; value?: Access; className?: string }) {
  return (
    <select name={`${FIELD_PREFIX}${target}`} defaultValue={value ?? ""} className={`input w-32 py-1 ${className}`} aria-label={label}>
      <option value="">—</option>
      <option value="READ">Lesen</option>
      <option value="WRITE">Schreiben</option>
    </select>
  );
}

/** Tatsächliche Feldwerte aus dem DOM, auch aus ausgeblendeten Zeilen. */
function readValues(root: HTMLElement): ScopeValues {
  const values: Record<string, Access | ""> = {};
  for (const el of Array.from(root.querySelectorAll<HTMLSelectElement>(`select[name^="${FIELD_PREFIX}"]`))) {
    values[el.name.slice(FIELD_PREFIX.length)] = el.value as Access | "";
  }
  return values;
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
  const root = useRef<HTMLFieldSetElement>(null);
  // Die Felder selbst bleiben unkontrolliert (Zurücksetzen des Formulars);
  // hier steht nur ihr Abbild für Zusammenfassung und Aufklappen.
  const [values, setValues] = useState<ScopeValues>(selected ?? {});
  const [query, setQuery] = useState("");
  // Von Hand auf- oder zugeklappte Projekte; sonst entscheiden Suche und Rechte.
  const [toggled, setToggled] = useState<Readonly<Record<string, boolean>>>({});

  useEffect(() => {
    const form = root.current?.form;
    if (!form) return;
    const sync = () => {
      if (root.current) setValues(readValues(root.current));
    };
    // Vor der Hydration Gewähltes übernehmen.
    let timer = setTimeout(sync, 0);
    // `reset` kommt vor dem eigentlichen Zurücksetzen, deshalb erst danach
    // lesen. React setzt <form action> auch nach einer Fehlermeldung zurück.
    const onReset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        sync();
        setQuery("");
        setToggled({});
      }, 0);
    };
    form.addEventListener("reset", onReset);
    return () => {
      clearTimeout(timer);
      form.removeEventListener("reset", onReset);
    };
  }, []);

  const rows = targets.map((target) => ({ target, match: matchTarget(target, query) }));

  return (
    <fieldset ref={root} className="flex min-w-0 flex-col gap-2">
      <legend className="label">Zugriff</legend>
      <p className="muted">Ein Projekt-Recht gilt für alle Topics des Projekts. Ohne Auswahl hat der Key keinen Zugriff.</p>
      {targets.length === 0 ? (
        <p className="muted">Du hast noch keine Projekte.</p>
      ) : (
        <>
          {/* Ohne `name`: Der Suchtext gehört nicht ins Formular. */}
          <input
            type="search"
            className="input"
            aria-label="Projekt oder Topic suchen"
            placeholder="Projekt oder Topic suchen"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setToggled({});
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
            autoComplete="off"
            data-testid="scope-filter"
          />
          <p className="text-sm [overflow-wrap:anywhere]" aria-live="polite" data-testid="scope-summary">
            {selectionSummary(targets, values)}
          </p>
          {rows.every((r) => !r.match.visible) && <p className="muted">Kein Projekt oder Topic passt zur Suche.</p>}
          <ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2" data-testid="scope-targets">
            {rows.map(({ target: t, match }) => {
              const open = toggled[t.projectId] ?? (match.topicHit || t.topics.some((topic) => values[`t:${topic.id}`]));
              return (
                // `hidden` nur ohne Anzeige-Klasse (flex, grid) am selben Element: Die hätte Vorrang.
                <li
                  key={t.projectId}
                  hidden={!match.visible}
                  className="relative border-b border-line py-1"
                  data-testid="scope-project"
                  onChange={(e) => {
                    if (!(e.target instanceof HTMLSelectElement) || !root.current) return;
                    setValues(readValues(root.current));
                    // Wer hier gerade wählt, dem klappt die Liste nicht zu, wenn das letzte Recht entfällt.
                    if (e.target.name.startsWith(`${FIELD_PREFIX}t:`)) setToggled((prev) => ({ ...prev, [t.projectId]: true }));
                  }}
                >
                  {t.topics.length === 0 ? (
                    <p className="flex min-h-11 items-center pr-36 text-sm font-medium sm:min-h-9">
                      <span className="min-w-0 [overflow-wrap:anywhere]">{t.projectName}</span>
                    </p>
                  ) : (
                    <details
                      className="group"
                      open={open}
                      onToggle={(e) => {
                        // Auch Suche und Rechte klappen auf; nur eine Abweichung davon kam von Hand.
                        const now = e.currentTarget.open;
                        if (now !== open) setToggled((prev) => ({ ...prev, [t.projectId]: now }));
                      }}
                    >
                      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2 pr-36 text-sm sm:min-h-9 [&::-webkit-details-marker]:hidden">
                        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{t.projectName}</span>
                        <span className="inline-flex items-center gap-0.5 whitespace-nowrap text-xs text-muted">
                          <ChevronIcon size={12} className="transition-transform group-open:rotate-90" />
                          {t.topics.length === 1 ? "1 Topic" : `${t.topics.length} Topics`}
                        </span>
                      </summary>
                      <ul className="mb-1 mt-1 border-l border-line pl-3">
                        {t.topics.map((topic) => (
                          <li key={topic.id} hidden={!match.topicIds.has(topic.id)}>
                            <div className="flex items-center justify-between gap-2 py-0.5">
                              <span className="min-w-0 text-sm [overflow-wrap:anywhere]">{topic.name}</span>
                              <AccessSelect target={`t:${topic.id}`} label={`Zugriff auf Topic ${topic.name}`} value={selected?.[`t:${topic.id}`]} className="shrink-0" />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {/* Neben der Projektzeile, aber außerhalb von <summary>: Ein Klick auf das Feld soll nicht aufklappen. */}
                  <div className="absolute right-0 top-1 flex min-h-11 w-32 items-center sm:min-h-9">
                    {t.projectReadable ? (
                      <AccessSelect target={`p:${t.projectId}`} label={`Zugriff auf Projekt ${t.projectName}`} value={selected?.[`p:${t.projectId}`]} />
                    ) : (
                      <span className="text-xs text-muted">nur einzelne Topics</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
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
        Nur in Projekten mit „Schreiben“ am ganzen Projekt, die du selbst verwalten darfst. Umbenennen und Löschen geht damit nicht.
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
        Nur wo „Schreiben“ gewählt ist und du selbst bearbeiten darfst, nie in Spiegel. git push mit dem Key als Passwort geht
        unabhängig davon.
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
        Nur wo „Schreiben“ gewählt ist und wenn ein Admin „Zielseiten gespeicherter Links abrufen“ eingeschaltet hat. Der Server
        ruft dann öffentliche https-Adressen auf, die der Assistent wählt; nur einschalten, wenn du es brauchst.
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
