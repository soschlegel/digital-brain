import type { Metadata } from "next";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { formatDateTime, USER_ROLE_LABEL, USER_STATUS_LABEL } from "@/components/labels";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { requireAdminPage } from "@/lib/auth/session";
import { userSearchText } from "@/lib/users/filter";
import { listUsers } from "@/lib/users/service";

import { inviteUserAction } from "../actions";
import { UserControls } from "./user-controls";
import { UserList } from "./user-list";

export const metadata: Metadata = { title: "Benutzerverwaltung" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ geloescht?: string }> }) {
  const actor = await requireAdminPage();
  // Rückkehr von der Detailseite nach „Löschen“ (deren Seite gibt es nicht mehr).
  const { geloescht } = await searchParams;
  const users = await listUsers(actor);

  return (
    // Listenbreite: Bis zu fünf Bedienelemente je Zeile ließen bei FORM_WIDTH E-Mail-Adressen umbrechen.
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Benutzerverwaltung</h1>
          <HelpLink to="benutzerverwaltung" />
        </div>
        <p className="muted">
          Nur eingeladene Nutzer können sich anmelden (GitHub oder Google mit derselben E-Mail). Über den Namen öffnest du die Detailseite mit den
          Rechten in allen Projekten und Topics.
        </p>
      </div>

      {geloescht === "1" && (
        <p role="status" className="rounded-md border border-line bg-accent-50 p-3 text-sm" data-testid="user-deleted-note">
          Nutzer gelöscht.
        </p>
      )}

      <section className={`card ${FORM_WIDTH}`}>
        <h2 className="mb-3 font-semibold">Nutzer einladen</h2>
        <ActionForm action={inviteUserAction} submitLabel="Einladen">
          <div>
            <label className="label" htmlFor="invite-email">
              E-Mail
            </label>
            <input id="invite-email" name="email" type="email" required className="input" autoComplete="off" autoCapitalize="none" />
          </div>
          <div>
            <label className="label" htmlFor="invite-name">
              Name <span className="font-normal text-muted">(optional)</span>
            </label>
            <input id="invite-name" name="name" maxLength={120} className="input" />
          </div>
          <div>
            <label className="label" htmlFor="invite-role">
              Rolle
            </label>
            <select id="invite-role" name="role" defaultValue="USER" className="input">
              <option value="USER">Nutzer</option>
              <option value="ADMIN">Admin</option>
            </select>
          </div>
        </ActionForm>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">Nutzer</h2>
        <UserList
          rows={users.map((u) => ({
            id: u.id,
            email: u.email,
            search: userSearchText(u),
            status: u.status,
            node: (
              <>
                <div className="min-w-0 flex-1 basis-48">
                  <p className="break-all text-sm font-medium">
                    <Link href={`/verwaltung/benutzer/${u.id}`} className="link" data-testid="user-detail-link">
                      {u.email}
                    </Link>{" "}
                    {u.id === actor.userId && <span className="text-xs text-muted">(du)</span>}
                  </p>
                  <p className="text-xs text-muted">
                    {u.name ? `${u.name} · ` : ""}
                    {USER_ROLE_LABEL[u.role]} · {USER_STATUS_LABEL[u.status]} · zuletzt angemeldet {formatDateTime(u.lastLoginAt)} ·{" "}
                    <span data-testid="user-mfa">{u.totpEnabledAt ? "MFA aktiv" : "ohne MFA"}</span>
                  </p>
                </div>
                <UserControls user={u} self={u.id === actor.userId} deletion={u.deletion} />
              </>
            ),
          }))}
        />
      </section>
    </div>
  );
}
