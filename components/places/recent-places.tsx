"use client";

import { createContext, useContext } from "react";

/**
 * „Zuletzt benutzt“ der Ortswahl: die zuletzt besuchten Orte der Person
 * (`PlaceVisit`, aus den ohnehin geladenen Daten der Seitenleiste) — einmal
 * im App-Layout bereitgestellt, damit nicht jedes Formular sie laden muss.
 * Schlüssel `projektId/topicId`, jüngster zuerst. Rechte spielen hier keine
 * Rolle: Die Ortswahl zeigt davon nur, was in ihren eigenen Daten steht.
 */
const RecentPlaces = createContext<readonly string[]>([]);

export function RecentPlacesProvider({ keys, children }: { keys: readonly string[]; children: React.ReactNode }) {
  return <RecentPlaces.Provider value={keys}>{children}</RecentPlaces.Provider>;
}

export function useRecentPlaces(): readonly string[] {
  return useContext(RecentPlaces);
}
