import type { Metadata } from "next";

import { ActionForm } from "@/components/action-form";
import { formatDateTime, USER_ROLE_LABEL, USER_STATUS_LABEL } from "@/components/labels";
import { requireAdminPage } from "@/lib/auth/session";
import { listUsers } from "@/lib/users/service";

import { inviteUserAction, setUserBlockedAction, setUserRoleAction } from "./actions";

export const metadata: Metadata = { title: "Verwaltung" };

export default async function AdminPage() {
  const actor = await requireAdminPage();
  const users = await listUsers(actor);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Verwaltung</h1>
        <p className="muted">Nur eingeladene Nutzer können sich anmelden (GitHub oder Google mit derselben E-Mail).</p>
      </div>

      <section className="card max-w-xl">
        <h2 className="mb-3 font-semibold">Nutzer einladen</h2>
        <ActionForm action={inviteUserAction} submitLabel="Einladen">
          <div>
            <label className="label" htmlFor="invite-email">
              E-Mail
            </label>
            <input id="invite-email" name="email" type="email" required className="input" />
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
        <ul className="flex flex-col divide-y divide-line" data-testid="user-list">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-3 py-2" data-testid={`user-${u.email}`}>
              <div className="min-w-48 flex-1">
                <p className="text-sm font-medium">
                  {u.email} {u.id === actor.userId && <span className="text-xs text-muted">(du)</span>}
                </p>
                <p className="text-xs text-muted">
                  {u.name ? `${u.name} · ` : ""}
                  {USER_STATUS_LABEL[u.status]} · zuletzt angemeldet {formatDateTime(u.lastLoginAt)}
                </p>
              </div>
              <ActionForm action={setUserRoleAction.bind(null, u.id)} submitLabel="Ändern" submitClassName="btn" className="flex items-center gap-2" resetOnSuccess={false}>
                <select name="role" defaultValue={u.role} className="input w-auto" aria-label={`Rolle von ${u.email}`}>
                  {(["USER", "ADMIN"] as const).map((r) => (
                    <option key={r} value={r}>
                      {USER_ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </ActionForm>
              {u.id !== actor.userId &&
                (u.status === "BLOCKED" ? (
                  <ActionForm action={setUserBlockedAction.bind(null, u.id, false)} submitLabel="Entsperren" submitClassName="btn" className="flex items-center gap-2">
                    {null}
                  </ActionForm>
                ) : (
                  <ActionForm
                    action={setUserBlockedAction.bind(null, u.id, true)}
                    submitLabel="Sperren"
                    submitClassName="btn-danger"
                    className="flex items-center gap-2"
                    confirm={`${u.email} sperren? Alle Sitzungen enden sofort.`}
                  >
                    {null}
                  </ActionForm>
                ))}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
