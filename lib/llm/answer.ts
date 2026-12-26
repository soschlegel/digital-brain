/**
 * Funktion A: Fragen beantworten in der Suche.
 *
 * Kontext sind die besten Treffer der hybriden Suche (lib/rag/search.ts) —
 * also genau das, was der Nutzer lesen darf. Zusätzlich gilt die
 * Datenschutz-Zusage: Ein Treffer geht nur an den Endpunkt, der an SEINEM
 * Ort wirkt und dort „Fragen beantworten“ erlaubt. Die Treffer werden
 * deshalb nach wirksamem Endpunkt gruppiert; eine Antwort nutzt genau EINE
 * Gruppe. Standard ist die Gruppe mit dem höchsten Gesamtrang; der Nutzer
 * kann eine andere wählen. Treffer anderer Gruppen und von Orten ohne KI
 * gehen nicht in den Prompt — die Oberfläche nennt sie samt Grund.
 *
 * Antworten werden nicht gespeichert.
 */
import { z } from "zod";

import type { Actor } from "@/lib/access";
import { search, SOURCE_TYPES, type SearchHit } from "@/lib/rag/search";
import { prisma } from "@/lib/prisma";

import { markEndpointFailure, markEndpointOk, recordUsage, release, tryAcquire } from "./availability";
import { createLlmClient, type LlmClientDeps, type LlmUsageInfo } from "./client";
import { targetOf } from "./endpoints";
import { LlmError } from "./errors";
import { effectiveLlmMany } from "./placement";
import { answerSystemPrompt, answerUserPrompt, boundary, type AnswerSource } from "./prompts";
import { endpointFor, placeKey, type EffectiveLlm, type EndpointInfo } from "./rules";
import { isSummaryHeading } from "./summary-index";

export const answerInput = z.object({
  query: z.string().trim().min(1, "Frage fehlt.").max(500, "Frage ist zu lang."),
  projectId: z.string().min(1).max(100).optional(),
  topicId: z.string().min(1).max(100).optional(),
  sourceTypes: z.array(z.enum(SOURCE_TYPES)).max(10).optional(),
  /** Stichwort-Filter der Suche (lib/tags) — dieselben Treffer wie auf der Seite. */
  tags: z.array(z.string().min(1).max(200)).max(10).optional(),
  /** Gewählte Gruppe (Endpunkt); ohne = die mit dem höchsten Rang. */
  endpointId: z.string().min(1).max(100).optional(),
});
export type AnswerInput = z.input<typeof answerInput>;

/** Treffer, die in die Antwort einfließen können (vor der Gruppierung). */
export const ANSWER_HITS = 12;

export type ExcludedReason = "no-llm" | "answers-off" | "other-endpoint";

export type AnswerGroup = { endpoint: Pick<EndpointInfo, "id" | "name" | "location" | "model">; hits: number; score: number };

export type AnswerPlan = {
  /** Gewählte Gruppe oder null (kein Treffer an einem Ort mit KI). */
  group: AnswerGroup | null;
  groups: AnswerGroup[];
  /**
   * Nummerierte Auszüge der Antwort (nur Treffer der Gruppe), je Abschnitt
   * eine Nummer — so stehen sie im Prompt, und so zitiert das Modell [n].
   * `source` kennzeichnet die Quelle (Art und Id), damit die Anzeige mehrere
   * Abschnitte derselben Notiz als eine Quelle zusammenfassen kann
   * (lib/llm/source-list.ts), ohne die Nummern zu ändern.
   */
  sources: Array<{ n: number; title: string; href: string; chunkId: string; source: string }>;
  excluded: Array<{ title: string; href: string; reason: ExcludedReason }>;
  /** Intern: Treffer der Gruppe für den Prompt. */
  hits: SearchHit[];
};

/**
 * Ordnet Treffer ihren wirksamen Endpunkten zu und wählt eine Gruppe. Rein
 * (bis auf die übergebene Zuordnung), getestet in tests/llm/answer.test.ts.
 */
export function planAnswer(hits: readonly SearchHit[], effective: ReadonlyMap<string, EffectiveLlm>, chosen?: string): AnswerPlan {
  const groups = new Map<string, AnswerGroup & { list: SearchHit[] }>();
  const reasons = new Map<string, ExcludedReason>();
  for (const h of hits) {
    const eff = effective.get(placeKey(h));
    const ep = eff ? endpointFor(eff, "answers") : null;
    if (!ep) {
      reasons.set(h.chunkId, eff?.endpoint ? "answers-off" : "no-llm");
      continue;
    }
    const g = groups.get(ep.id) ?? { endpoint: { id: ep.id, name: ep.name, location: ep.location, model: ep.model }, hits: 0, score: 0, list: [] };
    g.hits++;
    g.score += h.score;
    g.list.push(h);
    groups.set(ep.id, g);
  }
  const ordered = [...groups.values()].sort((a, b) => b.score - a.score || b.hits - a.hits);
  const pick = (chosen && groups.get(chosen)) || ordered[0] || null;
  const inGroup = new Set(pick?.list.map((h) => h.chunkId) ?? []);
  const sources: AnswerPlan["sources"] = [];
  const excluded: AnswerPlan["excluded"] = [];
  for (const h of hits) {
    if (inGroup.has(h.chunkId)) sources.push({ n: sources.length + 1, title: h.title, href: h.href, chunkId: h.chunkId, source: `${h.sourceType}:${h.sourceId}` });
    else excluded.push({ title: h.title, href: h.href, reason: reasons.get(h.chunkId) ?? "other-endpoint" });
  }
  const strip = (g: AnswerGroup & { list: SearchHit[] }): AnswerGroup => ({ endpoint: g.endpoint, hits: g.hits, score: g.score });
  return { group: pick ? strip(pick) : null, groups: ordered.map(strip), sources, excluded, hits: pick?.list ?? [] };
}

