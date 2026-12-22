"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

/**
 * Merkt sich auf der Teilen-Seite die Adresse des gerade angelegten Links.
 * Sie steht hervorgehoben über dem Formular; die Liste „Aktive Links“
 * darunter zeigt bei genau diesem Link nur einen Verweis nach oben statt
 * dieselbe Adresse ein zweites Mal. Ohne Provider (Freigaben, Mitglieder)
 * bleibt alles wie gehabt.
 */
const CreatedShare = createContext<{ path: string | null; set: (path: string) => void }>({ path: null, set: () => {} });

export function CreatedShareProvider({ children }: { children: ReactNode }) {
  const [path, set] = useState<string | null>(null);
  return <CreatedShare.Provider value={{ path, set }}>{children}</CreatedShare.Provider>;
}

export function useCreatedShare() {
  return useContext(CreatedShare);
}
