"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { formatReleaseDate, type Release } from "@/lib/release-notes";

import { RichLine } from "./rich-line";

/**
 * Das zuletzt gesehene Release merkt sich der Browser in einem Cookie je
 * Nutzer (kein Datenbankfeld). Es enthält nur die Kennung des Release und
 * keine Sitzungsdaten; der Server liest es im App-Layout und entscheidet,
 * ob der Hinweis erscheint.
 */
function markSeen(cookieName: string, releaseId: string) {
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${cookieName}=${encodeURIComponent(releaseId)}; Max-Age=31536000; Path=/; SameSite=Lax${secure}`;
  } catch {
    // ohne Cookies erscheint der Hinweis eben wieder
  }
}

/** Wie viele Stichpunkte je Release im Hinweis stehen; der Rest steht unter „Neuigkeiten“. */
const MAX_ITEMS = 3;

/**
 * Einmaliger, wegklickbarer Hinweis nach einem neuen Release. Jedes
 * Schließen („Gelesen“, „Alle Neuigkeiten“) und ein Besuch der Seite
 * „Neuigkeiten“ merkt das neueste Release als gesehen.
 */
export function WhatsNewNotice({ releases, more, latestId, cookieName }: { releases: Release[]; more: number; latestId: string; cookieName: string }) {
  const pathname = usePathname();
  const [closed, setClosed] = useState(false);
  const onNewsPage = pathname.startsWith("/neuigkeiten");

  useEffect(() => {
    if (onNewsPage) markSeen(cookieName, latestId);
  }, [onNewsPage, cookieName, latestId]);

  if (closed || onNewsPage) return null;
  const close = () => {
    markSeen(cookieName, latestId);
    setClosed(true);
  };

  return (
    <section aria-label="Was ist neu?" className="card mb-6 border-accent-500" data-testid="whats-new">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="font-semibold">Was ist neu?</h2>
        <button type="button" className="btn" onClick={close}>
          Gelesen
        </button>
      </div>
      <ul className="mt-2 flex flex-col gap-3">
        {releases.map((r) => (
          <li key={r.id} data-release={r.id}>
            <p className="text-sm font-medium">
              {r.title} <span className="text-xs font-normal text-muted">· {formatReleaseDate(r.date)}</span>
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
              {r.items.slice(0, MAX_ITEMS).map((it, i) => (
                <li key={i}>
                  <RichLine text={it} />
                </li>
              ))}
              {r.items.length > MAX_ITEMS && <li className="list-none text-muted">… und mehr</li>}
            </ul>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm">
        <Link href="/neuigkeiten" className="link" onClick={close}>
          {more > 0 ? `Alle Neuigkeiten (${more} weitere)` : "Alle Neuigkeiten"}
        </Link>
      </p>
    </section>
  );
}
