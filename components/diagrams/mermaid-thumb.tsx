"use client";

import { useEffect, useState } from "react";

import { renderMermaid, svgDataUrl } from "./mermaid-client";

/**
 * Kleine Mermaid-Vorschau für Karten: im Browser gerendert und als <img>
 * mit Data-URL gezeigt (kein Inline-SVG). Rendert erst, wenn sichtbar.
 */
export function MermaidThumb({ source, title }: { source: string; title: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [el, setEl] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!el) return;
    let cancelled = false;
    const obs = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      obs.disconnect();
      void renderMermaid(source).then((r) => {
        if (cancelled) return;
        if (r.ok) setSrc(svgDataUrl(r.svg));
        else setFailed(true);
      });
    });
    obs.observe(el);
    return () => {
      cancelled = true;
      obs.disconnect();
    };
  }, [el, source]);

  return (
    <div ref={setEl} className="flex h-full w-full items-center justify-center">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- Data-URL, kein optimierbares Bild
        <img src={src} alt={`Vorschau: ${title}`} className="max-h-full max-w-full object-contain" data-testid="diagram-thumb" />
      ) : (
        <span className="text-xs text-muted">{failed ? "Vorschau nicht möglich (Syntaxfehler)" : "Vorschau wird erstellt…"}</span>
      )}
    </div>
  );
}
