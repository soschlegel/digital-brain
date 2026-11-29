/**
 * Abschnitt „KI-Auswertung“ auf der Übersicht eines Projekts bzw. Topics —
 * nur für Verwalter (die Seite zeigt ihn nur mit Verwaltungsrecht, der
 * Dienst prüft erneut). Eigene Datei, damit die Seiten nur eine Zeile
 * brauchen.
 */
import { setPlaceLlmAction } from "@/app/(app)/projekte/llm-actions";
import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import type { Actor } from "@/lib/access";
import { getPlaceLlmSettings } from "@/lib/llm/placement";
import { FEATURE_LABEL, LOCATION_LABEL, LLM_FEATURES, type EffectiveLlm } from "@/lib/llm/rules";

import { PlaceLlmFields } from "./place-llm-fields";

function describe(eff: EffectiveLlm): string {
  if (!eff.endpoint) return eff.reason === "disabled" ? "keine (zugewiesener Endpunkt ist ausgeschaltet)" : "keine";
  const features = LLM_FEATURES.filter((f) => eff.features[f]).map((f) => FEATURE_LABEL[f]);
  return `${eff.endpoint.name} (${LOCATION_LABEL[eff.endpoint.location]})${features.length ? ` — ${features.join(", ")}` : " — alle Funktionen aus"}`;
}

export async function PlaceLlmSettings({ actor, projectId, topicId }: { actor: Actor; projectId: string; topicId?: string }) {
  const s = await getPlaceLlmSettings(actor, { projectId, topicId });
  // Ohne eingerichtete Endpunkte (und ohne Zuweisung) ist hier nichts zu wählen.
  if (s.choices.length === 0 && !s.own?.endpointId) return null;
  const initialMode = s.own ? (s.own.endpointId ?? "none") : s.kind === "topic" ? "inherit" : "none";
  const inheritedLabel = s.inherited ? (s.inherited.endpoint ? s.inherited.endpoint.name : "keine") : null;
  return (
    <section className="card flex max-w-xl flex-col gap-3" data-testid="llm-place-settings">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">KI-Auswertung</h2>
        <HelpLink to="kiOrt" />
      </div>
      <p className="text-sm" data-testid="llm-place-effective">
        Wirksam: {describe(s.effective)}
        {s.effective.origin === "project" && s.kind === "topic" ? " — vom Projekt geerbt" : ""}
      </p>
      <ActionForm action={setPlaceLlmAction.bind(null, projectId, topicId ?? null)} submitLabel="Speichern" resetOnSuccess={false}>
        <PlaceLlmFields
          idPrefix={topicId ? "llm-topic" : "llm-project"}
          kind={s.kind}
          choices={s.choices}
          initialMode={initialMode}
          initialAnswers={s.own?.endpointId ? s.own.answers : true}
          initialSummaries={s.own?.endpointId ? s.own.summaries : true}
          inheritedLabel={inheritedLabel}
        />
      </ActionForm>
    </section>
  );
}
