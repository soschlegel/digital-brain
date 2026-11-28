/**
 * ANDOCKSTELLE MCP (Streamable HTTP, zustandslos). Der MCP-Bereich ersetzt
 * diese Datei; Anmeldung über `bearerToken` + `actorFromApiKey`
 * (lib/auth/api-keys.ts), Rechte über lib/access.
 */
const notYet = () =>
  Response.json(
    { jsonrpc: "2.0", error: { code: -32601, message: "MCP ist noch nicht verfügbar." }, id: null },
    { status: 501 },
  );

export const GET = notYet;
export const POST = notYet;
export const DELETE = notYet;
