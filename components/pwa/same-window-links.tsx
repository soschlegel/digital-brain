"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Links auf die eigene Instanz bleiben im selben Fenster.
 *
 * Gespeicherte Links, Links in Notizen und Transfer-Texten öffnen mit
 * `target="_blank"` — richtig für fremde Seiten, aber eine absolute Adresse
 * der eigenen Instanz (z. B. aus einer Mail in eine Notiz kopiert) öffnete
 * so in der installierten App ein zweites App-Fenster bzw. einen Browser-Tab.
 * Ob eine Adresse „eigen“ ist, weiß verlässlich erst der Browser
 * (`location.origin`; hinter dem Proxy kennt der Server sie nicht sicher),
 * deshalb entscheidet ein Klick-Handler für die ganze App:
 *
 * - gleiche Herkunft und `target` gesetzt → im selben Fenster navigieren
 *   (Seiten über den Router, `/api/…` als normaler Seitenaufruf);
 * - fremde Herkunft, `download`, `data-new-tab` (ausdrücklich „in neuem Tab
 *   öffnen“) oder Strg/Umschalt/Mittelklick → Verhalten des Browsers.
 *
 * Außerdem: Der Service Worker bittet ein Fenster, das er nicht steuert, per
 * Nachricht `db-navigate` an eine Stelle zu springen (Klick auf eine
 * Erinnerung, lib/pwa/service-worker.ts).
 */
export function SameWindowLinks() {
  const router = useRouter();

  useEffect(() => {
    const go = (url: URL) => {
      if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/git/")) window.location.assign(url.href);
      else router.push(url.pathname + url.search + url.hash);
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (!(e.target instanceof Element)) return;
      const a = e.target.closest("a[href]");
      if (!(a instanceof HTMLAnchorElement)) return;
      const target = a.getAttribute("target");
      if (!target || target === "_self") return;
      if (a.hasAttribute("download") || a.dataset.newTab !== undefined) return;
      let url: URL;
      try {
        url = new URL(a.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      e.preventDefault();
      go(url);
    };

    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: unknown; url?: unknown } | null;
      if (!data || data.type !== "db-navigate" || typeof data.url !== "string") return;
      // Nur interne Pfade (der Worker schickt nie anderes; trotzdem prüfen).
      if (!data.url.startsWith("/") || data.url.startsWith("//") || data.url.includes("\\")) return;
      go(new URL(data.url, window.location.origin));
    };

    document.addEventListener("click", onClick);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      document.removeEventListener("click", onClick);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [router]);

  return null;
}
