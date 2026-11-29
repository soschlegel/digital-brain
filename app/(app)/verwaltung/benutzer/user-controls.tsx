import type { UserRole, UserStatus } from "@prisma/client";

import { ActionForm } from "@/components/action-form";
import { USER_ROLE_LABEL } from "@/components/labels";

import { resetUserMfaAction, setUserBlockedAction, setUserRoleAction } from "../actions";

type ControlledUser = { id: string; email: string; role: UserRole; status: UserStatus; totpEnabledAt: Date | null };

/**
 * Rolle ändern, MFA zurücksetzen, sperren/entsperren — dieselben Knöpfe in
 * der Nutzerliste und auf der Detailseite. Für sich selbst gibt es weder
 * Sperren noch MFA-Zurücksetzen (der Dienst lehnt Ersteres ohnehin ab).
 */
export function UserControls({ user, self }: { user: ControlledUser; self: boolean }) {
  return (
    <>
      {!self && user.totpEnabledAt && (
        <ActionForm
          action={resetUserMfaAction.bind(null, user.id)}
          submitLabel="MFA zurücksetzen"
          submitClassName="btn"
          className="flex items-center gap-2"
          confirm={`MFA von ${user.email} zurücksetzen? Alle Sitzungen enden sofort.`}
        >
          {null}
        </ActionForm>
      )}
      <ActionForm action={setUserRoleAction.bind(null, user.id)} submitLabel="Ändern" submitClassName="btn" className="flex items-center gap-2" resetOnSuccess={false}>
        <select name="role" defaultValue={user.role} className="input w-auto" aria-label={`Rolle von ${user.email}`}>
          {(["USER", "ADMIN"] as const).map((r) => (
            <option key={r} value={r}>
              {USER_ROLE_LABEL[r]}
            </option>
          ))}
        </select>
      </ActionForm>
      {!self &&
        (user.status === "BLOCKED" ? (
          <ActionForm action={setUserBlockedAction.bind(null, user.id, false)} submitLabel="Entsperren" submitClassName="btn" className="flex items-center gap-2">
            {null}
          </ActionForm>
        ) : (
          <ActionForm
            action={setUserBlockedAction.bind(null, user.id, true)}
            submitLabel="Sperren"
            submitClassName="btn-danger"
            className="flex items-center gap-2"
            confirm={`${user.email} sperren? Alle Sitzungen enden sofort.`}
          >
            {null}
          </ActionForm>
        ))}
    </>
  );
}
