"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { formatBytes } from "@/lib/format-bytes";

import { putFile } from "./upload-client";

type Item = { key: string; name: string; size: number; loaded: number; state: "waiting" | "uploading" | "done" | "error"; error?: string };

/**
 * Kamerafotos heißen je nach Gerät immer gleich („image.jpg“) — der zweite
 * Upload scheiterte dann am vorhandenen Namen im Ordner. Deshalb ein Name mit
 * Datum und Uhrzeit, z. B. „Foto 2026-12-22 14-03-05.jpg“ (ohne Doppelpunkt,
 * der stört beim Herunterladen unter Windows).
 */
export function cameraFileName(original: string, at: Date): string {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(original)?.[1]?.toLowerCase() ?? "jpg";
  const two = (n: number) => String(n).padStart(2, "0");
  const stamp = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}-${two(at.getMinutes())}-${two(at.getSeconds())}`;
  return `Foto ${stamp}.${ext}`;
}

/** Hauptaktion „+ Datei“ im Kopf des Reiters: öffnet die Dateiauswahl der Ablagefläche darunter. */
export function FilePickButton({ inputId, label, className }: { inputId: string; label: string; className: string }) {
  return (
    <button type="button" className={className} onClick={() => document.getElementById(inputId)?.click()} data-testid="file-pick">
      {label}
    </button>
  );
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
  camera = false,
  slim = false,
  inputId,
}: {
  /** Basisadresse; der Dateiname wird als ?name=… angehängt. */
  endpoint: string;
  multiple?: boolean;
  label: string;
  maxBytes: number;
  testId?: string;
  /** Zusätzlich „Foto aufnehmen“ (nur auf Touch-Geräten sichtbar, öffnet die Kamera-App). */
  camera?: boolean;
  /**
   * Niedrige Ablagefläche ohne eigenen Auswahlknopf: Den hat der Kopf des
   * Reiters (`FilePickButton` mit derselben `inputId`).
   */
  slim?: boolean;
  inputId?: string;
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
        update(item.key, { state: "error", error: `zu groß (höchstens ${formatBytes(maxBytes)})` });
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
    <div className="flex min-w-0 flex-1 flex-col gap-2">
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
        className={`flex items-center justify-center rounded-lg border-2 border-dashed text-center text-sm ${slim ? "min-h-11 flex-wrap gap-x-3 gap-y-1 px-3 py-1.5" : "flex-col gap-2 p-6"} ${
          over ? "border-accent-500 bg-accent-50" : "border-line"
        }`}
      >
        {/* Ziehen gibt es nur mit Maus; am Handy steht nur der Knopf da. */}
        <p className="hide-on-touch text-muted">{slim ? "Dateien hierher ziehen" : multiple ? "Dateien hierher ziehen oder" : "Neue Fassung hierher ziehen oder"}</p>
        <div className={slim ? "contents" : "flex flex-wrap justify-center gap-2"}>
          <label className={slim ? "sr-only" : "btn cursor-pointer"}>
            {label}
            <input
              ref={input}
              id={inputId}
              tabIndex={slim ? -1 : undefined}
              type="file"
              multiple={multiple}
              className="sr-only"
              disabled={busy}
              onChange={(e) => void upload(Array.from(e.target.files ?? []))}
            />
          </label>
          {camera && (
            // Wie im Transfer: öffnet die Kamera-App des Geräts, die Seite selbst greift nicht auf die Kamera zu.
            <label className="show-on-touch btn cursor-pointer">
              Foto aufnehmen
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                disabled={busy}
                data-testid={`${testId}-camera`}
                onChange={(e) => {
                  const at = new Date();
                  void upload(Array.from(e.target.files ?? []).map((f) => new File([f], cameraFileName(f.name, at), { type: f.type, lastModified: f.lastModified })));
                  e.target.value = "";
                }}
              />
            </label>
          )}
        </div>
        <p className="text-xs text-muted">Höchstens {formatBytes(maxBytes)} je Datei.</p>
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
