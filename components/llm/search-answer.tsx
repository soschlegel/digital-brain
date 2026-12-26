"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import type { Markdown } from "@/components/content/markdown";
import { HelpLink } from "@/components/HelpLink";
import { groupAnswerSources } from "@/lib/llm/source-list";

type Group = { endpoint: { id: string; name: string; location: "LOCAL" | "EXTERNAL"; model: string }; hits: number; score: number };
type Source = { n: number; title: string; href: string; chunkId: string; source?: string };
type Excluded = { title: string; href: string; reason: "no-llm" | "answers-off" | "other-endpoint" };
type Meta = { group: Group | null; groups: Group[]; sources: Source[]; excluded: Excluded[]; textOnly: boolean };

const REASON: Record<Excluded["reason"], string> = {
  "no-llm": "an diesem Ort ist keine KI-Auswertung eingerichtet",
  "answers-off": "an diesem Ort ist „Fragen beantworten“ aus",
  "other-endpoint": "Ort mit anderem KI-Endpunkt",
};

/**
 * Nummerierte Quellenangaben [n] werden Links auf die Treffer. Alles andere
 * an Links und Bildern aus der Modellausgabe fällt weg (resolveUrl): Die
 * Antwort ist fremd erzeugter Text — sie darf nichts von außen nachladen.
 */
