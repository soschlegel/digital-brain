import { afterEach, describe, expect, it } from "vitest";

import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { CONNECTOR_URL_KEY, effectiveConnectorUrl, setConnectorUrl, storedConnectorUrl } from "@/lib/settings/connector";

import { hasTestDb, makeUser } from "./helpers";

describe.skipIf(!hasTestDb)("Adresse des KI-Connectors (Verwaltung)", () => {
  afterEach(async () => {
    await prisma.instanceSetting.deleteMany({ where: { key: CONNECTOR_URL_KEY } });
  });

  it("Admin setzt und entfernt sie; Einstellung hat Vorrang vor MCP_CONNECTOR_URL; Audit", async () => {
    const { actor } = await makeUser("ADMIN");
    const env = { MCP_CONNECTOR_URL: "https://env.example.org/mcp" } as unknown as NodeJS.ProcessEnv;
    expect(await effectiveConnectorUrl(env)).toBe("https://env.example.org/mcp");

    expect(await setConnectorUrl(actor, "https://gw.example.org/brain")).toBe("https://gw.example.org/brain");
    expect(await storedConnectorUrl()).toBe("https://gw.example.org/brain");
    expect(await effectiveConnectorUrl(env)).toBe("https://gw.example.org/brain");

    expect(await setConnectorUrl(actor, "   ")).toBeNull();
    expect(await storedConnectorUrl()).toBeNull();
    expect(await effectiveConnectorUrl(env)).toBe("https://env.example.org/mcp");

    const logs = await prisma.auditLog.findMany({ where: { userId: actor.userId, action: "settings.connector_url" }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => (l.details as { url: string | null }).url)).toEqual(["https://gw.example.org/brain", null]);
  });

  it("ungültige Adressen, Nicht-Admins und API-Keys werden abgelehnt", async () => {
    const { actor: admin } = await makeUser("ADMIN");
    const { actor: user } = await makeUser();
    await expect(setConnectorUrl(admin, "javascript:alert(1)")).rejects.toBeInstanceOf(ValidationError);
    await expect(setConnectorUrl(admin, "http://gw.example.org")).rejects.toBeInstanceOf(ValidationError);
    await expect(setConnectorUrl(user, "https://gw.example.org")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(
      setConnectorUrl({ kind: "apiKey", userId: admin.userId, userRole: "ADMIN", apiKeyId: "x", scopes: [] }, "https://gw.example.org"),
    ).rejects.toBeInstanceOf(AccessDeniedError);
    expect(await storedConnectorUrl()).toBeNull();
  });
});
