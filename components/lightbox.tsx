"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { LIGHTBOX_ATTR, LIGHTBOX_ORIGINAL_ATTR } from "@/lib/lightbox";

/**
 * Bilder per Klick groß ansehen (Vollbild-Überlagerung).
 *
 * Ein Bild nimmt teil, indem es `data-lightbox` trägt (`lightboxProps` in
 * lib/lightbox.ts); ein
 * einziger `LightboxHost` im App-Rahmen hört per Ereignisdelegation auf
 * Klicks und Enter/Leertaste. So funktioniert es auch für Bilder, die auf dem
 * Server gerendert werden (Markdown einer Notiz), ohne je Bild eine
 * Client-Komponente — und ohne Inline-Skript (CSP).
 *
 * Liegt ein Bild in einem Link, gewinnt der Link (der Host greift dann nicht).
 * Pinch-Zoom bleibt dem Browser überlassen: kein `touch-action: none`.
 */
type Shown = { src: string; alt: string; original: string | null; trigger: HTMLElement };

/** Bild, das der Host öffnen soll — oder null (kein Bild, im Link, nicht markiert). */
function lightboxImage(target: EventTarget | null): HTMLImageElement | null {
  if (!(target instanceof Element)) return null;
  const img = target.closest(`img[${LIGHTBOX_ATTR}]`);
  if (!(img instanceof HTMLImageElement)) return null;
  if (img.closest("a[href]")) return null;
  return img;
}

/**
 * Liegt der Punkt auf dem sichtbaren Bild? Mit `object-contain` füllt das
 * Element die ganze Fläche, das Bild selbst aber nur einen Teil davon — ein
 * Klick in den Rand daneben soll schließen.
 */
function insideContent(img: HTMLImageElement, x: number, y: number): boolean {
  const r = img.getBoundingClientRect();
  if (!img.naturalWidth || !img.naturalHeight) return true;
  const scale = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  const left = r.left + (r.width - w) / 2;
  const top = r.top + (r.height - h) / 2;
  return x >= left && x <= left + w && y >= top && y <= top + h;
}

/** „Original öffnen“ nur für echte Adressen (nicht data:/blob:). */
function originalOf(img: HTMLImageElement): string | null {
  const explicit = img.getAttribute(LIGHTBOX_ORIGINAL_ATTR);
  const raw = explicit || img.getAttribute("src") || "";
  if (!raw || /^(data|blob):/i.test(raw)) return null;
  return raw;
}

export function LightboxHost() {
  const [shown, setShown] = useState<Shown | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const open = useCallback((img: HTMLImageElement) => {
    setShown({ src: img.currentSrc || img.src, alt: img.alt, original: originalOf(img), trigger: img });
  }, []);

  const close = useCallback(() => {
    setShown((s) => {
      // Fokus zurück an das Bild, von dem aus geöffnet wurde.
      if (s) queueMicrotask(() => s.trigger.focus({ preventScroll: true }));
      return null;
    });
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const img = lightboxImage(e.target);
      if (!img) return;
      e.preventDefault();
      open(img);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const img = lightboxImage(e.target);
      if (!img || document.activeElement !== img) return;
      e.preventDefault();
      open(img);
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!shown) return;
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Vor anderen Esc-Behandlungen (z. B. Vollbild des Editors) greifen.
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        // Fokus bleibt in der Überlagerung (Schließen, Original öffnen).
        const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>("button, a[href]"));
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prevOverflow;
    };
  }, [shown, close]);

  if (!shown) return null;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={shown.alt ? `Bild: ${shown.alt}` : "Bild"}
      data-testid="lightbox"
      className="fixed inset-0 z-[100] flex flex-col bg-black/90 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]"
      onClick={(e) => {
        // Klick daneben (Hintergrund) schließt, Klick aufs Bild nicht.
        const t = e.target as HTMLElement;
        if (t === e.currentTarget || t.dataset.lightboxBackdrop !== undefined) return close();
        if (t instanceof HTMLImageElement && !insideContent(t, e.clientX, e.clientY)) close();
      }}
    >
      <div className="flex shrink-0 items-center justify-end gap-2 p-2">
        {shown.original && (
          <a
            href={shown.original}
            target="_blank"
            rel="noopener noreferrer"
            // Ausdrücklich neuer Tab — SameWindowLinks lässt ihn in Ruhe.
            data-new-tab=""
            className="rounded-md px-3 py-2 text-sm text-white underline-offset-2 hover:underline"
            data-testid="lightbox-original"
          >
            Original öffnen
          </a>
        )}
        <button
          ref={closeRef}
          type="button"
          onClick={close}
          className="flex h-11 w-11 items-center justify-center rounded-full text-2xl leading-none text-white hover:bg-white/15"
          aria-label="Schließen"
          aria-keyshortcuts="Escape"
          data-testid="lightbox-close"
        >
          ×
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-2 sm:p-4" data-lightbox-backdrop="">
        {/* Füllt die Fläche, object-contain hält das Seitenverhältnis — auch kleine Bilder werden groß. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- beliebige Quellen, kein Bild-Optimierer */}
        <img src={shown.src} alt={shown.alt} className="h-full w-full object-contain" data-testid="lightbox-image" referrerPolicy="no-referrer" />
      </div>
    </div>
  );
}
