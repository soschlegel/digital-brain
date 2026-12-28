"use client";

/**
 * Transfer-Seite im Browser: Ablagefläche (Dateien per Drag & Drop oder
 * Auswahl, Einfügen aus der Zwischenablage, Textfeld), Upload-Fortschritt,
 * Liste der Einträge mit Kopieren/Herunterladen/Herausziehen/Übernehmen/
 * Löschen. Neue Einträge anderer Geräte kommen über den Echtzeitkanal
 * (drop.created/updated/deleted); nach jedem (Wieder-)Verbinden wird der
 * ganze Stand neu geladen, damit nichts Verpasstes fehlt.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { PdfViewer } from "@/components/content/pdf-viewer";
import { PlacePicker, type PickerProject } from "@/components/places/place-picker";
import type { ProjectColor } from "@/lib/projects/colors";
import type { ProjectIcon } from "@/lib/projects/icons";
import { useRealtime, useRealtimeConnect, useRealtimeStatus, type RealtimeStatus } from "@/components/realtime/realtime-provider";
import { GripIcon } from "@/components/shell/icons";
import { Badge } from "@/components/ui/badge";
import { singleUrlIn } from "@/lib/bookmarks/url";
import type { DropDto } from "@/lib/drops/http";
import { splitLinks } from "@/lib/drops/links";
import { formatBytes } from "@/lib/format-bytes";
import type { DropUsage } from "@/lib/drops/service";
import { lightboxProps } from "@/lib/lightbox";

export type ImportTarget = {
  projectId: string;
  topicId: string | null;
  label: string;
  /** Für die Ortswahl: Name des Projekts bzw. Topics, Farbe, Symbol, „ausgeblendet“. */
  projectName?: string;
  topicName?: string | null;
  color?: ProjectColor;
  icon?: ProjectIcon | null;
  hidden?: boolean;
  /** Topic gerade öffentlich geteilt (Hinweis der Ortswahl). */
  shared?: boolean;
};

/** Ziele als Daten der Ortswahl; Wert = Nummer des Ziels (wie im bisherigen `<select>`). */
function importPickerProjects(targets: readonly ImportTarget[]): PickerProject[] {
  const byProject = new Map<string, PickerProject>();
  targets.forEach((t, i) => {
    let p = byProject.get(t.projectId);
    if (!p) {
      p = { id: t.projectId, name: t.projectName ?? t.label, color: t.color ?? "graublau", icon: t.icon ?? null, hidden: Boolean(t.hidden), archived: false, direct: null, topics: [] };
      byProject.set(t.projectId, p);
    }
    if (t.topicId) p.topics.push({ id: t.topicId, name: t.topicName ?? t.label, value: String(i), shared: t.shared });
    else p.direct = String(i);
  });
  return [...byProject.values()];
}
type ImportNotice = { kind: "note" | "link" | "file"; href: string | null; target: string; deleted: boolean; duplicate?: boolean };

const IMPORT_LABEL = { note: "Notiz", link: "Link", file: "Datei" } as const;

/** Markiert Ziehvorgänge aus der eigenen Liste (die Ablagefläche ignoriert sie). */
const INTERNAL_DRAG = "application/x-digitalbrain-drop";

type Upload = { key: string; name: string; size: number; loaded: number; state: "waiting" | "uploading" | "done" | "error"; error?: string };

