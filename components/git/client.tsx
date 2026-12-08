"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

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

/**
 * „ZIP importieren“: neues Repo aus einem ZIP oder neuer Commit in einem
 * vorhandenen eigenen Repo (Baum = ZIP-Inhalt). Sendet die Datei als
 * Datenstrom an PUT /api/repos/import; Prüfungen und Grenzen macht der Server.
 */
export function ZipImportForm({
  projectId,
  topicId,
  repos,
  maxBytes,
}: {
  projectId: string;
  topicId: string | null;
  /** Eigene Repos am Ort (keine Spiegel). */
  repos: Array<{ id: string; name: string }>;
  maxBytes: number;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  function pick(f: File | null) {
    setFile(f);
    setError(null);
    setStatus(null);
    if (!f) return;
    const base = f.name.replace(/\.zip$/i, "");
    if (!name.trim()) setName(base.slice(0, 100));
    setMessage(`ZIP-Import ${f.name}`.slice(0, 2000));
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    if (!file) return setError("Bitte eine ZIP-Datei wählen.");
    if (file.size > maxBytes) return setError(`Das ZIP ist größer als ${Math.round(maxBytes / 1024 / 1024)} MB.`);
    const form = new FormData(e.currentTarget);
    const q = new URLSearchParams({ fileName: file.name, message: message.trim() });
    if (mode === "existing") {
      q.set("repoId", String(form.get("repoId") ?? ""));
    } else {
      q.set("projectId", projectId);
      if (topicId) q.set("topicId", topicId);
      q.set("name", name.trim());
      const slug = String(form.get("slug") ?? "").trim();
      if (slug) q.set("slug", slug);
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/repos/import?${q.toString()}`, { method: "PUT", body: file, headers: { "Content-Type": "application/zip" } });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        href?: string;
        commit?: string;
        changed?: boolean;
        files?: number;
        folders?: number | null;
        abap?: { packages: number; objects: number } | null;
      };
      if (!res.ok) return setError(data.error ?? `Import fehlgeschlagen (${res.status}).`);
      const counts = `${data.files ?? 0} Dateien${data.folders != null ? ` in ${data.folders} Ordnern` : ""}${data.abap ? ` · ${data.abap.packages} Pakete, ${data.abap.objects} Objekte` : ""}`;
      if (data.changed === false) {
        setStatus(`Keine Änderungen — der Inhalt (${counts}) entspricht schon dem Stand im Repo.`);
        return;
      }
      setStatus(`Importiert: ${counts}.`);
      // Die Repo-Seite zeigt die Zusammenfassung, am Commit selbst gezählt.
      if (data.href) router.push(data.commit ? `${data.href}?importiert=${encodeURIComponent(data.commit)}` : data.href);
      router.refresh();
    } catch {
      setError("Verbindung fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" data-testid="zip-import-form">
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="label">Ziel</legend>
        <label className="flex items-center gap-1">
          <input type="radio" name="mode" value="new" checked={mode === "new"} onChange={() => setMode("new")} />
          Neues Repo
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" name="mode" value="existing" checked={mode === "existing"} disabled={repos.length === 0} onChange={() => setMode("existing")} />
          Neuer Stand in vorhandenem Repo
        </label>
      </fieldset>
      <div>
        <label htmlFor="zip-file" className="label">
          ZIP-Datei
        </label>
        <input id="zip-file" name="file" type="file" accept=".zip,application/zip" className="input" required onChange={(e) => pick(e.target.files?.[0] ?? null)} />
      </div>
      {mode === "new" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="zip-name" className="label">
              Name des Repos
            </label>
            <input id="zip-name" className="input" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label htmlFor="zip-slug" className="label">
              Kurzname (optional)
            </label>
            <input id="zip-slug" name="slug" className="input" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={80} pattern="[a-z0-9][a-z0-9._\-]*" placeholder="aus dem Namen" />
          </div>
        </div>
      ) : (
        <div className="sm:w-1/2">
          <label htmlFor="zip-repo" className="label">
            Repo
          </label>
          <select id="zip-repo" name="repoId" className="input">
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted">Der neue Stand ersetzt alle Dateien im Standard-Branch — was im ZIP fehlt, fällt weg (bleibt im Verlauf).</p>
        </div>
      )}
      <div>
        <label htmlFor="zip-message" className="label">
          Commit-Nachricht
        </label>
        <input id="zip-message" className="input" maxLength={2000} value={message} placeholder="ZIP-Import <Dateiname>" onChange={(e) => setMessage(e.target.value)} />
      </div>
      <p className="text-xs text-muted">
        Höchstens {Math.round(maxBytes / 1024 / 1024)} MB, 5 000 Dateien, entpackt 200 MB. Liegt alles in einem gemeinsamen Ordner, wird er weggelassen.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "Importiere …" : "ZIP importieren"}
        </button>
        {error && (
          <span role="alert" className="text-sm text-danger">
            {error}
          </span>
        )}
        {status && (
          <span role="status" className="text-sm text-muted" data-testid="zip-import-status">
            {status}
          </span>
        )}
      </div>
    </form>
  );
}

/**
 * Filter für den ABAP-Paketbaum (serverseitig gerendert, `<details>` je
 * Paket): wirkt über alle Ebenen. Treffer sind Objekte (`[data-abap-obj]`,
 * Name und Beschreibung) und Pakete (`[data-abap-pkg]`, Name, Ordner,
 * Beschreibung); ein passendes Paket zeigt seinen ganzen Inhalt. Pakete mit
 * Treffern darunter werden aufgeklappt, alles andere ausgeblendet. Leeres
 * Feld stellt den Ausgangszustand (aufgeklappt wie geliefert) wieder her.
 * Ohne JavaScript bleibt der Baum per `<details>` bedienbar.
 */
export function AbapTreeFilter({ targetId }: { targetId: string }) {
  const [value, setValue] = useState("");
  function apply(v: string) {
    setValue(v);
    const root = document.getElementById(targetId);
    if (!root) return;
    const needle = v.trim().toLowerCase();
    const pkgs = [...root.querySelectorAll<HTMLDetailsElement>("details[data-abap-pkg]")];
    const objs = [...root.querySelectorAll<HTMLElement>("[data-abap-obj]")];
    const groups = [...root.querySelectorAll<HTMLElement>("[data-abap-group]")];
    const empty = root.querySelector<HTMLElement>("[data-filter-empty]");
    if (!needle) {
      for (const o of objs) o.hidden = false;
      for (const g of groups) g.hidden = false;
      for (const p of pkgs) {
        p.hidden = false;
        p.open = p.dataset.defaultOpen === "1";
      }
      if (empty) empty.hidden = true;
      return;
    }
    const selfHit = new Set(pkgs.filter((p) => (p.dataset.pkgText ?? "").includes(needle)));
    const coveredBy = (el: HTMLElement) => {
      for (let a = el.parentElement?.closest<HTMLDetailsElement>("details[data-abap-pkg]"); a; a = a.parentElement?.closest<HTMLDetailsElement>("details[data-abap-pkg]")) {
        if (selfHit.has(a)) return true;
      }
      return false;
    };
    let shown = 0;
    for (const o of objs) {
      const hit = (o.dataset.filterText ?? "").includes(needle) || coveredBy(o);
      o.hidden = !hit;
      if (hit) shown++;
    }
    for (const g of groups) g.hidden = !g.querySelector("[data-abap-obj]:not([hidden])");
    // Innerste Pakete zuerst (umgekehrte Dokumentreihenfolge), damit äußere ihre Kinder kennen.
    for (const p of [...pkgs].reverse()) {
      const body = p.querySelector(":scope > div");
      const inner = Boolean(body?.querySelector("[data-abap-obj]:not([hidden]), details[data-abap-pkg]:not([hidden])"));
      p.hidden = !(inner || selfHit.has(p) || coveredBy(p));
      p.open = inner;
      if (selfHit.has(p)) shown++;
    }
    if (empty) empty.hidden = shown > 0;
  }
  return (
    <input
      type="search"
      className="input min-w-0 flex-1 sm:w-64 sm:flex-none"
      aria-label="Pakete und Objekte filtern"
      placeholder="Filtern …"
      value={value}
      onChange={(e) => apply(e.target.value)}
      data-testid="list-filter"
    />
  );
}
