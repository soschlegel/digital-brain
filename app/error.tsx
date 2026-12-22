"use client";

import { ErrorView } from "@/components/ui/error-view";

/** Fehler außerhalb des App-Rahmens (Anmeldung, öffentliche Seiten) oder im Rahmen selbst. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} standalone />;
}
