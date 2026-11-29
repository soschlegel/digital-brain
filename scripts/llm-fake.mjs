// Schein-Server für KI-Endpunkte — NUR für Tests (Vitest und E2E). Spricht
// beide Schnittstellen der App (lib/llm/client.ts):
//
//   OpenAI-kompatibel   GET  /<modus>/v1/models
//                       POST /<modus>/v1/chat/completions   (mit/ohne stream)
//   Anthropic           POST /<modus>/v1/messages           (mit/ohne stream)
//
// Der Modus im Pfad steuert das Verhalten — so lassen sich mehrere
// „Endpunkte“ mit einem Server anlegen:
//   ok        normale Antworten (Zusammenfassung als JSON, Antwort mit [1])
//   slow      antwortet erst nach 3 s (Zeitlimit-Tests)
//   nonsense  Zusammenfassung ist kein JSON (muss verworfen werden)
//   401       Schlüssel abgelehnt
//   429       überlastet (Retry-After: 1)
//   500       Serverfehler
// „Nicht erreichbar“ testet man mit einer Adresse, auf der niemand lauscht.
//
// GET /__log liefert alle bisherigen Anfragen (Pfad, Kopfzeilen ohne
// Schlüsselwert, System- und Nutzertext), POST /__reset leert die Liste —
// damit prüfen Tests, WELCHE Inhalte an WELCHEN Endpunkt gingen.
import { createServer } from "node:http";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });
}

/** Text zwischen den Daten-Markierungen der App (lib/llm/prompts.ts). */
function dataParts(text) {
  return [...String(text).matchAll(/<<<DATEN \S+ ([^\n]*)>>>\n([\s\S]*?)\n<<<ENDE DATEN/g)].map((m) => ({ label: m[1], body: m[2] }));
}

function summaryJson(user) {
  const part = dataParts(user)[0];
  const title = /Titel: (.*)/.exec(part?.label ?? "")?.[1]?.trim() || "Unbenannt";
  const body = (part?.body ?? "").replace(/[#*`>\-]/g, " ").replace(/\s+/g, " ").trim();
  const first = body.slice(0, 160);
  const words = [];
  for (const w of body.match(/[\p{L}][\p{L}\p{N}]{5,}/gu) ?? []) {
    if (!words.some((x) => x.toLowerCase() === w.toLowerCase())) words.push(w);
    if (words.length >= 4) break;
  }
  if (words.length === 0) words.push("Notiz");
  return JSON.stringify({ kurzfassung: `Kurzfassung zu „${title}“: ${first}`, stichworte: words });
}

function answerText(user) {
  const part = dataParts(user)[0];
  const sentence = (part?.body ?? "keine Auszüge").replace(/\s+/g, " ").trim().slice(0, 120);
  return `Laut den Unterlagen: ${sentence} [1]`;
}

export async function startLlmFake(port = 0) {
  const log = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/__log") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(log));
      return;
    }
    if (url.pathname === "/__reset") {
      log.length = 0;
      res.writeHead(204);
      res.end();
      return;
    }
    const m = /^\/([a-z0-9]+)\/v1\/(models|chat\/completions|messages)$/.exec(url.pathname);
    if (!m) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "nicht gefunden" } }));
      return;
    }
    const [, mode, op] = m;
    const raw = req.method === "POST" ? await readBody(req) : "";
    let body = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      body = {};
    }
    const anthropic = op === "messages";
    const system = anthropic ? (body.system ?? "") : (body.messages?.find((x) => x.role === "system")?.content ?? "");
    const user = anthropic ? (body.messages?.[0]?.content ?? "") : (body.messages?.find((x) => x.role === "user")?.content ?? "");
    log.push({
      mode,
      op,
      at: Date.now(),
      auth: Boolean(req.headers.authorization || req.headers["x-api-key"]),
      anthropicVersion: req.headers["anthropic-version"] ?? null,
      model: body.model ?? null,
      stream: Boolean(body.stream),
      bodyKeys: Object.keys(body),
      system,
      user,
    });

    if (mode === "401") {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }));
      return;
    }
    if (mode === "429") {
      res.writeHead(429, { "Content-Type": "application/json", "Retry-After": "1" });
      res.end(JSON.stringify({ error: { message: "zu viele Anfragen" } }));
      return;
    }
    if (mode === "500") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "kaputt" } }));
      return;
    }
    if (mode === "slow") await sleep(3000);
    if (op === "models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ object: "list", data: [{ id: "fake-model", object: "model" }] }));
      return;
    }

    const isSummary = /JSON-Objekt/.test(system);
    const text = isSummary ? (mode === "nonsense" ? "Gerne! Hier ist eine schöne Zusammenfassung ohne JSON." : summaryJson(user)) : answerText(user);
    const usage = { in: Math.ceil((system.length + user.length) / 4), out: Math.ceil(text.length / 4) };

    if (!body.stream) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify(
          anthropic
            ? { id: "msg_fake", type: "message", role: "assistant", content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: usage.in, output_tokens: usage.out } }
            : { id: "chatcmpl-fake", choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }], usage: { prompt_tokens: usage.in, completion_tokens: usage.out } },
        ),
      );
      return;
    }

    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
    const pieces = text.match(/.{1,12}/gs) ?? [];
    const send = (event, data) => res.write(`${event ? `event: ${event}\n` : ""}data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`);
    if (anthropic) {
      send("message_start", { type: "message_start", message: { id: "msg_fake", usage: { input_tokens: usage.in, output_tokens: 1 } } });
      send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      res.write(": ping\n\n");
      for (const p of pieces) {
        send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: p } });
        await sleep(40);
      }
      send("content_block_stop", { type: "content_block_stop", index: 0 });
      send("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: usage.out } });
      send("message_stop", { type: "message_stop" });
    } else {
      for (const p of pieces) {
        send(null, { choices: [{ index: 0, delta: { content: p }, finish_reason: null }] });
        await sleep(40);
      }
      send(null, { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
      send(null, { choices: [], usage: { prompt_tokens: usage.in, completion_tokens: usage.out } });
      send(null, "[DONE]");
    }
    res.end();
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}`,
    log,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

// Allein gestartet (node scripts/llm-fake.mjs [port]) — zum Ausprobieren von Hand.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop() ?? "")) {
  const s = await startLlmFake(Number(process.argv[2] ?? 0));
  console.log(`LLM-Schein-Server: ${s.url}/ok/v1 (Modi: ok, slow, nonsense, 401, 429, 500)`);
}
