"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

type Item = { key: string; name: string; size: number; loaded: number; state: "waiting" | "uploading" | "done" | "error"; error?: string };

/** Lädt eine Datei per PUT als Datenstrom hoch und meldet den Fortschritt. */
function putFile(url: string, file: File, onProgress: (loaded: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let msg = `Fehler ${xhr.status}`;
      try {
        msg = (JSON.parse(xhr.responseText) as { error?: string }).error ?? msg;
      } catch {
        // keine JSON-Antwort
      }
      reject(new Error(msg));
    };
    xhr.onerror = () => reject(new Error("Netzwerkfehler"));
    xhr.send(file);
  });
}

function formatSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Hochladen per Auswahl oder Drag & Drop, mehrere Dateien nacheinander mit
 * Fortschritt. `endpoint(file)` liefert die Upload-Adresse je Datei
 * (neue Datei oder neue Version einer vorhandenen).
 */
export function FileDropzone({
  endpoint,
  multiple = true,
  label,
  maxBytes,
  testId = "file-dropzone",
}: {
  /** Basisadresse; der Dateiname wird als ?name=… angehängt. */
  endpoint: string;
  multiple?: boolean;
  label: string;
  maxBytes: number;
  testId?: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  const update = (key: string, patch: Partial<Item>) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...patch } : it)));

  async function upload(files: File[]) {
    if (files.length === 0 || busy) return;
    const list = (multiple ? files : files.slice(0, 1)).map((f, i) => ({
      file: f,
      item: { key: `${Date.now()}-${i}-${f.name}`, name: f.name, size: f.size, loaded: 0, state: "waiting" as const },
    }));
    setItems(list.map((l) => l.item));
    setBusy(true);
    let anyDone = false;
    for (const { file, item } of list) {
      if (file.size > maxBytes) {
        update(item.key, { state: "error", error: `zu groß (höchstens ${formatSize(maxBytes)})` });
        continue;
      }
      update(item.key, { state: "uploading" });
      try {
        const sep = endpoint.includes("?") ? "&" : "?";
        await putFile(`${endpoint}${sep}name=${encodeURIComponent(file.name)}`, file, (loaded) => update(item.key, { loaded }));
        update(item.key, { state: "done", loaded: file.size });
        anyDone = true;
      } catch (err) {
        update(item.key, { state: "error", error: err instanceof Error ? err.message : String(err) });
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    if (anyDone) router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        data-testid={testId}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void upload(Array.from(e.dataTransfer.files));
        }}
        className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-6 text-center text-sm ${
          over ? "border-accent-500 bg-accent-50" : "border-line"
        }`}
      >
        <p className="text-muted">{multiple ? "Dateien hierher ziehen oder" : "Neue Fassung hierher ziehen oder"}</p>
        <label className="btn cursor-pointer">
          {label}
          <input
            ref={input}
            type="file"
            multiple={multiple}
            className="sr-only"
            disabled={busy}
            onChange={(e) => void upload(Array.from(e.target.files ?? []))}
          />
        </label>
        <p className="text-xs text-muted">Höchstens {formatSize(maxBytes)} je Datei.</p>
      </div>
      {items.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm" data-testid="upload-list">
          {items.map((it) => (
            <li key={it.key} className="flex items-center gap-2" data-state={it.state}>
              <span className="min-w-0 flex-1 truncate">{it.name}</span>
              {it.state === "error" ? (
                <span className="text-danger" role="alert">
                  {it.error}
                </span>
              ) : (
                <>
                  <progress className="h-2 w-32" max={Math.max(it.size, 1)} value={it.state === "done" ? Math.max(it.size, 1) : it.loaded} />
                  <span className="w-16 text-right text-xs text-muted">
                    {it.state === "done" ? "fertig" : it.state === "waiting" ? "wartet" : `${Math.round((it.loaded / Math.max(it.size, 1)) * 100)} %`}
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
