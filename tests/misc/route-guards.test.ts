/**
 * Statische Prüfung: Jeder ändernde Route-Handler (POST, PUT, PATCH, DELETE)
 * unter app/ prüft die Herkunft mit der gemeinsamen Regel aus
 * lib/http/origin.ts — als erste Anweisung, vor Sitzung und Rumpf. Wer davon
 * abweicht, steht hier mit Grund (Beschreibung: docs/komponenten/http.md).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const GUARDS = new Set(["assertSameOrigin", "assertSameOriginJson"]);

/** `<Methode> <Datei>` → warum die Grundregel dort nicht gilt. */
const EXCEPTIONS: Record<string, string> = {
  "POST app/api/auth/[...nextauth]/route.ts": "Auth.js prüft selbst (CSRF-Token im Formular, state/PKCE beim Rückweg).",
  "POST app/api/csp-report/route.ts": "Berichte des Browsers, liest kein Cookie, ändert keine Daten; nur mit CSP_REPORT=log.",
  "POST app/api/dev-login/route.ts": "Nur lokal/E2E, liest kein Sitzungs-Cookie; Skripte melden sich ohne Origin an, fremde Seiten hält Sec-Fetch-Site ab.",
  "POST app/api/mcp/route.ts": "Nur Bearer-Key, nie das Cookie; eigene Origin-Liste in mcp/http.ts.",
  "PUT app/api/mcp/route.ts": "Immer 405.",
  "PATCH app/api/mcp/route.ts": "Immer 405.",
  "DELETE app/api/mcp/route.ts": "Immer 405.",
  "PUT app/api/mcp/upload/[token]/route.ts": "Einmal-Token in der Adresse, liest kein Cookie; assertNoForeignOrigin in mcp/upload.ts.",
  "POST app/api/mcp/upload/[token]/route.ts": "Immer 405.",
  "PATCH app/api/mcp/upload/[token]/route.ts": "Immer 405.",
  "DELETE app/api/mcp/upload/[token]/route.ts": "Immer 405.",
  "POST app/api/teilen/route.ts": "Teilen-Ziel: kommt vom Betriebssystem; ohne Bestätigung wird nur bei Sec-Fetch-Site none/same-origin gespeichert.",
  "POST app/s/[token]/zugang/route.ts": "Öffentliches Passwortformular ohne Sitzung; assertPublicFormOrigin.",
};

function routeFiles(): string[] {
  return readdirSync(path.join(ROOT, "app"), { recursive: true, encoding: "utf8" })
    .map((f) => `app/${f.replaceAll("\\", "/")}`)
    .filter((f) => /\/route\.(?:ts|tsx|js|jsx|mjs)$/.test(f))
    .sort();
}

/** Erste Anweisung eines Handlers; ein umschließendes `try` zählt nicht. */
function firstCall(body: ts.Block | undefined): string | null {
  let s: ts.Statement | undefined = body?.statements[0];
  while (s && ts.isTryStatement(s)) s = s.tryBlock.statements[0];
  if (!s || !ts.isExpressionStatement(s) || !ts.isCallExpression(s.expression) || !ts.isIdentifier(s.expression.expression)) return null;
  return s.expression.expression.text;
}

/** Ändernde Methoden einer Datei → geschützt? Andere Exportformen als `export function` gelten als ungeschützt. */
function writeHandlers(source: string): Map<string, boolean> {
  const file = ts.createSourceFile("route.ts", source, ts.ScriptTarget.Latest, true);
  const guards = new Set<string>();
  const found = new Map<string, boolean>();
  for (const s of file.statements) {
    if (ts.isImportDeclaration(s) && (s.moduleSpecifier as ts.StringLiteral).text === "@/lib/http/origin" && s.importClause?.namedBindings && ts.isNamedImports(s.importClause.namedBindings)) {
      for (const e of s.importClause.namedBindings.elements) if (GUARDS.has((e.propertyName ?? e.name).text)) guards.add(e.name.text);
    }
    if (ts.isExportDeclaration(s)) {
      if (!s.exportClause || !ts.isNamedExports(s.exportClause)) throw new Error("`export *` in einem Route-Handler: Methoden nicht erkennbar.");
      for (const e of s.exportClause.elements) if (WRITE_METHODS.has(e.name.text)) found.set(e.name.text, false);
      continue;
    }
    if (!ts.canHaveModifiers(s) || !ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isFunctionDeclaration(s) && s.name && WRITE_METHODS.has(s.name.text)) {
      const call = firstCall(s.body);
      found.set(s.name.text, call !== null && guards.has(call));
    }
    if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        // Auch `export const { GET, POST } = handlers`.
        const names = ts.isIdentifier(d.name) ? [d.name.text] : d.name.elements.flatMap((e) => (ts.isBindingElement(e) && ts.isIdentifier(e.name) ? [e.name.text] : []));
        for (const n of names) if (WRITE_METHODS.has(n)) found.set(n, false);
      }
    }
  }
  return found;
}

describe("Herkunftsprüfung der Route-Handler", () => {
  const all = routeFiles().flatMap((f) => [...writeHandlers(readFileSync(path.join(ROOT, f), "utf8"))].map(([method, guarded]) => ({ key: `${method} ${f}`, guarded })));

  it("findet die Handler", () => {
    expect(all.length).toBeGreaterThan(20);
    expect(all).toContainEqual({ key: "PUT app/api/files/route.ts", guarded: true });
  });

  it("jeder ändernde Handler prüft zuerst die Herkunft oder ist begründet ausgenommen", () => {
    expect(all.filter((h) => !h.guarded && !(h.key in EXCEPTIONS)).map((h) => h.key)).toEqual([]);
  });

  it("keine überholten Ausnahmen", () => {
    const open = new Set(all.filter((h) => !h.guarded).map((h) => h.key));
    expect(Object.keys(EXCEPTIONS).filter((k) => !open.has(k))).toEqual([]);
  });

  it("erkennt ungeschützte Handler in allen Schreibweisen", () => {
    const imp = 'import { assertSameOrigin } from "@/lib/http/origin";\n';
    const guarded = (src: string) => [...writeHandlers(src)];
    expect(guarded(`${imp}export async function POST(req: Request) { try { assertSameOrigin(req); } catch {} }`)).toEqual([["POST", true]]);
    expect(guarded(`${imp}export async function POST(req: Request) { await save(); assertSameOrigin(req); }`)).toEqual([["POST", false]]);
    expect(guarded("export async function PUT(req: Request) { assertSameOrigin(req); }")).toEqual([["PUT", false]]);
    expect(guarded("export const PATCH = async () => new Response();")).toEqual([["PATCH", false]]);
    expect(guarded("export const { GET, POST } = handlers;")).toEqual([["POST", false]]);
    expect(guarded("const h = 1; export { h as DELETE };")).toEqual([["DELETE", false]]);
    expect(guarded("export function GET() {}")).toEqual([]);
    expect(() => guarded('export * from "./x";')).toThrow();
  });
});
