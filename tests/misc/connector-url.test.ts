import { describe, expect, it } from "vitest";

import { ValidationError } from "@/lib/errors";
import { connectorUrlOrNull, envConnectorUrl, parseConnectorUrl } from "@/lib/settings/connector";

const asEnv = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

describe("Adresse des claude.ai-Connectors", () => {
  it("nimmt nur https-Adressen ohne Zugangsdaten", () => {
    expect(parseConnectorUrl("  https://gw.example.org/mcp  ")).toBe("https://gw.example.org/mcp");
    expect(parseConnectorUrl("https://GW.example.org")).toBe("https://gw.example.org/");
    for (const bad of [
      "http://gw.example.org",
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:x",
      "file:///etc/passwd",
      "https://user:pass@gw.example.org",
      "//gw.example.org",
      "gw.example.org",
      "https://",
      "",
      `https://gw.example.org/${"x".repeat(600)}`,
    ]) {
      expect(() => parseConnectorUrl(bad), bad).toThrow(ValidationError);
      expect(connectorUrlOrNull(bad), bad).toBeNull();
    }
  });

  it("Rückfall aus MCP_CONNECTOR_URL nur, wenn gültig", () => {
    expect(envConnectorUrl(asEnv({ MCP_CONNECTOR_URL: "https://gw.example.org/x" }))).toBe("https://gw.example.org/x");
    expect(envConnectorUrl(asEnv({ MCP_CONNECTOR_URL: "javascript:alert(1)" }))).toBeNull();
    expect(envConnectorUrl(asEnv({}))).toBeNull();
  });
});
