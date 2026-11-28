"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionForm } from "@/components/action-form";
import type { ActionState } from "@/lib/action";

/** Auswahl von Branch/Tag; navigiert zur selben Ansicht mit `?ref=`. */
export function RefSelect({
  current,
  branches,
  tags,
  hrefs,
}: {
  current: string;
  branches: string[];
  tags: string[];
  /** Zieladresse je Ref (vom Server gebaut, damit Pfad und Ansicht bleiben). */
  hrefs: Record<string, string>;
}) {
  const router = useRouter();
  const known = branches.includes(current) || tags.includes(current);
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted">Stand</span>
      <select
        className="input w-auto max-w-[16rem] py-1"
        aria-label="Branch oder Tag"
        data-testid="ref-select"
        value={current}
        onChange={(e) => {
          const target = hrefs[e.target.value];
          if (target) router.push(target);
        }}
      >
        {!known && <option value={current}>{current.length > 12 ? current.slice(0, 12) : current}</option>}
        {branches.length > 0 && (
          <optgroup label="Branches">
            {branches.map((b) => (
              <option key={`b:${b}`} value={b}>
                {b}
              </option>
            ))}
          </optgroup>
        )}
        {tags.length > 0 && (
          <optgroup label="Tags">
            {tags
              .filter((t) => !branches.includes(t))
              .map((t) => (
                <option key={`t:${t}`} value={t}>
                  {t}
                </option>
              ))}
          </optgroup>
        )}
      </select>
    </label>
  );
}

/** Nur lesbares Feld mit „Kopieren“. */
export function CopyField({ value, label, testId }: { value: string; label: string; testId?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <input readOnly value={value} aria-label={label} className="input font-mono text-xs" data-testid={testId} onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        className="btn whitespace-nowrap"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            },
            () => undefined,
          );
        }}
      >
        {copied ? "Kopiert" : "Kopieren"}
      </button>
    </div>
  );
}

const INTERVALS: Array<[number, string]> = [
  [0, "nur von Hand"],
  [15, "alle 15 Minuten"],
  [60, "stündlich"],
  [360, "alle 6 Stunden"],
  [1440, "täglich"],
];

export function IntervalSelect({ id, defaultValue }: { id: string; defaultValue: number | null }) {
  const value = defaultValue ?? 0;
  const options = INTERVALS.some(([v]) => v === value) ? INTERVALS : [...INTERVALS, [value, `alle ${value} Minuten`] as [number, string]];
  return (
    <select id={id} name="syncIntervalMinutes" className="input" defaultValue={String(value)}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

/** Formular „Neues Repo“: eigenes Repo oder Spiegel. */
export function NewRepoForm({ action }: { action: (state: ActionState, form: FormData) => Promise<ActionState> }) {
  const [kind, setKind] = useState<"HOSTED" | "MIRROR">("HOSTED");
  return (
    <ActionForm action={action} submitLabel="Repo anlegen" resetOnSuccess={false}>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="label">Art</legend>
        <label className="flex items-center gap-1">
          <input type="radio" name="kind" value="HOSTED" checked={kind === "HOSTED"} onChange={() => setKind("HOSTED")} />
          Eigenes Repo (clone/push)
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" name="kind" value="MIRROR" checked={kind === "MIRROR"} onChange={() => setKind("MIRROR")} />
          Spiegel eines externen Repos (nur lesen)
        </label>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="repo-name" className="label">
            Name
          </label>
          <input id="repo-name" name="name" className="input" required maxLength={100} />
        </div>
        <div>
          <label htmlFor="repo-slug" className="label">
            Kurzname (Teil der Git-Adresse, optional)
          </label>
          <input id="repo-slug" name="slug" className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={80} pattern="[a-z0-9][a-z0-9._\-]*" placeholder="aus dem Namen" />
        </div>
      </div>
      <div>
        <label htmlFor="repo-description" className="label">
          Beschreibung (optional)
        </label>
        <input id="repo-description" name="description" className="input" maxLength={1000} />
      </div>
      {kind === "HOSTED" ? (
        <div className="sm:w-1/2">
          <label htmlFor="repo-branch" className="label">
            Standard-Branch
          </label>
          <input id="repo-branch" name="defaultBranch" className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} defaultValue="main" maxLength={200} />
        </div>
      ) : (
        <>
          <div>
            <label htmlFor="repo-remote" className="label">
              Quell-URL (nur https://)
            </label>
            <input id="repo-remote" name="remoteUrl" className="input" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} required placeholder="https://github.com/…/….git" maxLength={2000} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="repo-token" className="label">
                Zugriffstoken (nur für private Quellen)
              </label>
              <input id="repo-token" name="accessToken" type="password" className="input" autoComplete="off" maxLength={4000} />
              <p className="mt-1 text-xs text-muted">Wird verschlüsselt gespeichert. Format „Token“ oder „Benutzer:Token“.</p>
            </div>
            <div>
              <label htmlFor="repo-interval" className="label">
                Abholen
              </label>
              <IntervalSelect id="repo-interval" defaultValue={60} />
            </div>
          </div>
        </>
      )}
    </ActionForm>
  );
}
