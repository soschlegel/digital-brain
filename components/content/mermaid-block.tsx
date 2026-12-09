"use client";

import { useEffect, useState } from "react";

import { renderMermaid, svgDataUrl, useColorScheme } from "@/components/diagrams/mermaid-client";

/**
 * ```mermaid-Block in Markdown als Diagramm — wie im Grafik-Editor: Mermaid
 * wird erst im Browser geladen (`securityLevel: "strict"`, ohne
 * HTML-Beschriftungen), das SVG kommt als Data-URL in ein <img> (keine
 * Skripte, kein DOM-Zugriff), nie als HTML. Fehler im Block zeigen eine
 * Meldung (darunter die letzte gültige Darstellung bzw. den Quelltext) —
 * die Seite bricht nicht. Entprellt, damit Tippen in der Vorschau flüssig
 * bleibt.
 */
export function MermaidBlock({ source }: { source: string }) {
  const theme = useColorScheme();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Für welchen Quelltext/welches Farbschema zuletzt fertig gerendert wurde;
  // weicht das ab, läuft gerade eine neue Darstellung.
  const [renderedFor, setRenderedFor] = useState<{ source: string; theme: string } | null>(null);
  const busy = renderedFor?.source !== source || renderedFor.theme !== theme;

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      void renderMermaid(source).then((r) => {
        if (cancelled) return;
        setRenderedFor({ source, theme });
        if (r.ok) {
          setSvg(r.svg);
          setError(null);
        } else setError(r.error);
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [source, theme]);

  return (
    <figure className="my-3 flex flex-col gap-2" data-testid="markdown-mermaid" data-state={error ? "error" : svg ? "ok" : "loading"}>
      {error && (
        <div role="alert" className="rounded-md border border-danger/40 bg-danger/10 p-2 text-sm text-danger" data-testid="markdown-mermaid-error">
          <p className="font-medium">Mermaid-Diagramm fehlerhaft{svg ? " — gezeigt wird die letzte gültige Fassung" : ""}:</p>
          <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-xs">{error}</pre>
        </div>
      )}
      {svg ? (
        // eslint-disable-next-line @next/next/no-img-element -- SVG als Data-URL im <img>: keine Skripte, kein Inline-SVG
        <img src={svgDataUrl(svg)} alt="Mermaid-Diagramm" className="max-w-full self-start" />
      ) : (
        <pre className={`overflow-x-auto rounded-md border border-line bg-bg p-3 text-sm ${busy && !error ? "opacity-60" : ""}`}>
          <code className="font-mono">{source}</code>
        </pre>
      )}
    </figure>
  );
}
