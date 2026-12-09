import type { UserRole, UserStatus } from "@/lib/generated/prisma/client";

import { ActionForm } from "@/components/action-form";
import { USER_ROLE_LABEL } from "@/components/labels";
import type { DeletionCheck } from "@/lib/users/deletion-rule";

import { deleteUserAction, resetUserMfaAction, setUserBlockedAction, setUserRoleAction } from "../actions";

type ControlledUser = { id: string; email: string; role: UserRole; status: UserStatus; totpEnabledAt: Date | null };

/**
 * Rolle ändern, MFA zurücksetzen, sperren/entsperren, löschen — dieselben
 * Knöpfe in der Nutzerliste und auf der Detailseite. Für sich selbst gibt es
 * weder Sperren, MFA-Zurücksetzen noch Löschen (die Dienste lehnen das
 * ohnehin ab). „Löschen“ erscheint nur, wenn die Person noch nichts
 * hinterlassen hat; sonst erklärt ein kurzer Hinweis, warum nur Sperren geht.
 */
export function UserControls({ user, self, deletion, onDetailPage = false }: { user: ControlledUser; self: boolean; deletion: DeletionCheck; onDetailPage?: boolean }) {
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
      <ActionForm
        action={setUserRoleAction.bind(null, user.id)}
        submitLabel="Ändern"
        submitClassName="btn"
        className="flex flex-wrap items-center gap-2"
        resetOnSuccess={false}
        requireChange
        successMessage="Rolle gespeichert."
      >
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
      {deletion.ok ? (
        <ActionForm
          action={deleteUserAction.bind(null, user.id, onDetailPage)}
          submitLabel="Löschen"
          submitClassName="btn-danger"
          className="flex items-center gap-2"
          confirm={`${user.email} endgültig löschen? Einladung, Mitgliedschaften und API-Keys der Person werden mitgelöscht.`}
        >
          {null}
        </ActionForm>
      ) : (
        // In der Liste stünde der Hinweis bei fast jeder Zeile — dort fehlt nur der Knopf.
        onDetailPage &&
        deletion.reason === "content" && (
          <p className="basis-full text-xs text-muted" data-testid="user-delete-blocked">
            Löschen nicht möglich. {deletion.message} ({deletion.traces.join(" · ")})
          </p>
        )
      )}
    </>
  );
}
