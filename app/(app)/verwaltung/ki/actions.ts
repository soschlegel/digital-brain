"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireAdmin } from "@/lib/auth/session";
import { createEndpoint, deleteEndpoint, getEndpoint, setEndpointEnabled, testEndpoint, updateEndpoint, type EndpointInput } from "@/lib/llm/endpoints";
import { requestSummaryBackfill } from "@/lib/llm/summary";

function num(form: FormData, name: string): number {
  const v = Number(field(form, name).trim());
  return Number.isFinite(v) ? Math.round(v) : Number.NaN;
}

function readForm(form: FormData): EndpointInput {
  return {
    name: field(form, "name"),
    provider: field(form, "provider") as EndpointInput["provider"],
    baseUrl: field(form, "baseUrl"),
    model: field(form, "model"),
    apiKey: field(form, "apiKey"),
    clearApiKey: form.get("clearApiKey") === "on",
    location: field(form, "location") as EndpointInput["location"],
    supportsVision: form.get("supportsVision") === "on",
    contextChars: num(form, "contextChars"),
    maxOutputTokens: num(form, "maxOutputTokens"),
    timeoutSeconds: num(form, "timeoutSeconds"),
    maxConcurrent: num(form, "maxConcurrent"),
    selectable: form.get("selectable") === "on",
    supportsTranscription: form.get("supportsTranscription") === "on",
    transcriptionModel: field(form, "transcriptionModel"),
    transcriptionMaxMb: field(form, "transcriptionMaxMb").trim() ? num(form, "transcriptionMaxMb") : 24,
  };
}

// Datenschutzerklärung, Ort-Einstellungen und Suche hängen an den Endpunkten.
const refresh = () => revalidatePath("/", "layout");

export async function createEndpointAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await createEndpoint(await requireAdmin(), { ...readForm(form), enabled: form.get("enabled") === "on" });
    return { message: "KI-Endpunkt angelegt. Jetzt „Verbindung testen“." };
  });
  refresh();
  return res;
}

export async function updateEndpointAction(id: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const actor = await requireAdmin();
    const { privatePlacesReset: n } = await updateEndpoint(actor, id, readForm(form));
    // Andere Adresse oder anderes Modell: Bestand der Orte mit Zusammenfassen nachziehen.
    if ((await getEndpoint(actor, id)).enabled) await requestSummaryBackfill();
    if (n === 0) return { message: "Gespeichert." };
    return {
      message: `Gespeichert. Neue Adresse: ${n === 1 ? "1 Ort in einem privaten Projekt steht" : `${n} Orte in privaten Projekten stehen`} jetzt auf „keine KI-Auswertung“ und ${n === 1 ? "muss" : "müssen"} dort neu gewählt werden.`,
    };
  });
  refresh();
  return res;
}

/** Schalter „Eingeschaltet“ an der Karte eines Endpunkts. */
export async function setEndpointEnabledAction(id: string, enabled: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setEndpointEnabled(await requireAdmin(), id, enabled);
    // Wieder eingeschaltet: Bestand der Orte mit Zusammenfassen nachziehen.
    if (enabled) await requestSummaryBackfill();
    return { message: enabled ? "Endpunkt eingeschaltet." : "Endpunkt ausgeschaltet. Orte, die ihn nutzen, bleiben zugewiesen." };
  });
  refresh();
  return res;
}

export async function deleteEndpointAction(id: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const { places } = await deleteEndpoint(await requireAdmin(), id);
    return { message: places ? `Gelöscht. ${places} Orte stehen jetzt auf „keine KI-Auswertung“.` : "Gelöscht." };
  });
  refresh();
  return res;
}

export async function testEndpointAction(id: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await testEndpoint(await requireAdmin(), id);
    if (!r.ok) return { ok: false, error: r.message };
    return { message: r.message };
  });
  revalidatePath("/verwaltung/ki");
  return res;
}
