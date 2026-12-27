import type { MemberRole } from "@/lib/generated/prisma/client";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { MEMBER_ROLE_LABEL } from "@/components/labels";
import type { ActionState } from "@/lib/action";

type Member = { role: MemberRole; user: { id: string; email: string; name: string | null } };
type Candidate = { id: string; email: string; name: string | null };
type Act = (state: ActionState, form: FormData) => Promise<ActionState>;

/**
 * Mitglieder verwalten (Projekt oder Topic): Liste mit Rollenwechsel und
 * Entfernen, darunter Hinzufügen. Die Actions kommen fertig gebunden.
 */
export function MembersPanel(props: {
  title: string;
  hint: string;
  members: Member[];
  /** Auswahlliste (nur Admins); null = Eingabe der E-Mail-Adresse. */
  candidates: Candidate[] | null;
  roles: readonly MemberRole[];
  setAction: Act;
  removeAction: (userId: string) => Act;
  ownerEmail: string;
  /** Nur für Admins: Id des Eigentümers für den Link zur Benutzerverwaltung. */
  ownerId?: string;
  /** Nur für Admins: Detailseite eines Nutzers in der Benutzerverwaltung. */
  userHref?: (userId: string) => string;
  /** Archiviertes Projekt (Regel 7): nur ansehen, keine Formulare. */
  readOnly?: boolean;
  /** `readOnly` kommt vom Archiv des Topics (Regel 7a), nicht des Projekts — nur für den Wortlaut. */
  readOnlyTopic?: boolean;
}) {
  const memberIds = new Set(props.members.map((m) => m.user.id));
  const free = props.candidates?.filter((c) => !memberIds.has(c.id) && c.email !== props.ownerEmail) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="muted max-w-2xl">{props.hint}</p>
        <HelpLink to="mitglieder" compact />
      </div>
      <p className="text-sm">
        Eigentümer:{" "}
        {props.userHref && props.ownerId ? (
          <Link href={props.userHref(props.ownerId)} className="link font-medium">
            {props.ownerEmail}
          </Link>
        ) : (
          <span className="font-medium">{props.ownerEmail}</span>
        )}{" "}
        (immer alle Rechte)
      </p>

      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">{props.title}</h2>
        {props.members.length === 0 ? (
          <p className="muted">Keine Mitglieder.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line" data-testid="member-list">
            {props.members.map((m) => (
              <li key={m.user.id} className="flex flex-wrap items-center gap-3 py-2" data-testid={`member-${m.user.email}`}>
                <span className="min-w-48 flex-1 text-sm">
                  {m.user.name ? `${m.user.name} · ` : ""}
                  {props.userHref ? (
                    <Link href={props.userHref(m.user.id)} className="link" title="Alle Rechte dieser Person in der Benutzerverwaltung">
                      {m.user.email}
                    </Link>
                  ) : (
                    m.user.email
                  )}
                </span>
                {props.readOnly ? (
                  <span className="text-sm text-muted" data-testid="member-role">
                    {MEMBER_ROLE_LABEL[m.role]}
                  </span>
                ) : (
                  <>
                    <ActionForm action={props.setAction} submitLabel="Ändern" submitClassName="btn" className="flex flex-wrap items-center gap-2" resetOnSuccess={false} requireChange>
                      <input type="hidden" name="userId" value={m.user.id} />
                      <select name="role" defaultValue={m.role} className="input w-auto" aria-label={`Rolle von ${m.user.email}`}>
                        {props.roles.map((r) => (
                          <option key={r} value={r}>
                            {MEMBER_ROLE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                    </ActionForm>
                    <ActionForm
                      action={props.removeAction(m.user.id)}
                      submitLabel="Entfernen"
                      submitClassName="btn-danger"
                      className="flex items-center gap-2"
                      confirm={`${m.user.email} entfernen?`}
                    >
                      {null}
                    </ActionForm>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {props.readOnly ? (
        <p className="muted max-w-xl rounded-lg border border-line px-4 py-3" data-testid="archived-form-notice">
          {props.readOnlyTopic
            ? "Mitglieder ändern geht nicht, solange das Topic archiviert ist. Wer es verwalten darf, stellt es unter Einstellungen → Profil des Topics wieder her."
            : "Mitglieder ändern geht nicht, solange das Projekt archiviert ist. Wer es verwalten darf, stellt es unter Einstellungen → Profil wieder her."}
        </p>
      ) : (
      <section className="card max-w-xl">
        <h2 className="mb-3 font-semibold">Mitglied hinzufügen</h2>
        {free && free.length === 0 ? (
          <p className="muted">Alle eingeladenen Nutzer sind schon Mitglied. Neue Nutzer lädt ein Admin unter „Verwaltung → Benutzerverwaltung“ ein.</p>
        ) : (
          <ActionForm action={props.setAction} submitLabel="Hinzufügen">
            {free ? (
              <div>
                <label className="label" htmlFor="add-member-user">
                  Nutzer
                </label>
                <select id="add-member-user" name="userId" required className="input">
                  {free.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name ? `${c.name} (${c.email})` : c.email}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="label" htmlFor="add-member-email">
                  E-Mail-Adresse
                </label>
                <input id="add-member-email" name="email" type="email" required className="input" autoComplete="off" autoCapitalize="none" maxLength={320} placeholder="name@example.org" />
                <p className="mt-1 text-xs text-muted">Genau die Adresse, mit der die Person eingeladen wurde. Neue Nutzer lädt ein Admin ein.</p>
              </div>
            )}
            <div>
              <label className="label" htmlFor="add-member-role">
                Rolle
              </label>
              <select id="add-member-role" name="role" defaultValue="VIEWER" className="input">
                {props.roles.map((r) => (
                  <option key={r} value={r}>
                    {MEMBER_ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </div>
          </ActionForm>
        )}
      </section>
      )}
    </div>
  );
}
