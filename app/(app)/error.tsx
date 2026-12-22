"use client";

import { ErrorView } from "@/components/ui/error-view";

/** Fehler einer angemeldeten Seite: Seitenleiste und untere Leiste bleiben stehen, man kommt weiter. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} />;
}
