"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Aufgeklappte Archive je Seite und Liste — nur im Speicher der geöffneten
 * App. Nötig, weil React das <details> neu aufbaut, wenn sich die Struktur
 * davor ändert (z. B. die letzte offene Aufgabe einer Liste wird abgehakt,
 * die Liste verschwindet); sonst klappte das Archiv dabei zu.
 */
const openArchives = new Set<string>();

/**
 * „Erledigt (n)“ unter einer Aufgabenliste der gelesenen Notiz
 * (rehypeTaskArchive in components/content/markdown-tasks.tsx). Natives
 * <details>, also per Tastatur bedienbar. Zeigt die Adresse auf eine Aufgabe
 * darin (`#aufgabe-z12`, Links der Aufgaben-Listen und Erinnerungen), klappt
 * es auf und scrollt hin — beim Laden und bei jeder Änderung der Adresse.
 */
export function TaskArchive({ archive, children }: { archive: string; children: ReactNode }) {
  const key = `${usePathname() ?? ""}#${archive}`;
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(() => openArchives.has(key));

  useEffect(() => {
    const reveal = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const target = id ? document.getElementById(id) : null;
      const details = ref.current;
      if (!target || !details || !details.contains(target)) return;
      // Sofort im DOM öffnen, damit das Scrollen das Ziel schon sichtbar findet.
      details.open = true;
      openArchives.add(key);
      setOpen(true);
      target.scrollIntoView({ block: "start" });
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [key]);

  return (
    // Zeigt die Adresse beim Laden auf eine Aufgabe darin, öffnet der Browser
    // das <details> schon vor der Hydrierung selbst (`open` fehlt im Server-HTML).
    <details
      suppressHydrationWarning
      ref={ref}
      open={open}
      onToggle={(e) => {
        const now = e.currentTarget.open;
        if (now) openArchives.add(key);
        else openArchives.delete(key);
        setOpen(now);
      }}
      className="my-2 max-w-[75ch] text-muted [li>&]:pl-6"
      data-testid="task-archive"
      data-task-archive={archive}
    >
      {children}
    </details>
  );
}
