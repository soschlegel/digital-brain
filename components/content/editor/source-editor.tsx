"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

import type { EditorCallbacks, MarkdownEditorHandle, MentionOption } from "./codemirror";
import { applyChanges, formatCommand, type FormatCommand } from "./format";

/** Was der Notiz-Editor vom Quelltextfeld braucht (CodeMirror oder Ersatz-Textfeld). */
export type SourceEditorHandle = Omit<MarkdownEditorHandle, "view" | "destroy">;

type Props = {
  initialDoc: string;
  label: string;
  placeholder?: string;
  callbacks: EditorCallbacks;
  className?: string;
  /** Ort der Notiz: aktiviert die `@`-Vorschläge (Mitglieder des Ortes). */
  mentionPlace?: { projectId: string; topicId: string | null };
};

/** Mitglieder des Ortes für die `@`-Liste (Route prüft EDITOR am Ort). */
async function loadMentions(place: { projectId: string; topicId: string | null }): Promise<MentionOption[]> {
  const params = new URLSearchParams({ projectId: place.projectId });
  if (place.topicId) params.set("topicId", place.topicId);
  const res = await fetch(`/api/notizen/erwaehnungen?${params}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Vorschläge: HTTP ${res.status}`);
  return ((await res.json()) as { items: MentionOption[] }).items;
}

/**
 * Quelltextfeld des Notiz-Editors. Lädt CodeMirror erst im Browser
 * (dynamischer Import); bis dahin und falls das Laden scheitert, arbeitet
 * ein einfaches Textfeld mit denselben Formatierungsbefehlen — Funktion vor
 * Optik.
 */
export const SourceEditor = forwardRef<SourceEditorHandle, Props>(function SourceEditor({ initialDoc, label, placeholder, callbacks, className, mentionPlace }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const cm = useRef<MarkdownEditorHandle | null>(null);
  const [mode, setMode] = useState<"loading" | "cm" | "textarea">("loading");
  // Aktuelle Rückrufe ohne Neuaufbau des Editors.
  const cbRef = useRef(callbacks);
  cbRef.current = callbacks;
  // Bis CodeMirror steht, gilt der Stand des Textfelds (falls schon getippt wurde).
  const docRef = useRef(initialDoc);

  useEffect(() => {
    let cancelled = false;
    import("./codemirror")
      .then(({ createMarkdownEditor }) => {
        if (cancelled || !host.current) return;
        cm.current = createMarkdownEditor(host.current, {
          doc: docRef.current,
          label,
          placeholder,
          mentions: mentionPlace ? () => loadMentions(mentionPlace) : undefined,
          callbacks: {
            onChange: (d) => {
              docRef.current = d;
              cbRef.current.onChange(d);
            },
            onSave: () => cbRef.current.onSave(),
            onScroll: () => cbRef.current.onScroll?.(),
            onFiles: (files, pos) => cbRef.current.onFiles?.(files, pos) ?? false,
          },
        });
        setMode("cm");
      })
      .catch((err) => {
        console.error("[editor] CodeMirror konnte nicht geladen werden:", err);
        if (!cancelled) setMode("textarea");
      });
    return () => {
      cancelled = true;
      cm.current?.destroy();
      cm.current = null;
    };
    // Nur einmal aufbauen; Label/Platzhalter ändern sich nicht.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(ref, (): SourceEditorHandle => {
    const ta = () => area.current;
    const setArea = (doc: string, anchor: number, head: number) => {
      const el = ta();
      if (!el) return;
      el.value = doc;
      el.setSelectionRange(Math.min(anchor, head), Math.max(anchor, head));
      docRef.current = doc;
      cbRef.current.onChange(doc);
      el.focus();
    };
    return {
      getDoc: () => cm.current?.getDoc() ?? docRef.current,
      setDoc: (doc) => {
        docRef.current = doc;
        if (cm.current) cm.current.setDoc(doc);
        else if (ta()) ta()!.value = doc;
      },
      exec: (cmd: FormatCommand) => {
        if (cm.current) return cm.current.exec(cmd);
        const el = ta();
        if (!el) return;
        const edit = formatCommand(el.value, { from: el.selectionStart, to: el.selectionEnd }, cmd);
        setArea(applyChanges(el.value, edit.changes), edit.selection.anchor, edit.selection.head);
      },
      insert: (text, o = {}) => {
        if (cm.current) return cm.current.insert(text, o);
        const el = ta();
        if (!el) return;
        const from = o.at ?? el.selectionStart;
        const to = o.at ?? el.selectionEnd;
        const doc = el.value.slice(0, from) + text + el.value.slice(to);
        setArea(doc, o.select ? from : from + text.length, from + text.length);
      },
      replaceText: (search, replacement) => {
        if (cm.current) return cm.current.replaceText(search, replacement);
        const el = ta();
        if (!el) return false;
        const idx = el.value.indexOf(search);
        if (idx < 0) return false;
        el.value = el.value.slice(0, idx) + replacement + el.value.slice(idx + search.length);
        docRef.current = el.value;
        cbRef.current.onChange(el.value);
        return true;
      },
      focus: () => (cm.current ? cm.current.focus() : ta()?.focus()),
      topLine: () => {
        if (cm.current) return cm.current.topLine();
        const el = ta();
        if (!el) return 1;
        const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 20;
        return 1 + el.scrollTop / lineHeight;
      },
      scrollToLine: (line) => {
        if (cm.current) return cm.current.scrollToLine(line);
        const el = ta();
        if (!el) return;
        const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 20;
        el.scrollTop = (line - 1) * lineHeight;
      },
      scrollFraction: () => {
        if (cm.current) return cm.current.scrollFraction();
        const el = ta();
        const max = el ? el.scrollHeight - el.clientHeight : 0;
        return el && max > 0 ? el.scrollTop / max : 0;
      },
      setScrollFraction: (f) => {
        if (cm.current) return cm.current.setScrollFraction(f);
        const el = ta();
        if (el) el.scrollTop = f * (el.scrollHeight - el.clientHeight);
      },
    };
  }, []);

  return (
    <div className={`relative min-h-0 overflow-hidden rounded-md border border-line bg-surface focus-within:border-accent-500 ${className ?? ""}`} data-editor-mode={mode} data-testid="note-editor-source">
      <div ref={host} className={mode === "cm" ? "h-full" : "hidden"} />
      {mode !== "cm" && (
        <textarea
          ref={area}
          aria-label={label}
          className="block h-full min-h-[16rem] w-full resize-none bg-surface p-3 font-mono text-sm leading-relaxed outline-none"
          defaultValue={docRef.current}
          placeholder={placeholder}
          readOnly={mode === "loading"}
          spellCheck
          onChange={(e) => {
            docRef.current = e.target.value;
            callbacks.onChange(e.target.value);
          }}
          onScroll={() => callbacks.onScroll?.()}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
              e.preventDefault();
              callbacks.onSave();
            }
          }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files);
            if (files.length && callbacks.onFiles?.(files, null)) e.preventDefault();
          }}
          onDrop={(e) => {
            const files = Array.from(e.dataTransfer.files);
            if (files.length && callbacks.onFiles?.(files, null)) e.preventDefault();
          }}
        />
      )}
    </div>
  );
});
