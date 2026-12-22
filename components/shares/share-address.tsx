"use client";

import { useId, useState, useSyncExternalStore } from "react";

import { shareQr, shareQrFileName, type ShareQr } from "@/lib/shares/qr";

import { useCreatedShare } from "./created-share";

/** Die Fähigkeiten ändern sich nicht, solange die Seite steht. */
function subscribeNothing(): () => void {
  return () => {};
}

/**
 * Adresse eines öffentlichen Links mit „Kopieren“, „Teilen …“ (nur wo der
 * Browser es kann) und aufklappbarem QR-Code samt Download als PNG und SVG.
 * Gemeinsam für das Anlegen (`CreateShareForm`) und die Listen
 * (`ShareList`). Ob die Adresse überhaupt gezeigt werden darf, hat der
 * Dienst schon entschieden (lib/access, `canSeePublicShareAddress`).
 *
 * Basis: `publicBaseUrl()` vom Server, sonst die Herkunft dieses Browsers.
 *
 * `primary`: die hervorgehobene Adresse direkt nach dem Anlegen. Steht
 * dieselbe Adresse zusätzlich in der Liste darunter, verweist die Liste
 * nur nach oben (`CreatedShareProvider`).
 */
export function ShareAddress({ path, baseUrl, title, primary = false }: { path: string; baseUrl: string | null; title?: string; primary?: boolean }) {
  const created = useCreatedShare();
  if (!primary && created.path === path) {
    return (
      <p className="text-xs font-medium text-accent-700" data-testid="share-address-above">
        Gerade angelegt — die Adresse steht oben.
      </p>
    );
  }
  return <ShareAddressFull path={path} baseUrl={baseUrl} title={title} />;
}

function ShareAddressFull({ path, baseUrl, title }: { path: string; baseUrl: string | null; title?: string }) {
  const origin = useSyncExternalStore(
    subscribeNothing,
    () => window.location.origin,
    () => null,
  );
  // Teilen-Menü gibt es nur im Browser (Server und Hydration: ohne Knopf).
  const canShare = useSyncExternalStore(
    subscribeNothing,
    () => typeof navigator.share === "function",
    () => false,
  );
  const base = baseUrl ?? origin;
  const url = base ? `${base}${path}` : null;
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState<{ url: string; images: ShareQr } | null>(null);
  const [qrError, setQrError] = useState(false);
  const panelId = useId();

  async function toggleQr() {
    const next = !open;
    setOpen(next);
    if (next && url && qr?.url !== url) {
      setQrError(false);
      try {
        setQr({ url, images: await shareQr(url) });
      } catch {
        setQrError(true);
      }
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="share-address">
      <code className="block min-w-0 rounded bg-surface-2 px-2 py-1 text-sm [overflow-wrap:anywhere]" data-testid="share-url">
        {url ?? path}
      </code>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn"
          disabled={!url}
          onClick={async () => {
            if (!url) return;
            await navigator.clipboard.writeText(url);
            setCopied(true);
          }}
        >
          {copied ? "Kopiert" : "Kopieren"}
        </button>
        {canShare && url && (
          <button type="button" className="btn" onClick={() => void navigator.share({ url }).catch(() => undefined)}>
            Teilen …
          </button>
        )}
        <button type="button" className="btn" aria-expanded={open} aria-controls={panelId} disabled={!url} onClick={() => void toggleQr()} data-testid="share-qr-toggle">
          QR-Code
        </button>
      </div>
      {open && (
        <div id={panelId} className="flex flex-col items-start gap-2" data-testid="share-qr">
          {qrError ? (
            <p role="alert" className="text-sm text-danger">
              Der QR-Code ließ sich nicht erzeugen. Die Adresse oben gilt trotzdem.
            </p>
          ) : qr && qr.url === url ? (
            <>
              {/* Fester heller Grund, auch im Dunkelmodus — sonst erkennen manche Kameras den Code nicht. */}
              {/* eslint-disable-next-line @next/next/no-img-element -- lokal erzeugte data:-Grafik, kein Bild-Optimierer nötig */}
              <img
                src={qr.images.svgDataUrl}
                alt="QR-Code der Adresse oben"
                width={208}
                height={208}
                className="h-52 w-52 rounded-md border border-line bg-white"
                data-testid="share-qr-image"
                data-url={url}
              />
              <div className="flex flex-wrap gap-2 text-sm">
                <a className="btn" href={qr.images.pngDataUrl} download={shareQrFileName(title, "png")} data-testid="share-qr-png">
                  Als PNG herunterladen
                </a>
                <a className="btn" href={qr.images.svgDataUrl} download={shareQrFileName(title, "svg")} data-testid="share-qr-svg">
                  Als SVG
                </a>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted" role="status">
              QR-Code wird erzeugt …
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Hinweis statt Adresse: nie gespeichert (alter Link) oder nicht lesbar (AUTH_SECRET geändert). Der Link gilt weiter. */
export function ShareAddressMissing({ state }: { state: "unknown" | "unreadable" }) {
  return (
    <p className="text-xs text-muted" data-testid="share-address-missing" data-state={state}>
      {state === "unreadable"
        ? "Die Adresse ist gespeichert, lässt sich aber nicht mehr lesen (der Server-Schlüssel wurde geändert)."
        : "Die Adresse dieses Links ist nicht gespeichert (angelegt, bevor die App Adressen aufbewahrt hat)."}{" "}
      Der Link gilt weiter. Brauchst du die Adresse, lege am Inhalt einen neuen Link an und widerrufe diesen.
    </p>
  );
}
