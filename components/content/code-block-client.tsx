"use client";

import { useEffect, useState } from "react";

import type { CodeLine } from "@/components/git/highlight";

import { CodeBlockView } from "./code-block";
import { cachedHighlight, requestHighlight } from "./highlight-client";

/**
 * Codeblock in der Live-Vorschau: sofort als Text, die Farben kommen
 * entprellt nach (400 ms nach der letzten Änderung des Blocks) — das Tippen
 * wird nie blockiert.
 */
export function ClientCodeBlock({ code, lang }: { code: string; lang: string | null }) {
  const [result, setResult] = useState<{ code: string; lines: CodeLine[] | null } | null>(() => {
    const hit = cachedHighlight(code, lang);
    return hit === undefined ? null : { code, lines: hit };
  });
  useEffect(() => {
    const hit = cachedHighlight(code, lang);
    if (hit !== undefined) {
      setResult({ code, lines: hit });
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      void requestHighlight(code, lang).then((lines) => {
        if (!cancelled) setResult({ code, lines });
      });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [code, lang]);
  return <CodeBlockView code={code} lang={lang} lines={result?.code === code ? result.lines : null} />;
}

export function clientCodeRenderer(code: string, lang: string | null) {
  return <ClientCodeBlock code={code} lang={lang} />;
}
