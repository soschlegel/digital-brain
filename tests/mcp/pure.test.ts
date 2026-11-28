/** Reine Bausteine des MCP-Servers (ohne Datenbank). */
import { describe, expect, it } from "vitest";

import { AccessDeniedError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { publicBaseUrl } from "@/mcp/context";
import { clientAddress, methodNotAllowed, originAllowed } from "@/mcp/http";
import { MCP_MAX_BODY_BYTES, mcpUploadLimit, mcpWriteBodyLimit } from "@/mcp/limits";
import { INSTRUCTIONS } from "@/mcp/register";
import { TOOL_GROUPS } from "@/mcp/tools";
import { continuation, dataBlock, textWindow, toolErrorText } from "@/mcp/tools/common";
import { stripFence } from "@/mcp/tools/diagrams";
import { decodeUploadContent, documentText } from "@/mcp/tools/files";
import { applyEdits } from "@/mcp/tools/notes";

const req = (headers: Record<string, string>) => new Request("http://x/api/mcp", { method: "POST", headers });

describe("MCP — reine Bausteine", () => {
  it("Origin: ohne erlaubt, eigene und konfigurierte erlaubt, fremde nicht", () => {
    const env = { AUTH_URL: "https://brain.example.de", MCP_ALLOWED_ORIGINS: "https://a.example, kaputt" } as NodeJS.ProcessEnv;
    expect(originAllowed(req({}), env)).toBe(true);
    expect(originAllowed(req({ Origin: "https://brain.example.de" }), env)).toBe(true);
    expect(originAllowed(req({ Origin: "https://a.example" }), env)).toBe(true);
    expect(originAllowed(req({ Origin: "https://evil.example" }), env)).toBe(false);
    expect(originAllowed(req({ Origin: "null" }), env)).toBe(false);
  });

  it("Absender: letzter Eintrag in X-Forwarded-For", () => {
    expect(clientAddress(req({ "X-Forwarded-For": "1.1.1.1, 10.0.0.2" }))).toBe("10.0.0.2");
    expect(clientAddress(req({}))).toBe("unbekannt");
  });

  it("405 mit Allow: POST", async () => {
    const res = methodNotAllowed();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
    expect((await res.json()).error.code).toBe(-32000);
  });

  it("Größengrenzen", () => {
    expect(mcpUploadLimit({} as NodeJS.ProcessEnv)).toBe(10 * 1024 * 1024);
    expect(mcpUploadLimit({ MCP_MAX_UPLOAD_BYTES: "1000" } as NodeJS.ProcessEnv)).toBe(1000);
    expect(mcpWriteBodyLimit({ MCP_MAX_UPLOAD_BYTES: "3000" } as NodeJS.ProcessEnv)).toBe(4000 + MCP_MAX_BODY_BYTES);
  });

  it("öffentliche Adresse ohne Schrägstrich am Ende", () => {
    expect(publicBaseUrl({ AUTH_URL: "https://brain.example.de/" } as NodeJS.ProcessEnv)).toBe("https://brain.example.de");
    expect(publicBaseUrl({ AUTH_URL: "javascript:alert(1)" } as NodeJS.ProcessEnv)).toBeNull();
    expect(publicBaseUrl({} as NodeJS.ProcessEnv)).toBeNull();
  });

  it("Fehlertexte verraten nichts über Existenz, Unbekanntes nur mit Kennung", () => {
    expect(toolErrorText(new NotFoundError("Notiz nicht gefunden."), "t")).toBe(toolErrorText(new NotFoundError(), "t"));
    expect(toolErrorText(new AccessDeniedError(), "t")).toContain("[FORBIDDEN]");
    expect(toolErrorText(new ConflictError("weiter"), "t")).toContain("[CONFLICT]");
    expect(toolErrorText(new ValidationError("kaputt"), "t")).toBe("Invalid input: kaputt [VALIDATION]");
    const orig = console.error;
    console.error = () => undefined;
    try {
      const msg = toolErrorText(new Error("SELECT * FROM geheim"), "t");
      expect(msg).toMatch(/^Internal error \(reference [0-9a-f]{8}\)/);
      expect(msg).not.toContain("geheim");
    } finally {
      console.error = orig;
    }
  });

  it("Daten-Markierung mit Kennung je Anfrage", () => {
    const ctx = { nonce: "abcd1234" } as Parameters<typeof dataBlock>[0];
    expect(dataBlock(ctx, 'note "x"\n1', "Text")).toBe('<<<DATA abcd1234 source="note  x 1">>>\nText\n<<<END DATA abcd1234>>>');
    expect(INSTRUCTIONS).toContain("<<<DATA");
  });

  it("Textfenster und Fortsetzung", () => {
    const w = textWindow("abcdefghij", 2, 3);
    expect(w).toMatchObject({ part: "cde", start: 2, end: 5, total: 10, more: true });
    expect(continuation(w)).toContain("offset=5");
    expect(continuation(textWindow("abc", 0, 10))).toBe("");
  });

  it("gezieltes Ersetzen: eindeutig oder Fehler", () => {
    expect(applyEdits("a b c", [{ old_text: "b", new_text: "B" }])).toBe("a B c");
    expect(() => applyEdits("a b b", [{ old_text: "b", new_text: "B" }])).toThrow(/mehrfach/);
    expect(() => applyEdits("a", [{ old_text: "x", new_text: "B" }])).toThrow(/nicht vor/);
  });

  it("Mermaid-Zaun und Upload-Inhalt", () => {
    expect(stripFence("```mermaid\ngraph TD\n A-->B\n```")).toBe("graph TD\n A-->B");
    expect(stripFence("graph TD")).toBe("graph TD");
    expect(decodeUploadContent({ text: "hä" }, 10).toString("utf8")).toBe("hä");
    expect(decodeUploadContent({ base64: "data:text/plain;base64,aGFsbG8=" }, 10).toString()).toBe("hallo");
    expect(() => decodeUploadContent({ base64: "%%%" }, 10)).toThrow(ValidationError);
    expect(() => decodeUploadContent({ text: "x".repeat(11) }, 10)).toThrow(/zu groß/);
    expect(() => decodeUploadContent({}, 10)).toThrow(/Genau eins/);
    expect(documentText({ format: "pages", pages: ["a", "b"] })).toBe("--- Seite 1 ---\na\n\n--- Seite 2 ---\nb");
  });

  it("Werkzeuggruppen sind eindeutig benannt", () => {
    const names = TOOL_GROUPS.map((g) => g.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
