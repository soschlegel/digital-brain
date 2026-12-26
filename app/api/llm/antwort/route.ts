/**
 * POST /api/llm/antwort — KI-Antwort zu einer Suche, gestreamt als NDJSON
 * (je Zeile ein Ereignis aus lib/llm/answer.ts: meta, delta, done, error).
 *
 * Nur Web-Sitzung (kein API-Key: der KI-Assistent am anderen Ende ist selbst
 * ein LLM), eigene Anfragegrenze je Nutzer, Herkunftsprüfung. Bricht der
 * Browser ab („Abbrechen“ oder Seite verlassen), wird die Anfrage an den
 * Endpunkt abgebrochen. Kopfzeilen gegen Pufferung: `Cache-Control:
 * no-transform` (Next.js komprimiert dann nicht) und `X-Accel-Buffering: no`
 * (nginx); Hinweise für andere Proxys in docs/betrieb/reverse-proxy.md.
 */
import { requireActor } from "@/lib/auth/session";
import { readJsonLimited } from "@/lib/http/body";
import { assertSameOrigin } from "@/lib/http/origin";
import { apiError } from "@/lib/http/response";
import { answerInput, answerQuestion } from "@/lib/llm/answer";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Frage (≤ 500 Zeichen) und Filter — reichlich bemessen. */
const REQUEST_MAX_BYTES = 64 * 1024;

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor();
    const limited = rateLimitResponse("llmAnswer", actor.userId);
    if (limited) return limited;
    const input = answerInput.parse(await readJsonLimited(req, REQUEST_MAX_BYTES));
    const events = answerQuestion(actor, input, { signal: req.signal });
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { value, done } = await events.next();
          if (done) {
            controller.close();
            return;
          }
          controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
        } catch (err) {
          const message = err instanceof Error && "status" in err ? err.message : "Interner Fehler.";
          if (!(err instanceof Error && "status" in err)) console.error("[llm] Antwort:", err);
          controller.enqueue(encoder.encode(`${JSON.stringify({ type: "error", message })}\n`));
          controller.close();
        }
      },
      async cancel() {
        await events.return(undefined);
      },
    });
    return new Response(body, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return apiError(err);
  }
}
