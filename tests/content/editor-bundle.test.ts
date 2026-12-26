import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Was eine Seite über eine Client-Komponente STATISCH importiert, lädt der
 * Browser auf dieser Seite mit — auch wenn es nie gerendert wird (Issue
 * #131: die Lese-Seiten der Notizen brachten den ganzen Editor mit). Der Test
 * folgt den Importen ab der Seite und merkt sich alles jenseits von
 * "use client". `import()` und `import type` zählen nicht.
 */
const ROOT = join(__dirname, "..", "..");
const IMPORT = /^(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm;

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(ROOT, spec.slice(2)) : spec.startsWith(".") ? join(dirname(from), spec) : null;
  if (!base) return null;
  return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((p) => /\.tsx?$/.test(p) && existsSync(p)) ?? null;
}

/** Dateien, die über Client-Komponenten in den Browser-Code der Seite geraten. */
function clientFilesOf(page: string): string[] {
  const seen = new Set<string>();
  const client = new Set<string>();
  const visit = (file: string, inClient: boolean) => {
    const code = readFileSync(file, "utf8");
    // Server Actions sind im Browser nur Verweise, ihr Code bleibt auf dem Server.
    if (/^\s*["']use server["']/.test(code)) return;
    const isClient = inClient || /^\s*["']use client["']/.test(code);
    const key = `${isClient}:${file}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (isClient) client.add(relative(ROOT, file).replaceAll("\\", "/"));
    for (const m of code.matchAll(IMPORT)) {
      const target = resolveImport(file, m[1]);
      if (target) visit(target, isClient);
    }
  };
  visit(join(ROOT, page), false);
  return [...client];
}

const NOTES = "app/(app)/projekte/[projectSlug]/(projekt)/notizen";
const TOPIC_NOTES = "app/(app)/projekte/[projectSlug]/topics/[topicSlug]/notizen";
const HEAVY = [
  "components/content/note-editor.tsx",
  "components/content/editor/source-editor.tsx",
  "components/content/editor/toolbar.tsx",
  "components/content/editor/codemirror.ts",
  "components/content/markdown.tsx",
];

describe("Editor-Code nur beim Bearbeiten", () => {
  it.each([
    `${NOTES}/page.tsx`,
    `${NOTES}/[noteId]/page.tsx`,
    `${NOTES}/[noteId]/versionen/page.tsx`,
    `${TOPIC_NOTES}/page.tsx`,
    `${TOPIC_NOTES}/[noteId]/page.tsx`,
    `${TOPIC_NOTES}/[noteId]/versionen/page.tsx`,
    "app/(app)/notizen/page.tsx",
    "app/(app)/aufgaben/page.tsx",
    "app/(app)/aufgaben/[id]/page.tsx",
    "app/(app)/suche/page.tsx",
  ])("%s lädt weder Editor noch Markdown-Darstellung im Browser", (page) => {
    const files = clientFilesOf(page);
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => HEAVY.includes(f))).toEqual([]);
  });

  it("erkennt den Editor auf der Bearbeiten-Seite (der Test sieht überhaupt etwas)", () => {
    const files = clientFilesOf(`${NOTES}/[noteId]/bearbeiten/page.tsx`);
    expect(files).toContain("components/content/note-editor.tsx");
    expect(files).toContain("components/content/markdown.tsx");
  });
});
