"use client";

import { useState } from "react";

import { ActionForm } from "@/components/action-form";
import { ProjectFields } from "@/components/project-fields";
import { ProjectColorField } from "@/components/shell/color-field";
import { ProjectIconField } from "@/components/shell/icon-field";
import type { ActionState } from "@/lib/action";
import type { ProjectColor } from "@/lib/projects/colors";
import type { ProjectIcon } from "@/lib/projects/icons";
import { changedSlug, slugChangeEffects } from "@/lib/projects/slug-change";

type Props = {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  kind: "Projekt" | "Topic";
  idPrefix: string;
  defaults: { name: string; slug: string; description: string };
  /** Nur Projekt: Zahl der (für den Bearbeiter sichtbaren) Repos — ihre Clone-Adressen enthalten den Kurznamen. */
  repoCount?: number;
  /** Nur Projekt: wirksame Farbe (Radio-Gruppe „Farbe“). */
  color?: ProjectColor;
  /** Nur Projekt: Symbol (Radio-Gruppe „Symbol“, null = keins). */
  icon?: ProjectIcon | null;
};

/**
 * Bearbeiten von Projekt bzw. Topic: Name, Kurzname, Beschreibung. Ändert
 * sich der Kurzname, steht ein Hinweis unter den Feldern und vor dem
 * Speichern kommt eine Rückfrage. Verweise in Notizen (`/verweis/…`) bleiben
 * gültig. Ohne JavaScript speichert das Formular ohne Rückfrage.
 */
export function PlaceEditForm({ action, kind, idPrefix, defaults, repoCount, color, icon }: Props) {
  const [next, setNext] = useState<string | null>(null);
  const effects = slugChangeEffects(kind, repoCount);

  return (
    <ActionForm
      action={action}
      submitLabel="Speichern"
      resetOnSuccess={false}
      confirm={(form) => {
        const slug = changedSlug(String(new FormData(form).get("slug") ?? ""), defaults.slug);
        return slug ? `Kurzname von „${defaults.slug}“ auf „${slug}“ ändern?\n\n${effects}` : null;
      }}
    >
      <div
        className="flex flex-col gap-3"
        onInput={(e) => {
          const t = e.target as HTMLInputElement;
          if (t.name === "slug") setNext(changedSlug(t.value, defaults.slug));
        }}
      >
        {color && <ProjectColorField idPrefix={idPrefix} value={color} />}
        {icon !== undefined && <ProjectIconField idPrefix={idPrefix} value={icon} />}
        <ProjectFields idPrefix={idPrefix} kind={kind} defaults={defaults} />
        {next && (
          <p className="rounded border border-danger/30 bg-danger/5 p-2 text-sm" data-testid="slug-change-notice">
            <strong>Neuer Kurzname „{next}“:</strong> {effects}
          </p>
        )}
      </div>
    </ActionForm>
  );
}
