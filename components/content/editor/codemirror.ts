/**
 * CodeMirror 6 für den Notiz-Editor — wird nur im Browser per dynamischem
 * Import geladen (eigener Chunk, nicht im Server-Bundle).
 *
 * CSP: CodeMirror braucht kein eval; seine Stile setzt es zur Laufzeit
 * (erlaubt durch `style-src 'unsafe-inline'`). Nichts wird nachgeladen.
 *
 * Barrierefreiheit: Das Eingabefeld hat ein Label (aria-label). Tab rückt in
 * Listen ein, sonst ebenfalls — damit niemand gefangen ist, gilt der
 * eingebaute Tab-Fokus-Modus von CodeMirror: Esc, danach Tab verlässt den
 * Editor (Strg+M schaltet den Modus dauerhaft um).
 */
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { deleteMarkupBackward, insertNewlineContinueMarkup, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, LanguageSupport, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { EditorSelection, EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, drawSelection, keymap, placeholder as placeholderExt } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

import { formatCommand, indentList, type Edit, type FormatCommand } from "./format";

export type EditorCallbacks = {
  onChange: (doc: string) => void;
  onSave: () => void;
  onScroll?: () => void;
  /** Dateien aus Einfügen/Ziehen; true = übernommen (Standardverhalten unterdrücken). */
  onFiles?: (files: File[], pos: number | null) => boolean;
};

export type MarkdownEditorHandle = {
  view: EditorView;
  getDoc(): string;
  setDoc(doc: string): void;
  exec(cmd: FormatCommand): void;
  /** Text an der Auswahl einfügen und danach markieren/den Cursor setzen. */
  insert(text: string, opts?: { at?: number; select?: boolean; block?: boolean }): void;
  /** Ersetzt die erste Fundstelle von `search` (z. B. Upload-Platzhalter). */
  replaceText(search: string, replacement: string): boolean;
  focus(): void;
  /** Oberste sichtbare Zeile (1-basiert, mit Bruchteil). */
  topLine(): number;
  scrollToLine(line: number): void;
  scrollFraction(): number;
  setScrollFraction(f: number): void;
  destroy(): void;
};

const theme = EditorView.theme({
  "&": {
    height: "100%",
    color: "rgb(var(--ink))",
    backgroundColor: "rgb(var(--surface))",
    fontSize: "0.875rem",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    lineHeight: "1.6",
    overflow: "auto",
  },
  ".cm-content": { padding: "0.75rem 0.25rem", caretColor: "rgb(var(--ink))" },
  ".cm-line": { padding: "0 0.5rem" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "rgb(var(--ink))" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "rgb(var(--accent-100))",
  },
  ".cm-placeholder": { color: "rgb(var(--muted))" },
});

const highlight = HighlightStyle.define([
  { tag: t.heading1, fontWeight: "700", fontSize: "1.25em" },
  { tag: t.heading2, fontWeight: "700", fontSize: "1.15em" },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "rgb(var(--accent-600))" },
  { tag: t.monospace, color: "rgb(var(--danger))" },
  { tag: t.quote, color: "rgb(var(--muted))", fontStyle: "italic" },
  { tag: [t.processingInstruction, t.contentSeparator, t.labelName], color: "rgb(var(--muted))" },
  { tag: t.list, color: "rgb(var(--accent-600))" },
  { tag: t.meta, color: "rgb(var(--muted))" },
]);

function toTransaction(view: EditorView, edit: Edit) {
  return view.state.update({
    changes: edit.changes,
    selection: EditorSelection.single(edit.selection.anchor, edit.selection.head),
    scrollIntoView: true,
    userEvent: "input",
  });
}

function runFormat(view: EditorView, cmd: FormatCommand): boolean {
  const sel = view.state.selection.main;
  view.dispatch(toTransaction(view, formatCommand(view.state.doc.toString(), { from: sel.from, to: sel.to }, cmd)));
  return true;
}

function listIndent(dir: 1 | -1) {
  return (view: EditorView): boolean => {
    const sel = view.state.selection.main;
    const edit = indentList(view.state.doc.toString(), { from: sel.from, to: sel.to }, dir);
    if (edit) {
      view.dispatch(toTransaction(view, edit));
      return true;
    }
    return dir > 0 ? indentMore(view) : indentLess(view);
  };
}

