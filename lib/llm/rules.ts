/**
 * Regeln der KI-Zuweisung als reine Funktionen (tests/llm/rules.test.ts).
 *
 * Datenschutz-Zusage: Inhalte eines Ortes gehen NUR an den Endpunkt, der an
 * genau diesem Ort wirksam ist — sonst nirgendwohin.
 *
 *  1. Standard ist „keine KI“: Ein Projekt ohne Zuweisung nutzt kein LLM.
 *  2. Ein Topic ohne eigene Zuweisung erbt die des Projekts (Endpunkt UND
 *     Schalter). Eine eigene Zuweisung ersetzt sie ganz — auch durch „keins“.
 *  3. Ein ausgeschalteter oder fehlender Endpunkt bedeutet „keine KI“ — es
 *     gibt NIE einen Rückfall auf einen anderen Endpunkt (auch nicht auf den
 *     des Projekts).
 */
import type { LlmLocation, LlmProvider } from "@prisma/client";

export type AssignmentRow = { endpointId: string | null; answers: boolean; summaries: boolean };

export type EndpointInfo = {
  id: string;
  name: string;
  provider: LlmProvider;
  location: LlmLocation;
  model: string;
  enabled: boolean;
  supportsVision: boolean;
};

/** Funktion, die an einem Ort eingeschaltet sein kann. Stufe 2 ergänzt hier weitere. */
export type LlmFeature = "answers" | "summaries";

export const LLM_FEATURES: readonly LlmFeature[] = ["answers", "summaries"];

export type EffectiveLlm = {
  /** Wirksamer Endpunkt oder null (keine KI an diesem Ort). */
  endpoint: EndpointInfo | null;
  features: Record<LlmFeature, boolean>;
  /** Woher die Einstellung kommt. */
  origin: "topic" | "project" | "default";
  /** Grund, wenn kein Endpunkt wirkt. */
  reason: "none" | "disabled" | null;
};

const OFF: Record<LlmFeature, boolean> = { answers: false, summaries: false };

/** Wirksame Zuweisung aus den Zeilen von Projekt und (optional) Topic. */
export function resolveEffective(
  project: AssignmentRow | null,
  topic: AssignmentRow | null,
  endpoints: ReadonlyMap<string, EndpointInfo>,
): EffectiveLlm {
  const row = topic ?? project;
  const origin = topic ? "topic" : project ? "project" : "default";
  if (!row || !row.endpointId) return { endpoint: null, features: OFF, origin, reason: "none" };
  const ep = endpoints.get(row.endpointId);
  if (!ep || !ep.enabled) return { endpoint: null, features: OFF, origin, reason: "disabled" };
  return { endpoint: ep, features: { answers: row.answers, summaries: row.summaries }, origin, reason: null };
}

/** Darf an diesem Ort diese Funktion laufen — und wenn ja, mit welchem Endpunkt? */
export function endpointFor(eff: EffectiveLlm, feature: LlmFeature): EndpointInfo | null {
  return eff.endpoint && eff.features[feature] ? eff.endpoint : null;
}

export function placeKey(place: { projectId: string; topicId?: string | null }): string {
  return place.topicId ? `topic:${place.topicId}` : `project:${place.projectId}`;
}

export const LOCATION_LABEL: Record<LlmLocation, string> = {
  LOCAL: "im eigenen Netz",
  EXTERNAL: "fremder Dienst",
};

export const PROVIDER_LABEL: Record<LlmProvider, string> = {
  OPENAI_COMPATIBLE: "OpenAI-kompatibel",
  ANTHROPIC: "Anthropic (Claude)",
};

export const FEATURE_LABEL: Record<LlmFeature, string> = {
  answers: "Fragen beantworten (Suche)",
  summaries: "Zusammenfassen und Verschlagworten",
};
