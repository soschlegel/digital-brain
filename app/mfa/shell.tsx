import { signOut } from "@/lib/auth/auth";

/** Rahmen der MFA-Seiten: ohne Navigation, nur Abmelden. */
export function MfaShell({ title, email, children }: { title: string; email: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="muted" data-testid="current-user">
            {email}
          </p>
        </div>
        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}
        >
          <button type="submit" className="btn">
            Abmelden
          </button>
        </form>
      </div>
      {children}
    </main>
  );
}
