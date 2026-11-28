"use client";

import { useState } from "react";

import { ActionForm } from "@/components/action-form";
import type { ActionState } from "@/lib/action";
import { MERMAID_TEMPLATES } from "@/lib/diagrams/templates";

/** Neue Grafik: Titel, Art und (bei Mermaid) Vorlage. */
export function CreateDiagramForm({ action }: { action: (s: ActionState, f: FormData) => Promise<ActionState> }) {
  const [kind, setKind] = useState<"MERMAID" | "EXCALIDRAW">("MERMAID");
  return (
    <ActionForm action={action} submitLabel="Grafik anlegen" className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="new-diagram-title" className="label">
            Titel
          </label>
          <input id="new-diagram-title" name="title" required maxLength={200} className="input" />
        </div>
        <div>
          <label htmlFor="new-diagram-kind" className="label">
            Art
          </label>
          <select
            id="new-diagram-kind"
            name="kind"
            className="input"
            value={kind}
            onChange={(e) => setKind(e.target.value === "EXCALIDRAW" ? "EXCALIDRAW" : "MERMAID")}
          >
            <option value="MERMAID">Mermaid (Text)</option>
            <option value="EXCALIDRAW">Excalidraw (Zeichnung)</option>
          </select>
        </div>
        {kind === "MERMAID" && (
          <div>
            <label htmlFor="new-diagram-template" className="label">
              Vorlage
            </label>
            <select id="new-diagram-template" name="template" className="input" defaultValue={MERMAID_TEMPLATES[0].id}>
              {MERMAID_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </ActionForm>
  );
}
