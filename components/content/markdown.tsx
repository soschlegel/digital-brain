import type { ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";

import { KindIcon } from "@/components/shell/kind-icon";
import { headingAnchor } from "@/lib/content/heading-anchor";
import { REFERENCE_LABEL, referenceOfUrl } from "@/lib/content/reference-parse";
import { LIGHTBOX_ATTR, lightboxProps } from "@/lib/lightbox";

import { isTaskItem, rehypeTaskArchive, rehypeTaskLines, rehypeTaskListAdd, rehypeTaskNotes, TASK_BOX_CLASS, TASK_ITEM_INDENT, taskListClass, withTaskBoxes, type TaskBoxRenderer, type TaskListAddRenderer, type TaskNotes } from "./markdown-tasks";
import { MermaidBlock } from "./mermaid-block";

/**
 * Markdown-Darstellung (GFM) — serverseitig und im Browser nutzbar.
 * Rohes HTML wird nicht übernommen (react-markdown ignoriert es ohne
 * rehype-raw) und rehype-sanitize entfernt zusätzlich gefährliche
 * Attribute/URLs (javascript: usw.). Gestaltung über Tailwind-Klassen je
 * Element, damit keine globale CSS-Datei nötig ist. Absätze, Listen und
 * Zitate sind auf etwa 75 Zeichen Zeilenlänge begrenzt (Lesbarkeit auf breiten
 * Schirmen); Tabellen, Code, Bilder und Diagramme bleiben voll breit.
 */
const components: Components = {
  h1: ({ node: _n, ...p }) => <h1 className="mb-3 mt-6 text-2xl font-semibold first:mt-0" {...p} />,
  h2: ({ node: _n, ...p }) => <h2 className="mb-2 mt-5 text-xl font-semibold first:mt-0" {...p} />,
  h3: ({ node: _n, ...p }) => <h3 className="mb-2 mt-4 text-lg font-semibold first:mt-0" {...p} />,
  h4: ({ node: _n, ...p }) => <h4 className="mb-2 mt-4 font-semibold first:mt-0" {...p} />,
  h5: ({ node: _n, ...p }) => <h5 className="mb-2 mt-3 font-semibold first:mt-0" {...p} />,
  h6: ({ node: _n, ...p }) => <h6 className="mb-2 mt-3 text-sm font-semibold first:mt-0" {...p} />,
  p: ({ node: _n, ...p }) => <p className="my-3 max-w-[75ch] leading-relaxed first:mt-0 last:mb-0" {...p} />,
  a: ({ node: _n, href, ...p }) =>
    !href ? (
      // Link ohne (zulässiges) Ziel, z. B. ein abgelehnter relativer Pfad: nur Text.
      <span {...p} />
    ) : isInternal(href) ? (
      <InternalLink href={href} {...p} />
    ) : (
      <a className="link" rel="noopener noreferrer nofollow" target="_blank" href={href} {...p} />
    ),
  ul: ({ node: _n, className, ...p }) => <ul {...p} className={taskListClass("ul", className) ?? "my-3 max-w-[75ch] list-disc pl-6"} />,
  ol: ({ node: _n, className, ...p }) => <ol {...p} className={taskListClass("ol", className) ?? "my-3 max-w-[75ch] list-decimal pl-6"} />,
  li: ({ node: _n, className, ...p }) => <li {...p} className={isTaskItem(className) ? `my-1 ${TASK_ITEM_INDENT} ${className}` : "my-1"} />,
  blockquote: ({ node: _n, ...p }) => <blockquote className="my-3 max-w-[75ch] border-l-4 border-line pl-3 text-muted" {...p} />,
  hr: () => <hr className="my-4 border-line" />,
  pre: ({ node: _n, ...p }) => <pre className="my-3 overflow-x-auto rounded-md border border-line bg-bg p-3 text-sm" {...p} />,
  code: ({ node: _n, className, ...p }) => (
    <code className={className ? `${className} font-mono` : "rounded bg-bg px-1 py-0.5 font-mono text-[0.9em]"} {...p} />
  ),
  table: ({ node: _n, ...p }) => (
    <div className="my-3 overflow-x-auto">
      <table className="min-w-full border-collapse text-sm" {...p} />
    </div>
  ),
  th: ({ node: _n, ...p }) => <th className="border border-line bg-bg px-2 py-1 text-left font-semibold" {...p} />,
  td: ({ node: _n, ...p }) => <td className="border border-line px-2 py-1 align-top" {...p} />,
  img: ({ node: _n, alt, src, ...p }) => {
    if (!src) {
      // Bild ohne (zulässige) Quelle — z. B. SVG im Repo: nur der Alternativtext.
      return (
        <span className="text-muted" data-testid="markdown-image-blocked">
          [{alt || "Bild"}]
        </span>
      );
    }
    // Von rehypeLightboxImages markiert (Bild nicht in einem Link): per Klick groß.
    const zoom = (p as Record<string, unknown>)[LIGHTBOX_ATTR] !== undefined;
    return (
      // Bilder aus Notizen: keine Größenoptimierung möglich (beliebige Quellen).
      // eslint-disable-next-line @next/next/no-img-element
      <img
        alt={alt ?? ""}
        src={src}
        className={zoom ? "my-2 max-w-full cursor-zoom-in" : "my-2 max-w-full"}
        loading="lazy"
        referrerPolicy="no-referrer"
        {...p}
        {...(zoom ? lightboxProps() : {})}
      />
    );
  },
  input: ({ node: _n, ...p }) => <input className={TASK_BOX_CLASS} {...p} disabled />,
};

/**
 * Überschriften eine Stufe kleiner — wo der Inhalt unter seinem eigenen
 * Titel steht (`underTitle`), damit ein `#` im Text ihn nicht überragt. Nur
 * die Größe: Die Elemente h1–h6 (Anker, Gliederung) bleiben.
 */
const HEADINGS_UNDER_TITLE: Components = {
  h1: ({ node: _n, ...p }) => <h1 className="mb-3 mt-6 text-xl font-semibold first:mt-0" {...p} />,
  h2: ({ node: _n, ...p }) => <h2 className="mb-2 mt-5 text-lg font-semibold first:mt-0" {...p} />,
  h3: ({ node: _n, ...p }) => <h3 className="mb-2 mt-4 font-semibold first:mt-0" {...p} />,
  h4: ({ node: _n, ...p }) => <h4 className="mb-2 mt-4 text-sm font-semibold first:mt-0" {...p} />,
  h5: ({ node: _n, ...p }) => <h5 className="mb-2 mt-3 text-sm font-semibold first:mt-0" {...p} />,
  h6: ({ node: _n, ...p }) => <h6 className="mb-2 mt-3 text-sm font-medium text-muted first:mt-0" {...p} />,
};

/**
 * Interner Link. Verweise auf Notizen, Dateien, Links und Grafiken
 * (lib/content/reference-parse.ts) bekommen ein kleines Art-Symbol — allein
 * aus der Adresse, ohne Datenbank: Was der Leser nicht sehen darf oder was
 * es nicht mehr gibt, bleibt ein normaler Link (→ 404-Seite der App) und
 * verrät keinen Titel.
 */
function InternalLink({ href, children, ...p }: React.ComponentProps<"a">) {
  const ref = href ? referenceOfUrl(href) : null;
  if (!ref) {
    return (
      <a className="link" href={href} {...p}>
        {children}
      </a>
    );
  }
  return (
    <a className="link" href={href} data-ref-type={ref.type} title={REFERENCE_LABEL[ref.type]} {...p}>
      <KindIcon kind={ref.type} size={15} className="mr-1 inline align-[-0.15em]" />
      {children}
    </a>
  );
}

/** Adresse innerhalb der App (genau ein führender `/`)? */
function isInternal(href: string): boolean {
  return href.startsWith("/") && !href.startsWith("//") && !href.startsWith("/\\");
}

/**
 * Löst Adressen auf (z. B. relative Pfade im README eines Repos):
 * Ergebnis `string` = neue Adresse (interne Pfade unverändert, sonst wie
 * üblich entschärft), `null` = entfernen. Ohne Auflöser gilt die
 * Standardbehandlung von react-markdown (gefährliche Schemata raus).
 */
export type UrlResolver = (url: string, kind: "link" | "image") => string | null;

/**
 * Schreibt an die obersten Blöcke die Quellzeile (`data-line`) — für das
 * synchrone Scrollen im Notiz-Editor. Läuft NACH rehype-sanitize (das
 * data-Attribute sonst entfernte) und setzt nur Zahlen aus dem Syntaxbaum.
 */
function rehypeSourceLines() {
  return (tree: { children?: Array<{ type: string; position?: { start: { line: number } }; properties?: Record<string, unknown> }> }) => {
    for (const node of tree.children ?? []) {
      if (node.type === "element" && node.position) node.properties = { ...node.properties, dataLine: node.position.start.line };
    }
  };
}

/**
 * Bilder, die nicht in einem Link stehen, für die Vollbild-Ansicht markieren
 * (`data-lightbox`, components/lightbox.tsx). Steht ein Bild in einem Link,
 * hat der Link Vorrang. Läuft NACH rehype-sanitize (das data-Attribute sonst
 * entfernte) und setzt nur dieses eine, leere Attribut.
 */
function rehypeLightboxImages() {
  return (tree: HastNode) => {
    const visit = (node: HastNode, inLink: boolean) => {
      if (node.type === "element" && node.tagName === "img" && !inLink) node.properties = { ...node.properties, dataLightbox: "" };
      const link = inLink || (node.type === "element" && node.tagName === "a");
      node.children?.forEach((c) => visit(c, link));
    };
    visit(tree, false);
  };
}

/**
 * Überschriften mit `id` (headingAnchor) versehen, damit Suchtreffer einen
 * Abschnitt direkt anspringen. Läuft NACH rehype-sanitize (das ids sonst mit
 * `user-content-` versähe); doppelte Überschriften bekommen `-2`, `-3` …
 */
function rehypeHeadingIds() {
  return (tree: HastNode) => {
    const seen = new Map<string, number>();
    const visit = (node: HastNode) => {
      if (node.type === "element" && node.tagName && /^h[1-6]$/.test(node.tagName)) {
        const base = headingAnchor(hastText(node));
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        node.properties = { ...node.properties, id: n === 1 ? base : `${base}-${n}` };
        return;
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}

export type MarkdownProps = {
  children: string;
  className?: string;
  resolveUrl?: UrlResolver;
  /** Oberste Blöcke mit `data-line` versehen (Editor-Vorschau). */
  sourceLines?: boolean;
  /** ```mermaid-Blöcke als Diagramm zeigen (im Browser gerendert, als <img>). */
  diagrams?: boolean;
  /**
   * Eigene Darstellung für Codeblöcke (```lang) — z. B. mit
   * Syntaxhervorhebung. Bekommt den Text (nach rehype-sanitize) und die
   * Sprache. Ohne: schlichtes <pre>.
   */
  renderCode?: (code: string, lang: string | null) => ReactNode;
  /** Aufgaben-Checkboxen selbst darstellen (gelesene Notiz, markdown-tasks.tsx). */
  taskBox?: TaskBoxRenderer;
  /** Feld „+ Eintrag“ unter jeder Aufgabenliste (nur mit `taskBox`, nur mit Schreibrecht). */
  taskListAdd?: TaskListAddRenderer;
  /** Zusatz unter einzelnen Aufgaben (nur mit `taskBox`). */
  taskNotes?: TaskNotes;
  /** Überschriften mit Anker-`id` (gelesene Notiz, Sprungziel der Suche). */
  headingIds?: boolean;
  /** Steht unter dem Titel des Inhalts (Notiz, Datei, Anmerkung einer Aufgabe): Überschriften eine Stufe kleiner. */
  underTitle?: boolean;
};

type HastNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HastNode[] };

function hastText(node: HastNode): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(hastText).join("");
}

/** Codeblock (<pre><code class="language-x">) → Text und Sprache; sonst null. */
function codeBlockOf(pre: HastNode | undefined): { code: string; lang: string | null } | null {
  const code = pre?.children?.find((c) => c.type === "element");
  if (!code || code.tagName !== "code") return null;
  const cls = code.properties?.className;
  const list = Array.isArray(cls) ? cls.map(String) : typeof cls === "string" ? cls.split(/\s+/) : [];
  const lang = list.find((c) => c.startsWith("language-"))?.slice("language-".length) || null;
  return { code: hastText(code).replace(/\n$/, ""), lang };
}

function blockComponents(opts: Pick<MarkdownProps, "diagrams" | "renderCode" | "underTitle">): Components {
  const base = opts.underTitle ? { ...components, ...HEADINGS_UNDER_TITLE } : components;
  if (!opts.diagrams && !opts.renderCode) return base;
  return {
    ...base,
    pre: ({ node, ...p }) => {
      const block = codeBlockOf(node as HastNode | undefined);
      const line = (p as Record<string, unknown>)["data-line"] as number | undefined;
      if (block && opts.diagrams && block.lang === "mermaid") {
        return (
          <div data-line={line}>
            <MermaidBlock source={block.code} />
          </div>
        );
      }
      if (block && opts.renderCode) return <div data-line={line}>{opts.renderCode(block.code, block.lang)}</div>;
      return <pre className="my-3 overflow-x-auto rounded-md border border-line bg-bg p-3 text-sm" {...p} />;
    },
  };
}

export function Markdown({ children, className, resolveUrl, sourceLines, diagrams, renderCode, taskBox, taskListAdd, taskNotes, headingIds, underTitle }: MarkdownProps) {
  const urlTransform = resolveUrl
    ? (url: string, key: string) => {
        const resolved = resolveUrl(url, key === "src" ? "image" : "link");
        if (resolved === null) return null;
        return isInternal(resolved) ? resolved : defaultUrlTransform(resolved);
      }
    : undefined;
  return (
    <div className={className ?? "break-words"} data-testid="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize, rehypeLightboxImages, ...(sourceLines ? [rehypeSourceLines] : []), ...(taskBox ? [rehypeTaskLines, ...(taskNotes?.lines.size ? [[rehypeTaskNotes, { lines: taskNotes.lines }] as [typeof rehypeTaskNotes, { lines: ReadonlySet<number> }]] : []), ...(taskListAdd ? [rehypeTaskListAdd] : []), rehypeTaskArchive] : []), ...(headingIds ? [rehypeHeadingIds] : [])]}
        components={withTaskBoxes(blockComponents({ diagrams, renderCode, underTitle }), taskBox, taskListAdd, taskNotes)}
        urlTransform={urlTransform}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