/** Auszüge für den Prompt bis zur Kontextgrenze des Endpunkts. */
export function answerSources(hits: readonly SearchHit[], budgetChars: number): AnswerSource[] {
  const out: AnswerSource[] = [];
  let used = 0;
  for (const [i, h] of hits.entries()) {
    const room = budgetChars - used;
    if (room < 200) break;
    const text = h.content.length > room ? `${h.content.slice(0, room)} …` : h.content;
    out.push({ n: i + 1, title: h.title, text });
    used += text.length + 120;
  }
  return out;
}

export type AnswerEvent =
  | { type: "meta"; group: AnswerGroup | null; groups: AnswerGroup[]; sources: AnswerPlan["sources"]; excluded: AnswerPlan["excluded"]; /** Treffer nur aus der Wortsuche (lib/rag/search.ts). */ textOnly: boolean }
  | { type: "delta"; text: string }
  | { type: "done"; usage: LlmUsageInfo }
  | { type: "error"; message: string; kind?: string };

/**
 * Sucht, plant und streamt die Antwort als Folge von Ereignissen. Fehler
 * des Endpunkts kommen als Ereignis `error` (die Treffer der Suche bleiben
 * davon unberührt). Rechte: wie die Suche (Leserecht im SQL) plus die
 * Zuweisung je Ort.
 */
export async function* answerQuestion(actor: Actor, raw: AnswerInput, opts: { signal?: AbortSignal; embedQuery?: (q: string) => Promise<number[]> } & LlmClientDeps = {}): AsyncGenerator<AnswerEvent> {
  const input = answerInput.parse(raw);
  const { hits, textOnly } = await search(
    actor,
    { query: input.query, projectId: input.projectId, topicId: input.topicId, sourceTypes: input.sourceTypes, tags: input.tags, limit: ANSWER_HITS },
    opts.embedQuery ? { embedQuery: opts.embedQuery } : {},
  );
  // Abschnitte aus automatisch erzeugten Kurzfassungen nicht wieder einspeisen
  // (doppelt zum Quelltext und selbst Modellausgabe).
  const own = hits.filter((h) => !isSummaryHeading(h.position.heading));
  const effective = await effectiveLlmMany(own.map((h) => ({ projectId: h.projectId, topicId: h.topicId })));
  const plan = planAnswer(own, effective, input.endpointId);
  yield { type: "meta", group: plan.group, groups: plan.groups, sources: plan.sources, excluded: plan.excluded, textOnly };
  if (!plan.group) {
    yield { type: "error", kind: "no-group", message: hits.length ? "Für die Orte dieser Treffer ist „Fragen beantworten“ nicht eingerichtet." : "Keine Treffer — ohne Treffer gibt es keine Antwort." };
    return;
  }
  const endpoint = await prisma.llmEndpoint.findUnique({ where: { id: plan.group.endpoint.id } });
  if (!endpoint || !endpoint.enabled) {
    yield { type: "error", message: "Der KI-Endpunkt ist ausgeschaltet." };
    return;
  }
  if (!tryAcquire(endpoint.id, endpoint.maxConcurrent)) {
    yield { type: "error", kind: "busy", message: "Der KI-Endpunkt ist gerade ausgelastet. Bitte gleich noch einmal versuchen." };
    return;
  }
  try {
    const id = boundary();
    const sources = answerSources(plan.hits, Math.max(2000, endpoint.contextChars - 2000));
    const client = createLlmClient(targetOf(endpoint), { fetch: opts.fetch });
    const queue: string[] = [];
    let wake: (() => void) | null = null;
    let finished = false;
    let failure: LlmError | null = null;
    let usage: LlmUsageInfo | null = null;
    const run = client
      .stream({ system: answerSystemPrompt(id), user: answerUserPrompt(id, input.query, sources), signal: opts.signal }, (d) => {
        queue.push(d);
        wake?.();
      })
      .then(
        (r) => {
          usage = r.usage;
        },
        (err) => {
          failure = err instanceof LlmError ? err : new LlmError("invalid");
        },
      )
      .finally(() => {
        finished = true;
        wake?.();
      });
    for (;;) {
      while (queue.length) yield { type: "delta", text: queue.shift()! };
      if (finished) break;
      await new Promise<void>((r) => (wake = r));
      wake = null;
    }
    await run;
    while (queue.length) yield { type: "delta", text: queue.shift()! };
    const err = failure as LlmError | null;
    if (err) {
      if (err.kind !== "aborted") {
        await recordUsage(endpoint.id, "answer", null);
        if (err.endpointLevel) await markEndpointFailure(endpoint.id, err);
      }
      yield { type: "error", kind: err.kind, message: err.message };
      return;
    }
    await recordUsage(endpoint.id, "answer", usage);
    await markEndpointOk(endpoint.id);
    yield { type: "done", usage: usage! };
  } finally {
    release(endpoint.id);
  }
}
