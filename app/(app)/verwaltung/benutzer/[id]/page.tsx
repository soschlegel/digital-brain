import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { HelpLink } from "@/components/HelpLink";
import { formatDateTime, USER_ROLE_LABEL, USER_STATUS_LABEL } from "@/components/labels";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { requireAdminPage } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors";
import { getUserAssignments } from "@/lib/users/assignments";
import { getUser, getUserDeletionCheck } from "@/lib/users/service";

import { resetUserTopicOverridesAction, setUserProjectRoleAction, setUserTopicRoleAction } from "../../actions";
import { UserControls } from "../user-controls";

import { AssignmentList, type AssignmentProject } from "./assignment-list";

export const metadata: Metadata = { title: "Nutzer" };

async function loadUser(actor: Awaited<ReturnType<typeof requireAdminPage>>, id: string) {
  try {
    return await getUser(actor, id);
  } catch (err) {
    // Ungültige oder unbekannte Id: wie jede fehlende Seite.
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
}

export default async function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireAdminPage();
  const user = await loadUser(actor, id);
  const access = await getUserAssignments(actor, user.id);
  const deletion = await getUserDeletionCheck(actor, user.id);
  const self = user.id === actor.userId;

  // Für den Client nur, was die Liste braucht (keine Map, keine Dates).
  const projects: AssignmentProject[] = access.projects.map((p) => ({
    id: p.project.id,
    name: p.project.name,
    slug: p.project.slug,
    projectRole: p.projectRole,
    effective: p.effective,
    source: p.source,
    isOwner: p.isOwner,
    visible: p.visible,
    topics: p.topics.map((t) => ({ id: t.topic.id, name: t.topic.name, slug: t.topic.slug, topicRole: t.topicRole, effective: t.effective, source: t.source })),
    resetAction: resetUserTopicOverridesAction.bind(null, user.id, p.project.id),
  }));

  return (
    <div className={`${FORM_WIDTH} flex flex-col gap-6`}>
      <div className="flex flex-col gap-1">
        <Link href="/verwaltung/benutzer" className="link text-sm">
          ← Alle Nutzer
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="break-all text-2xl font-semibold" data-testid="user-detail-title">
            {user.name || user.email}
          </h1>
          <HelpLink to="zuordnungen" />
        </div>
        {user.name && <p className="break-all text-sm text-muted">{user.email}</p>}
      </div>

      <section className="card flex flex-col gap-3" data-testid={`user-${user.email}`}>
        <h2 className="font-semibold">Konto</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">Rolle</dt>
          <dd data-testid="user-role">{USER_ROLE_LABEL[user.role]}</dd>
          <dt className="text-muted">Status</dt>
          <dd data-testid="user-status">{USER_STATUS_LABEL[user.status]}</dd>
          <dt className="text-muted">MFA</dt>
          <dd data-testid="user-mfa">{user.totpEnabledAt ? "MFA aktiv" : "ohne MFA"}</dd>
          <dt className="text-muted">Zuletzt angemeldet</dt>
          <dd>{formatDateTime(user.lastLoginAt)}</dd>
          <dt className="text-muted">Eingeladen</dt>
          <dd className="break-all">
            {formatDateTime(user.createdAt)}
            {user.invitedBy ? ` von ${user.invitedBy.email}` : ""}
          </dd>
        </dl>
        <div className="flex flex-wrap items-center gap-3">
          <UserControls user={user} self={self} deletion={deletion} onDetailPage />
        </div>
        {self && <p className="text-xs text-muted">Dich selbst kannst du weder sperren noch löschen.</p>}
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="font-semibold">Projekte und Topics</h2>
          <p className="text-sm muted">
            Die <strong>Rolle im Projekt</strong> gilt für die Inhalte am Projekt und für <strong>alle Topics, auch für später angelegte</strong> — solange
            im Topic nichts Abweichendes eingetragen ist. Eine Topic-Rolle ersetzt die Projekt-Rolle in diesem Topic, nach oben und nach unten.
          </p>
        </div>
        {user.role === "ADMIN" && (
          <p className="rounded-md border border-line bg-accent-50 p-3 text-sm" data-testid="assignment-admin-note">
            {self ? "Du bist" : "Diese Person ist"} Admin und hat deshalb in jedem Projekt und Topic <strong>Verwalten</strong> — außer in privaten Projekten.
            Was du hier einträgst, gilt erst, wenn die Rolle wieder <strong>Nutzer</strong> ist (in privaten Projekten sofort).
          </p>
        )}
        {access.hiddenPrivateCount > 0 && (
          <p className="rounded-md border border-line p-3 text-sm" data-testid="assignment-private-note">
            Dazu {access.hiddenPrivateCount === 1 ? "kommt 1 privates Projekt" : `kommen ${access.hiddenPrivateCount} private Projekte`}, in{" "}
            {access.hiddenPrivateCount === 1 ? "dem" : "denen"} {self ? "du" : "diese Person"} Zugang {self ? "hast" : "hat"}. Private Projekte erscheinen hier
            nicht: Ihre Inhalte, Topics und Mitglieder sieht nur, wer selbst dazugehört. Rollen dort vergeben Eigentümer und Verwalter des Projekts.
          </p>
        )}
        {user.status === "BLOCKED" && (
          <p className="rounded-md border border-line p-3 text-sm">Gesperrt: Rollen lassen sich nur entfernen, nicht neu vergeben, bis das Konto entsperrt ist.</p>
        )}
        <AssignmentList
          userLabel={user.name || user.email}
          projects={projects}
          setProjectRole={setUserProjectRoleAction.bind(null, user.id)}
          setTopicRole={setUserTopicRoleAction.bind(null, user.id)}
        />
      </section>
    </div>
  );
}