function lineFraction(view: EditorView, height: number): number {
  const block = view.lineBlockAtHeight(Math.max(0, height));
  const line = view.state.doc.lineAt(block.from).number;
  const frac = block.height > 0 ? Math.min(1, Math.max(0, (height - block.top) / block.height)) : 0;
  return line + frac;
}

export function createMarkdownEditor(
  parent: HTMLElement,
  opts: { doc: string; label: string; placeholder?: string; readOnly?: boolean; callbacks: EditorCallbacks },
): MarkdownEditorHandle {
  const cb = opts.callbacks;
  let suppressChange = false;
  const extensions: Extension[] = [
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    indentUnit.of("  "),
    // Nur die Markdown-Sprache (GFM) — markdown() zöge HTML/CSS/JS-Parser
    // für eingebettetes HTML mit ins Bündel.
    new LanguageSupport(markdownLanguage),
    Prec.high(
      keymap.of([
        { key: "Enter", run: insertNewlineContinueMarkup },
        { key: "Backspace", run: deleteMarkupBackward },
      ]),
    ),
    syntaxHighlighting(highlight),
    theme,
    keymap.of([
      { key: "Mod-b", run: (v) => runFormat(v, "bold") },
      { key: "Mod-i", run: (v) => runFormat(v, "italic") },
      { key: "Mod-k", run: (v) => runFormat(v, "link"), preventDefault: true },
      { key: "Mod-e", run: (v) => runFormat(v, "code") },
      { key: "Mod-s", run: () => (cb.onSave(), true), preventDefault: true },
      { key: "Tab", run: listIndent(1), shift: listIndent(-1) },
      ...historyKeymap,
      ...defaultKeymap,
    ]),
    EditorView.contentAttributes.of({ "aria-label": opts.label, "aria-multiline": "true", spellcheck: "true", "data-testid": "note-source" }),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && !suppressChange) cb.onChange(u.state.doc.toString());
    }),
    EditorView.domEventHandlers({
      scroll: () => cb.onScroll?.(),
      paste: (e, view) => {
        const files = Array.from(e.clipboardData?.files ?? []);
        if (files.length === 0 || !cb.onFiles) return false;
        const handled = cb.onFiles(files, view.state.selection.main.from);
        if (handled) e.preventDefault();
        return handled;
      },
      drop: (e, view) => {
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (files.length === 0 || !cb.onFiles) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        const handled = cb.onFiles(files, pos);
        if (handled) e.preventDefault();
        return handled;
      },
    }),
  ];
  if (opts.placeholder) extensions.push(placeholderExt(opts.placeholder));
  if (opts.readOnly) extensions.push(EditorState.readOnly.of(true));

  const view = new EditorView({ parent, state: EditorState.create({ doc: opts.doc, extensions }) });

  return {
    view,
    getDoc: () => view.state.doc.toString(),
    setDoc(doc) {
      if (doc === view.state.doc.toString()) return;
      suppressChange = true;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: doc } });
      suppressChange = false;
    },
    exec(cmd) {
      runFormat(view, cmd);
      view.focus();
    },
    insert(text, o = {}) {
      const sel = view.state.selection.main;
      const from = o.at ?? sel.from;
      const to = o.at ?? sel.to;
      const len = text.length;
      view.dispatch({
        changes: { from, to, insert: text },
        selection: o.select ? EditorSelection.single(from, from + len) : EditorSelection.cursor(from + len),
        scrollIntoView: true,
        userEvent: "input",
      });
      view.focus();
    },
    replaceText(search, replacement) {
      const idx = view.state.doc.toString().indexOf(search);
      if (idx < 0) return false;
      view.dispatch({ changes: { from: idx, to: idx + search.length, insert: replacement }, userEvent: "input" });
      return true;
    },
    focus: () => view.focus(),
    topLine: () => lineFraction(view, view.scrollDOM.scrollTop - view.documentPadding.top),
    scrollToLine(line) {
      const n = Math.min(Math.max(1, Math.floor(line)), view.state.doc.lines);
      const block = view.lineBlockAt(view.state.doc.line(n).from);
      view.scrollDOM.scrollTop = block.top + (line - n) * block.height + view.documentPadding.top;
    },
    scrollFraction() {
      const s = view.scrollDOM;
      const max = s.scrollHeight - s.clientHeight;
      return max > 0 ? s.scrollTop / max : 0;
    },
    setScrollFraction(f) {
      const s = view.scrollDOM;
      s.scrollTop = f * (s.scrollHeight - s.clientHeight);
    },
    destroy: () => view.destroy(),
  };
}
