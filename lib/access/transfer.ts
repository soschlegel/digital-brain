/**
 * Export als ZIP und Transfer-Ablage: Prüfungen ohne Datenbankzugriff.
 */
import { AccessDeniedError } from "@/lib/errors";

import { canExportContent, canUseTransfer, type TransferAction } from "./rules";
import type { Actor } from "./types";

/** Export als ZIP: nur Web-Sitzung (Regel canExportContent), sonst AccessDeniedError. */
export function requireExportAccess(actor: Actor): void {
  if (!canExportContent(actor)) throw new AccessDeniedError("Exportieren geht nur in der Web-Oberfläche, nicht mit einem API-Key.");
}

/**
 * Transfer-Ablage: wirft AccessDeniedError, wenn der Akteur sie so nicht
 * nutzen darf (Regel in rules.ts, canUseTransfer). Kein Datenbankzugriff —
 * steht hier neben den anderen `require…`-Prüfungen der Dienste.
 */
export function requireTransferAccess(actor: Actor, action: TransferAction): void {
  if (!canUseTransfer(actor, action)) {
    throw new AccessDeniedError(
      action === "read"
        ? "Dieser API-Key darf die Transfer-Ablage nicht lesen."
        : action === "send"
          ? "Dieser API-Key darf nichts in die Transfer-Ablage legen."
          : "Transfer-Einträge lassen sich nur in der Web-Oberfläche verlängern, löschen oder übernehmen.",
    );
  }
}