function withSourceLinks(text: string, sources: Source[]): string {
  const byN = new Map(sources.map((s) => [s.n, s.href]));
  return text.replace(/\[(\d{1,2})\](?!\()/g, (m, n: string) => {
    const href = byN.get(Number(n));
    return href ? `[\\[${n}\\]](${href})` : m;
  });
}

const onlyInternal = (url: string, kind: "link" | "image") => (kind === "link" && url.startsWith("/") && !url.startsWith("//") ? url : null);

/**
 * „Antwort erzeugen“ auf der Suchseite: nur auf Wunsch, gestreamt, abbrechbar.
 * Die Treffer darunter bleiben unabhängig davon stehen. Die Markdown-Darstellung
 * (rund 50 KB) lädt erst mit der Anfrage; ist die Antwort schneller da oder
 * scheitert das Laden, steht sie so lange als einfacher Text.
 */
export function SearchAnswer({ query, projectId, topicId, sourceTypes, tags }: { query: string; projectId?: string; topicId?: string; sourceTypes?: string[]; tags?: string[] }) {
  const [state, setState] = useState<"idle" | "running" | "done" | "error" | "aborted">("idle");
  const [text, setText] = useState("");
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [Renderer, setRenderer] = useState<typeof Markdown | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  async function start(endpointId?: string) {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setState("running");
    setText("");
    setMeta(null);
    setError(null);
    void import("@/components/content/markdown").then(
      (m) => setRenderer(() => m.Markdown),
      () => undefined,
    );
    try {
      const res = await fetch("/api/llm/antwort", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, projectId, topicId, sourceTypes: sourceTypes?.length ? sourceTypes : undefined, tags: tags?.length ? tags : undefined, endpointId }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error ?? `Fehler ${res.status}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let failed = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const ev = JSON.parse(line) as { type: string; text?: string; message?: string } & Partial<Meta>;
          if (ev.type === "meta") setMeta({ group: ev.group ?? null, groups: ev.groups ?? [], sources: ev.sources ?? [], excluded: ev.excluded ?? [], textOnly: ev.textOnly === true });
          else if (ev.type === "delta" && ev.text) setText((t) => t + ev.text);
          else if (ev.type === "error") {
            failed = true;
            setError(ev.message ?? "Fehler.");
          }
        }
      }
      setState(failed ? "error" : "done");
    } catch (err) {
      if (ctrl.signal.aborted) {
        setState("aborted");
        return;
      }
      setError(err instanceof Error ? err.message : "Fehler.");
      setState("error");
    }
  }

  const g = meta?.group;
  // Je Quelle ein Eintrag; die Nummern im Text bleiben die der Abschnitte.
  const listed = meta ? groupAnswerSources(meta.sources) : [];
  const others = meta?.groups.filter((x) => x.endpoint.id !== g?.endpoint.id) ?? [];

  return (
    <section className="card flex flex-col gap-3" data-testid="llm-answer" data-state={state}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Antwort</h2>
        {state === "running" ? (
          <button type="button" className="btn" onClick={() => abortRef.current?.abort()} data-testid="llm-answer-cancel">
            Abbrechen
          </button>
        ) : (
          <button type="button" className="btn-primary" onClick={() => void start()} data-testid="llm-answer-start">
            {state === "idle" ? "Antwort erzeugen" : "Neu erzeugen"}
          </button>
        )}
        <span className="text-xs text-muted">Ausformuliert von einem Sprachmodell aus den besten Treffern — kann Fehler enthalten.</span>
        <HelpLink to="kiAntwort" compact label="Wie entsteht die Antwort?" className="ml-auto" />
      </div>

      {g && (
        <p className="text-xs text-muted" data-testid="llm-answer-endpoint">
          Mit „{g.endpoint.name}“ ({g.endpoint.location === "EXTERNAL" ? "fremder Dienst" : "im eigenen Netz"}, Modell {g.endpoint.model}) aus{" "}
          {meta!.sources.length} Treffer{meta!.sources.length === 1 ? "" : "n"}
          {listed.length < meta!.sources.length ? ` in ${listed.length} Quelle${listed.length === 1 ? "" : "n"}` : ""}
          {meta!.textOnly ? " (nur Wortsuche, die Bedeutungssuche war nicht verfügbar)" : ""}.
        </p>
      )}

      {text && (
        <div className="text-sm" data-testid="llm-answer-text">
          {Renderer ? <Renderer resolveUrl={onlyInternal}>{withSourceLinks(text, meta?.sources ?? [])}</Renderer> : <p className="max-w-[75ch] whitespace-pre-wrap leading-relaxed">{text}</p>}
        </div>
      )}
      {state === "running" && !text && <p className="text-sm text-muted">Antwort wird erzeugt …</p>}
      {state === "aborted" && <p className="text-sm text-muted">Abgebrochen.</p>}
      {error && (
        <p role="alert" className="text-sm text-danger" data-testid="llm-answer-error">
          {error} Die Treffer unten bleiben davon unberührt.
        </p>
      )}

      {listed.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">Quellen</h3>
          {/* Vorn die Nummern aus dem Text (je Abschnitt eine, mit Sprung an die Stelle), dahinter die Quelle. */}
          <ul className="flex flex-col gap-1 text-sm" data-testid="llm-answer-sources">
            {listed.map((s) => (
              <li key={s.refs[0].n} className="flex gap-2" data-testid="llm-answer-source">
                <span className="inline-flex shrink-0 gap-1 tabular-nums text-muted">
                  {s.refs.map((r) => (
                    <Link key={r.n} href={r.href} className="hover:underline" aria-label={`Stelle ${r.n}`}>
                      [{r.n}]
                    </Link>
                  ))}
                </span>
                <Link href={s.href} className="link min-w-0 [overflow-wrap:anywhere]">
                  {s.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {meta && meta.excluded.length > 0 && (
        <details className="text-sm" data-testid="llm-answer-excluded">
          <summary className="cursor-pointer text-muted max-md:min-h-11">
            {meta.excluded.length} Treffer nicht berücksichtigt (Inhalte gehen nur an den KI-Endpunkt ihres Ortes)
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {meta.excluded.map((x, i) => (
              <li key={`${x.href}-${i}`}>
                <Link href={x.href} className="link">
                  {x.title}
                </Link>{" "}
                <span className="text-xs text-muted">— {REASON[x.reason]}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {others.length > 0 && state !== "running" && (
        <div className="flex flex-wrap gap-2">
          {others.map((o) => (
            <button key={o.endpoint.id} type="button" className="btn" onClick={() => void start(o.endpoint.id)} data-testid="llm-answer-other">
              Stattdessen mit „{o.endpoint.name}“ ({o.hits} Treffer)
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
