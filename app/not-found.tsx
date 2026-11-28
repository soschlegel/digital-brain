import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-md flex-col gap-3 px-4 py-16">
      <h1 className="text-2xl font-semibold">Nicht gefunden</h1>
      <p className="muted">Diese Seite gibt es nicht, oder du hast keinen Zugriff darauf.</p>
      <Link href="/projekte" className="link">
        Zu den Projekten
      </Link>
    </main>
  );
}
