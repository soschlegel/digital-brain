import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { headingIds, parseHelp } from "@/lib/help/markdown";

/**
 * Relative Links der Doku (README, AGENTS, docs/**) zeigen auf vorhandene
 * Dateien und Anker. Anker in docs/anwender/ folgen der Regel der App
 * (lib/help/markdown.ts, Umlaute ausgeschrieben), alle anderen der von
 * GitHub (Kleinbuchstaben, Satzzeichen weg, Leerzeichen → Bindestrich).
 */
const ROOT = process.cwd();

function markdownFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return markdownFiles(p);
    return name.endsWith(".md") ? [p] : [];
  });
}

/** Text ohne Codeblöcke (umzäunt) und ohne Inline-Code. */
function withoutCode(md: string): string[] {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of md.split(/\r?\n/)) {
    const m = /^\s*(`{3,}|~{3,})/.exec(line);
    if (m) {
      if (fence === null) fence = m[1];
      else if (m[1].startsWith(fence[0]) && m[1].length >= fence.length) fence = null;
      out.push("");
      continue;
    }
    out.push(fence === null ? line.replace(/(`+)[^`]*?\1/g, "") : "");
  }
  return out;
}

function githubSlug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function githubAnchors(md: string): Set<string> {
  const seen = new Map<string, number>();
  const out = new Set<string>();
  for (const line of withoutCodeKeepHeadings(md)) {
    const h = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!h) continue;
    const text = h[1].replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "");
    const base = githubSlug(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.add(n === 0 ? base : `${base}-${n}`);
  }
  return out;
}

/** Wie withoutCode, aber Inline-Code in Überschriften bleibt als Text erhalten. */
function withoutCodeKeepHeadings(md: string): string[] {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of md.split(/\r?\n/)) {
    const m = /^\s*(`{3,}|~{3,})/.exec(line);
    if (m) {
      if (fence === null) fence = m[1];
      else if (m[1].startsWith(fence[0]) && m[1].length >= fence.length) fence = null;
      continue;
    }
    if (fence === null) out.push(line);
  }
  return out;
}

const ANWENDER = path.join(ROOT, "docs", "anwender");

function anchorsOf(file: string): Set<string> {
  const md = readFileSync(file, "utf8");
  if (path.dirname(file) === ANWENDER && /^\d{2}-/.test(path.basename(file))) return new Set(headingIds(parseHelp(md)));
  return githubAnchors(md);
}

const files = [path.join(ROOT, "README.md"), path.join(ROOT, "AGENTS.md"), ...markdownFiles(path.join(ROOT, "docs"))];

describe("Doku: relative Links", () => {
  it("Anker nach GitHub-Regel", () => {
    expect([...githubAnchors("## 2. `AUTH_SECRET`\n\n## Wo die Knöpfe sind\n\n## A\n\n## A\n")]).toEqual(["2-auth_secret", "wo-die-knöpfe-sind", "a", "a-1"]);
  });

  it("zeigen auf vorhandene Dateien und Anker", () => {
    const broken: string[] = [];
    let checked = 0;
    for (const file of files) {
      const lines = withoutCode(readFileSync(file, "utf8"));
      lines.forEach((line, i) => {
        for (const m of line.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
          const target = m[1].replace(/^<|>$/g, "");
          if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("/")) continue;
          const [rawPath, hash] = target.split("#");
          const resolved = rawPath ? path.resolve(path.dirname(file), decodeURIComponent(rawPath)) : file;
          checked++;
          const where = `${path.relative(ROOT, file)}:${i + 1} → ${target}`;
          if (!existsSync(resolved)) {
            broken.push(`${where} (Datei fehlt)`);
            continue;
          }
          if (hash && resolved.endsWith(".md") && !anchorsOf(resolved).has(decodeURIComponent(hash))) {
            broken.push(`${where} (Anker fehlt)`);
          }
        }
      });
    }
    expect(broken).toEqual([]);
    // Schutz gegen einen Prüfer, der still nichts findet.
    expect(checked).toBeGreaterThan(200);
  });
});
