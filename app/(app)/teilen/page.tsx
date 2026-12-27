import type { Metadata } from "next";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { requirePageActor } from "@/lib/auth/session";
import { formatBytes } from "@/lib/content/storage";
import { MAX_SHARE_FILES, shareLimits } from "@/lib/share/staging";

export const metadata: Metadata = { title: "Teilen" };

const MESSAGES: Record<string, { tone: "danger" | "info"; text: string }> = {
  abgemeldet: {
    tone: "danger",
    text: "Das Geteilte ist verloren gegangen: Du warst nicht (vollständig) angemeldet. Jetzt bist du angemeldet — teile es bitte noch einmal.",
  },
  "zu-gross": { tone: "danger", text: "Das Geteilte ist zu groß und wurde nicht angenommen." },
  "zu-oft": { tone: "danger", text: "Zu viele Anfragen in kurzer Zeit. Bitte gleich noch einmal teilen." },
  leer: { tone: "info", text: "Es kam nichts an — weder Text noch Link noch Datei." },
  ungueltig: { tone: "danger", text: "Das Geteilte war unvollständig oder unlesbar und wurde nicht angenommen." },
  fehler: { tone: "danger", text: "Beim Annehmen ist ein Fehler aufgetreten. Bitte noch einmal teilen." },
  weg: { tone: "info", text: "Das Geteilte ist nicht mehr vorhanden — abgelaufen, schon übernommen oder aus einer anderen Sitzung." },
};

/**
 * Hinweise zum Teilen-Ziel und Meldungen von /api/teilen (Weiterleitung mit
 * ?status=…). Erklärt auch den Weg auf iOS (kein Teilen-Ziel dort).
 */
export default async function SharePage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requirePageActor();
  const { status } = await searchParams;
  const msg = status ? MESSAGES[status] : undefined;
  const limits = shareLimits();

  return (
    <div className={`${FORM_WIDTH} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Teilen an Digital Brain</h1>
        <HelpLink to="handy" />
      </div>
      {msg && (
        <p
          role={msg.tone === "danger" ? "alert" : "status"}
          data-testid="share-status"
          data-status={status}
          className={`rounded-md border p-3 text-sm ${msg.tone === "danger" ? "border-danger/40 bg-danger/10 text-danger" : "border-line bg-surface"}`}
        >
          {msg.text}
        </p>
      )}
      <section className="card flex flex-col gap-2 text-sm">
        <h2 className="font-semibold">Android (Chrome, Edge, Samsung Internet)</h2>
        <p>
          Installiere Digital Brain als App (Hinweis auf der Übersicht bzw. Browsermenü „App installieren“). Danach steht „Digital Brain“ im
          Teilen-Menü jeder App: Link, Text, Fotos oder Dateien teilen, kurz prüfen und mit einem Tipp in den Transfer schicken — oder als Notiz bzw.
          Datei in ein Projekt legen.
        </p>
        <p className="text-muted">
          Höchstens {MAX_SHARE_FILES} Dateien und zusammen {formatBytes(limits.maxFileBytes)} auf einmal. Bis zur Bestätigung liegt das Geteilte
          höchstens 30 Minuten zwischengespeichert, nur für diese Anmeldung.
        </p>
      </section>
      <section className="card flex flex-col gap-2 text-sm">
        <h2 className="font-semibold">iPhone und iPad</h2>
        <p>
          iOS erlaubt Web-Apps kein Teilen-Ziel. Öffne stattdessen den{" "}
          <Link href="/transfer" className="link">
            Transfer
          </Link>
          : Text einfügen, „Foto aufnehmen“ oder „Dateien wählen“ — der Eintrag ist sofort auf deinen anderen Geräten.
        </p>
      </section>
    </div>
  );
}
