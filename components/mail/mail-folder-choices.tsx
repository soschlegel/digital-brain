"use client";

import { useState } from "react";

type Folder = { path: string; label: string; depth: number; hasChildren: boolean };

/**
 * Auswahl der Ordner bzw. Gmail-Labels aus der Liste des Servers (innerhalb
 * eines `ActionForm`): Häkchen je Ordner, bei Ordnern mit Unterordnern
 * zusätzlich „Unterordner einschließen“. Höchstens `max` — weitere Häkchen
 * sind dann gesperrt (der Server prüft die Grenze ebenfalls). Namen nur als
 * Text; verschachtelte eingerückt.
 */
export function MailFolderChoices({ folders, selected, max }: { folders: Folder[]; selected: Array<{ path: string; subfolders: boolean }>; max: number }) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(selected.map((s) => s.path)));
  const subDefault = new Set(selected.filter((s) => s.subfolders).map((s) => s.path));
  const full = chosen.size >= max;
  return (
    <div className="flex flex-col gap-1" data-testid="mail-folder-choices">
      <p className="text-xs text-muted">
        {chosen.size} von höchstens {max} gewählt.
      </p>
      <ul className="flex max-h-[28rem] flex-col overflow-y-auto rounded-md border border-line p-2">
        {folders.map((f) => {
          const on = chosen.has(f.path);
          return (
            <li key={f.path} className="flex flex-wrap items-center gap-x-4" style={{ paddingLeft: `${Math.min(f.depth, 6) * 1.25}rem` }}>
              <label className="flex min-h-11 items-center gap-2 text-sm [overflow-wrap:anywhere]">
                <input
                  type="checkbox"
                  name="folder"
                  value={f.path}
                  className="h-5 w-5"
                  defaultChecked={on}
                  disabled={!on && full}
                  aria-label={`Ordner ${f.label}`}
                  onChange={(e) => {
                    const next = new Set(chosen);
                    if (e.currentTarget.checked) next.add(f.path);
                    else next.delete(f.path);
                    setChosen(next);
                  }}
                />
                <span>{f.label}</span>
              </label>
              {on && f.hasChildren && (
                <label className="flex min-h-11 items-center gap-2 text-xs text-muted">
                  <input type="checkbox" name="subfolders" value={f.path} className="h-4 w-4" defaultChecked={subDefault.has(f.path)} aria-label={`Unterordner von ${f.label} einschließen`} />
                  Unterordner einschließen
                </label>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