function formatTime(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function formatRemaining(iso: string, now: number): string {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return "abgelaufen";
  const min = Math.round(ms / 60_000);
  if (min < 60) return `noch ${min} Min.`;
  const h = Math.round(min / 60);
  return h < 48 ? `noch ${h} Std.` : `noch ${Math.round(h / 24)} Tage`;
}

async function jsonOrError(res: Response): Promise<unknown> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Fehler ${res.status}`);
  return body;
}

/** Datei per PUT als Datenstrom hochladen, mit Fortschritt. */
function putFile(file: File, name: string, onProgress: (loaded: number) => void): Promise<DropDto> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `/api/drops?name=${encodeURIComponent(name)}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      let body: { drop?: DropDto; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText) as typeof body;
      } catch {
        // keine JSON-Antwort
      }
      if (xhr.status >= 200 && xhr.status < 300 && body.drop) return resolve(body.drop);
      reject(new Error(body.error ?? `Fehler ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("Netzwerkfehler"));
    xhr.send(file);
  });
}

/** Eingefügte Bilder heißen im Browser meist „image.png“ — mit Zeitstempel unterscheidbar machen. */
function nameFor(file: File): string {
  const name = file.name || "datei";
  if (/^image\.(png|jpe?g|gif|webp)$/i.test(name)) {
    const ext = name.split(".").pop();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
    return `bild-${stamp}.${ext}`;
  }
  return name;
}

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["button", "checkbox", "radio", "file", "submit"].includes((el as HTMLInputElement).type));
}

const STATUS_LABEL: Record<RealtimeStatus, string> = {
  open: "Live verbunden",
  connecting: "Verbinde…",
  closed: "Getrennt – neuer Versuch läuft",
  unavailable: "Echtzeit nicht verfügbar",
};

function StatusBadge({ status }: { status: RealtimeStatus }) {
  const color = status === "open" ? "bg-green-500" : status === "connecting" ? "bg-amber-400" : "bg-danger";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted" data-testid="realtime-status" data-state={status} role="status">
      <span className={`inline-block h-2 w-2 rounded-full ${color}`} aria-hidden />
      {STATUS_LABEL[status]}
    </span>
  );
}

function LinkifiedText({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((p, i) =>
        p.kind === "link" ? (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="link break-all">
            {p.text}
          </a>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

export function TransferBoard({ initialDrops, initialUsage, targets }: { initialDrops: DropDto[]; initialUsage: DropUsage; targets: ImportTarget[] }) {
  const status = useRealtimeStatus();
  const [drops, setDrops] = useState<DropDto[]>(initialDrops);
  const [usage, setUsage] = useState<DropUsage>(initialUsage);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [text, setText] = useState("");
  const [busyText, setBusyText] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState<ImportNotice | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  /** Eigene, gerade angelegte Einträge nicht als „neu von woanders“ hervorheben. */
  const own = useRef(new Set<string>());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const dropsRef = useRef(drops);
  useEffect(() => {
    dropsRef.current = drops;
  }, [drops]);

  /** Dezente Hervorhebung für einige Sekunden. */
  const highlight = useCallback((id: string) => {
    setFresh((s) => new Set(s).add(id));
    setTimeout(
      () =>
        setFresh((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        }),
      6000,
    );
  }, []);

  const upsert = useCallback(
    (d: DropDto, mark: boolean) => {
      setDrops((list) => {
        const rest = list.filter((x) => x.id !== d.id);
        return [d, ...rest].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
      });
      if (mark) highlight(d.id);
    },
    [highlight],
  );

  const removeIds = useCallback((ids: string[]) => {
    const gone = new Set(ids);
    setDrops((list) => list.filter((d) => !gone.has(d.id)));
  }, []);

  const reloadAll = useCallback(async () => {
    try {
      const body = (await jsonOrError(await fetch("/api/drops", { cache: "no-store" }))) as { drops: DropDto[]; usage: DropUsage };
      const known = new Set(dropsRef.current.map((d) => d.id));
      setDrops(body.drops);
      for (const d of body.drops) if (!known.has(d.id) && !own.current.has(d.id)) highlight(d.id);
      setUsage(body.usage);
    } catch {
      // nächster Versuch beim nächsten Verbinden
    }
  }, [highlight]);

  const refreshUsage = useCallback(async () => {
    try {
      const body = (await jsonOrError(await fetch("/api/drops", { cache: "no-store" }))) as { usage: DropUsage };
      setUsage(body.usage);
    } catch {
      // nicht wichtig
    }
  }, []);

  const loadOne = useCallback(
    async (id: string, highlight: boolean) => {
      const res = await fetch(`/api/drops/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (res.status === 404) return removeIds([id]);
      if (!res.ok) return;
      const { drop } = (await res.json()) as { drop: DropDto };
      upsert(drop, highlight);
    },
    [removeIds, upsert],
  );

  useRealtime("drop.created", (data) => {
    // Das Ereignis kann vor der Antwort auf den eigenen Upload eintreffen —
    // kurz warten, damit eigene Einträge nicht als „neu“ aufleuchten.
    setTimeout(() => {
      if (own.current.has(data.dropId) && dropsRef.current.some((d) => d.id === data.dropId)) return;
      void loadOne(data.dropId, !own.current.has(data.dropId));
      void refreshUsage();
    }, 300);
  });
  useRealtime("drop.updated", (data) => void loadOne(data.dropId, false));
  useRealtime("drop.deleted", (data) => {
    removeIds(data.dropIds);
    void refreshUsage();
  });
  useRealtimeConnect(() => void reloadAll());

  // ── Ablegen ──────────────────────────────────────────────────────────
  const uploadFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setError(null);
      const list = files.map((f, i) => ({ file: f, name: nameFor(f), key: `${Date.now()}-${i}-${f.name}` }));
      setUploads((u) => [...u.filter((x) => x.state !== "done"), ...list.map((l) => ({ key: l.key, name: l.name, size: l.file.size, loaded: 0, state: "waiting" as const }))]);
      const patch = (key: string, p: Partial<Upload>) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, ...p } : x)));
      for (const l of list) {
        if (l.file.size > usage.maxFileBytes) {
          patch(l.key, { state: "error", error: `zu groß (höchstens ${formatBytes(usage.maxFileBytes)})` });
          continue;
        }
        patch(l.key, { state: "uploading" });
        try {
          const drop = await putFile(l.file, l.name, (loaded) => patch(l.key, { loaded }));
          own.current.add(drop.id);
          upsert(drop, false);
          patch(l.key, { state: "done", loaded: l.file.size });
        } catch (err) {
          patch(l.key, { state: "error", error: err instanceof Error ? err.message : String(err) });
        }
      }
      if (fileInput.current) fileInput.current.value = "";
      void refreshUsage();
    },
    [refreshUsage, upsert, usage.maxFileBytes],
  );

  const sendText = useCallback(
    async (value: string) => {
      if (!value.trim()) return false;
      setError(null);
      setBusyText(true);
      try {
        const body = (await jsonOrError(
          await fetch("/api/drops", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: value }) }),
        )) as { drop: DropDto };
        own.current.add(body.drop.id);
        upsert(body.drop, false);
        void refreshUsage();
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return false;
      } finally {
        setBusyText(false);
      }
    },
    [refreshUsage, upsert],
  );

  // Einfügen irgendwo auf der Seite: Dateien/Bilder hochladen; Text außerhalb
  // von Eingabefeldern direkt ablegen (im Textfeld bleibt normales Einfügen).
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const cd = e.clipboardData;
      if (!cd) return;
      const files = Array.from(cd.files ?? []);
      if (files.length > 0) {
        e.preventDefault();
        void uploadFiles(files);
        return;
      }
      if (isEditable(e.target)) return;
      const t = cd.getData("text/plain");
      if (t.trim()) {
        e.preventDefault();
        void sendText(t);
      }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [sendText, uploadFiles]);

  /**
   * „Einfügen“-Knopf (Touch-Geräte haben kein Strg+V außerhalb von Feldern):
   * Bilder aus der Zwischenablage hochladen, sonst Text ablegen. Der Browser
   * fragt dabei ggf. selbst nach Erlaubnis.
   */
  const pasteFromClipboard = useCallback(async () => {
    setError(null);
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        const files: File[] = [];
        for (const item of items) {
          const type = item.types.find((t) => t.startsWith("image/"));
          if (type) {
            const blob = await item.getType(type);
            files.push(new File([blob], `image.${type.split("/")[1] ?? "png"}`, { type }));
          }
        }
        if (files.length > 0) return void (await uploadFiles(files));
      }
      const t = await navigator.clipboard.readText();
      if (t.trim()) await sendText(t);
      else setError("Die Zwischenablage ist leer.");
    } catch {
      setError("Einfügen nicht erlaubt — lange ins Textfeld tippen und dort „Einfügen“ wählen.");
    }
  }, [sendText, uploadFiles]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.types.includes(INTERNAL_DRAG)) return;
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) return void uploadFiles(files);
    const t = e.dataTransfer.getData("text/plain") || e.dataTransfer.getData("text/uri-list");
    if (t.trim()) void sendText(t);
  };

  async function deleteAll() {
    if (drops.length === 0 || !confirm(`Alle ${drops.length} Einträge löschen?`)) return;
    try {
      await jsonOrError(await fetch("/api/drops", { method: "DELETE" }));
      setDrops([]);
      void refreshUsage();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section
        data-testid="transfer-dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          if (!e.dataTransfer.types.includes(INTERNAL_DRAG)) setOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={onDrop}
        className={`flex flex-col gap-3 rounded-lg border-2 border-dashed p-4 transition-colors sm:p-6 ${over ? "border-accent-500 bg-accent-50" : "border-line bg-surface"}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="hide-on-touch text-sm font-medium">Dateien oder Text hierher ziehen, einfügen (Strg+V) oder tippen</p>
          <p className="show-on-touch text-sm font-medium">Text tippen oder einfügen, Datei oder Foto wählen</p>
          <StatusBadge status={status} />
        </div>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void sendText(text).then((ok) => ok && setText(""));
          }}
        >
          <label htmlFor="transfer-text" className="sr-only">
            Text ablegen
          </label>
          <textarea
            id="transfer-text"
            data-testid="transfer-text"
            className="input min-h-24 resize-y font-mono"
            placeholder="Text, Link, Code …"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
            <button type="submit" className="btn-primary min-h-10 px-4" disabled={busyText || !text.trim()}>
              Text ablegen
            </button>
            <label className="btn min-h-10 cursor-pointer px-4">
              Dateien wählen
              <input
                ref={fileInput}
                type="file"
                multiple
                className="sr-only"
                data-testid="transfer-file-input"
                onChange={(e) => void uploadFiles(Array.from(e.target.files ?? []))}
              />
            </label>
            {/* Handy: Kamera direkt (öffnet die Kamera-App, kein Kamerazugriff der Seite) und Einfügen per Knopf. */}
            <label className="show-on-touch btn min-h-10 cursor-pointer px-4">
              Foto aufnehmen
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                data-testid="transfer-camera-input"
                onChange={(e) => {
                  void uploadFiles(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
            </label>
            <button type="button" className="show-on-touch btn min-h-10 px-4" onClick={() => void pasteFromClipboard()}>
              Einfügen
            </button>
            <span className="col-span-2 text-xs text-muted">
              Höchstens {formatBytes(usage.maxFileBytes)} je Datei · belegt {formatBytes(usage.bytes)} von {formatBytes(usage.maxBytes)}, {usage.count} von{" "}
              {usage.maxCount} Einträgen
            </span>
          </div>
        </form>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        {uploads.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm" data-testid="transfer-uploads">
            {uploads.map((u) => (
              <li key={u.key} className="flex items-center gap-2" data-state={u.state}>
                <span className="min-w-0 flex-1 truncate">{u.name}</span>
                {u.state === "error" ? (
                  <span className="text-danger" role="alert">
                    {u.error}
                  </span>
                ) : (
                  <>
                    <progress className="h-2 w-24 sm:w-32" max={Math.max(u.size, 1)} value={u.state === "done" ? Math.max(u.size, 1) : u.loaded} />
                    <span className="w-14 text-right text-xs text-muted">
                      {u.state === "done" ? "fertig" : u.state === "waiting" ? "wartet" : `${Math.round((u.loaded / Math.max(u.size, 1)) * 100)} %`}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {notice && (
        <p className="card flex flex-wrap items-center gap-2 text-sm" role="status" data-testid="drop-import-done">
          <span>
            {notice.duplicate ? `Als Link schon vorhanden in „${notice.target}“` : `Übernommen als ${IMPORT_LABEL[notice.kind]} nach „${notice.target}“`}
            {notice.deleted ? " und aus Transfer entfernt" : ""}.
          </span>
          {notice.href && (
            <a className="link" href={notice.href}>
              Öffnen
            </a>
          )}
          <button type="button" className="link ml-auto text-xs" onClick={() => setNotice(null)}>
            Ausblenden
          </button>
        </p>
      )}

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Einträge ({drops.length})</h2>
          {drops.length > 0 && (
            <button type="button" className="btn-danger" onClick={() => void deleteAll()}>
              Alle löschen
            </button>
          )}
        </div>
        {drops.length === 0 ? (
          <p className="muted" data-testid="drop-empty">
            Noch nichts abgelegt.
          </p>
        ) : (
          <ul className="flex flex-col gap-2" data-testid="drop-list">
            {drops.map((d) => (
              <DropItem
                key={d.id}
                drop={d}
                fresh={fresh.has(d.id)}
                now={now}
                targets={targets}
                onRemoved={() => removeIds([d.id])}
                onUpdated={(x) => upsert(x, false)}
                onImported={setNotice}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function DropItem({
  drop,
  fresh,
  now,
  targets,
  onRemoved,
  onUpdated,
  onImported,
}: {
  drop: DropDto;
  fresh: boolean;
  now: number;
  targets: ImportTarget[];
  onRemoved: () => void;
  onUpdated: (d: DropDto) => void;
  onImported: (r: ImportNotice) => void;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [importing, setImporting] = useState(false);
  const contentUrl = `/api/drops/${encodeURIComponent(drop.id)}/content`;
  const isImage = drop.kind === "FILE" && /^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(drop.mimeType ?? "");
  const isPdf = drop.kind === "FILE" && (drop.mimeType === "application/pdf" || /\.pdf$/i.test(drop.fileName ?? ""));
  const [viewing, setViewing] = useState(false);
  const longText = (drop.text?.length ?? 0) > 800;

  function onDragStart(e: React.DragEvent) {
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData(INTERNAL_DRAG, drop.id);
    if (drop.kind === "TEXT") {
      e.dataTransfer.setData("text/plain", drop.text ?? "");
      return;
    }
    // Chromium: als Datei auf den Desktop/in andere Programme ziehen
    // ("mime:name:url"). Andere Browser ignorieren es → Download-Knopf.
    const url = new URL(`${contentUrl}?download=1`, location.href).href;
    const safeName = (drop.fileName ?? "datei").replace(/[:\n\r]/g, "_");
    e.dataTransfer.setData("DownloadURL", `${drop.mimeType ?? "application/octet-stream"}:${safeName}:${url}`);
    e.dataTransfer.setData("text/uri-list", url);
  }

  async function copy() {
    setError(null);
    try {
      await navigator.clipboard.writeText(drop.text ?? "");
      setMessage("Kopiert.");
    } catch {
      setError("Kopieren nicht erlaubt — Text markieren und manuell kopieren.");
    }
    setTimeout(() => setMessage(null), 2000);
  }

  async function remove() {
    setError(null);
    const res = await fetch(`/api/drops/${encodeURIComponent(drop.id)}`, { method: "DELETE" });
    if (res.ok || res.status === 404) onRemoved();
    else setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Fehler ${res.status}`);
  }

  async function extend() {
    setError(null);
    try {
      const body = (await jsonOrError(
        await fetch(`/api/drops/${encodeURIComponent(drop.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "extend" }) }),
      )) as { drop: DropDto };
      onUpdated(body.drop);
      setMessage("Verlängert.");
      setTimeout(() => setMessage(null), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const title = drop.kind === "TEXT" ? "Text" : drop.fileName ?? "Datei";

  return (
    <li
      data-testid="drop-item"
      data-drop-id={drop.id}
      data-kind={drop.kind}
      data-new={fresh ? "true" : "false"}
      className={`card flex flex-col gap-2 transition-shadow ${fresh ? "ring-2 ring-accent-500/60" : ""}`}
    >
      <div className="flex items-start gap-2">
        <span
          draggable
          onDragStart={onDragStart}
          title="Herausziehen: auf den Desktop oder in ein anderes Programm"
          aria-label="Herausziehen"
          data-testid="drop-drag-handle"
          className="hide-on-touch mt-0.5 cursor-grab select-none rounded border border-line p-1 text-muted active:cursor-grabbing"
        >
          <GripIcon />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            {drop.kind === "FILE" ? (
              <span draggable onDragStart={onDragStart} className="break-all font-medium" data-testid="drop-file-name">
                {title}
              </span>
            ) : (
              <span className="font-medium">Text</span>
            )}
            {drop.size !== null && <span className="text-xs text-muted">{formatBytes(drop.size)}</span>}
          </div>
          <p className="text-xs text-muted">
            <time dateTime={drop.createdAt} suppressHydrationWarning>
              {formatTime(drop.createdAt)}
            </time>
            {drop.deviceLabel ? ` · ${drop.deviceLabel}` : ""} ·{" "}
            <span suppressHydrationWarning title={new Date(drop.expiresAt).toLocaleString("de-DE")}>
              {formatRemaining(drop.expiresAt, now)}
            </span>
            {fresh && <Badge tone="accent" size="sm" className="ml-1">neu</Badge>}
          </p>
        </div>
      </div>

      {drop.kind === "TEXT" && (
        <div>
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md bg-bg p-2 font-mono text-sm" data-testid="drop-text">
            <LinkifiedText text={longText && !expanded ? `${drop.text!.slice(0, 800)}…` : (drop.text ?? "")} />
          </pre>
          {longText && (
            <button type="button" className="link text-xs" onClick={() => setExpanded((v) => !v)}>
              {expanded ? "Weniger anzeigen" : "Ganzen Text anzeigen"}
            </button>
          )}
        </div>
      )}
      {isImage && (
        // eslint-disable-next-line @next/next/no-img-element -- geschützte Route, kein Bild-Optimierer
        <img src={contentUrl} alt={title} draggable={false} className="max-h-48 w-auto cursor-zoom-in self-start rounded border border-line object-contain" loading="lazy" {...lightboxProps()} />
      )}

      {/* Schmal: zwei gleich breite Spalten statt unregelmäßig umbrechender Knöpfe. */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {drop.kind === "TEXT" ? (
          <button type="button" className="btn min-h-9" onClick={() => void copy()}>
            Kopieren
          </button>
        ) : null}
        {isPdf && (
          <button type="button" className="btn min-h-9" onClick={() => setViewing((v) => !v)} aria-expanded={viewing} data-testid="drop-view">
            {viewing ? "Ansicht schließen" : "Ansehen"}
          </button>
        )}
        <a className="btn min-h-9" href={`${contentUrl}?download=1`} download={drop.kind === "FILE" ? (drop.fileName ?? undefined) : undefined} data-testid="drop-download">
          Herunterladen
        </a>
        <button type="button" className="btn min-h-9" onClick={() => setImporting((v) => !v)} aria-expanded={importing}>
          In Projekt übernehmen
        </button>
        <button type="button" className="btn min-h-9" onClick={() => void extend()}>
          Verlängern
        </button>
        <button type="button" className="btn-danger min-h-9" onClick={() => void remove()}>
          Löschen
        </button>
      </div>
      {isPdf && viewing && (
        <PdfViewer
          src={contentUrl}
          fileName={title}
          size={drop.size ?? undefined}
          downloadHref={`${contentUrl}?download=1`}
          openHref={contentUrl}
          heightClass="h-[70vh] min-h-[20rem]"
          testId="drop-pdf-viewer"
        />
      )}
      {message && (
        <p className="text-xs text-muted" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      {importing && (
        <ImportForm
          drop={drop}
          targets={targets}
          onCancel={() => setImporting(false)}
          onImported={(r) => {
            setImporting(false);
            onImported(r);
            if (r.deleted) onRemoved();
          }}
        />
      )}
    </li>
  );
}

function ImportForm({
  drop,
  targets,
  onCancel,
  onImported,
}: {
  drop: DropDto;
  targets: ImportTarget[];
  onCancel: () => void;
  onImported: (r: ImportNotice) => void;
}) {
  const [target, setTarget] = useState(0);
  const [as, setAs] = useState<"note" | "file">(drop.kind === "TEXT" ? "note" : "file");
  // Eine reine Adresse wird ein Link (dieselbe Erkennung wie im Dienst).
  const isLink = drop.kind === "TEXT" && singleUrlIn(drop.text ?? "") !== null;
  const [name, setName] = useState("");
  const [deleteAfter, setDeleteAfter] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (targets.length === 0) {
    return <p className="muted">Kein Projekt oder Topic mit Schreibrecht vorhanden.</p>;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = targets[target];
    if (!t) return;
    setBusy(true);
    setError(null);
    try {
      const body = (await jsonOrError(
        await fetch(`/api/drops/${encodeURIComponent(drop.id)}/import`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectId: t.projectId,
            topicId: t.topicId,
            as,
            ...(name.trim() ? (as === "note" ? { title: name.trim() } : { name: name.trim() }) : {}),
            deleteAfter,
          }),
        }),
      )) as { result: { kind: ImportNotice["kind"]; deleted: boolean; duplicate?: boolean }; href: string | null };
      onImported({ kind: body.result.kind, href: body.href, target: t.label, deleted: body.result.deleted, duplicate: body.result.duplicate });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex flex-col gap-2 rounded-md border border-line p-3" onSubmit={(e) => void submit(e)} data-testid="drop-import-form">
      <PlacePicker
        id={`drop-target-${drop.id}`}
        name="ziel"
        label="Ziel"
        labelClassName="text-sm font-medium"
        projects={importPickerProjects(targets)}
        value={String(target)}
        onChange={(v) => setTarget(Number(v))}
        testId="drop-target"
        fallback={
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Ziel</span>
            <select className="input" value={target} onChange={(e) => setTarget(Number(e.target.value))} aria-label="Ziel">
              {targets.map((t, i) => (
                <option key={`${t.projectId}:${t.topicId ?? ""}`} value={i}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        }
      />
      {drop.kind === "TEXT" && (
        <fieldset className="flex flex-wrap gap-3 text-sm">
          <legend className="sr-only">Übernehmen als</legend>
          <label className="flex items-center gap-1">
            <input type="radio" name={`as-${drop.id}`} checked={as === "note"} onChange={() => setAs("note")} /> {isLink ? "als Link" : "als Notiz"}
          </label>
          <label className="flex items-center gap-1">
            <input type="radio" name={`as-${drop.id}`} checked={as === "file"} onChange={() => setAs("file")} /> als Textdatei
          </label>
        </fieldset>
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">{as === "note" ? "Titel (optional)" : "Dateiname (optional)"}</span>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={as === "note" ? (isLink ? "sonst automatisch" : "erste Zeile des Texts") : drop.kind === "FILE" ? (drop.fileName ?? "") : "text-….txt"}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={deleteAfter} onChange={(e) => setDeleteAfter(e.target.checked)} /> danach aus Transfer entfernen
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-primary min-h-9" disabled={busy}>
          Übernehmen
        </button>
        <button type="button" className="btn min-h-9" onClick={onCancel}>
          Abbrechen
        </button>
      </div>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
