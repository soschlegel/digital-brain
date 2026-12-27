import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/components/labels";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { listHiddenPrivateProjects } from "@/lib/access";
import { requireAdminPage } from "@/lib/auth/session";

import { deletePrivateProjectAction } from "../actions";

export const metadata: Metadata = { title: "Private Projekte" };

/**
 * Private Projekte, in die der Admin nicht hineinsehen darf: nur Name,
 * Eigentümer und Anlagedatum — bewusst kein Link, keine Beschreibung, keine
 * Topics oder Zähler. Löschen nach Eintippen des Namens (Prüfung im Dienst).
 */
export default async function PrivateProjectsPage() {
  const actor = await requireAdminPage();
  const projects = await listHiddenPrivateProjects(actor);

  return (
    <div className={`${FORM_WIDTH} flex flex-col gap-6`}>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Private Projekte</h1>
          <HelpLink to="privateProjekteAdmin" />
        </div>
        <p className="muted">
          Projekte, die ihr Eigentümer privat geschaltet hat und in denen du nicht Mitglied bist. Du siehst nur, dass es sie gibt — Inhalte, Topics und
          Mitglieder sind für dich <strong>nicht einsehbar</strong>, auch nicht in Suche, Übersicht, Export oder über KI-Assistenten. Löschen kannst du ein
          solches Projekt trotzdem, etwa wenn es verwaist ist. Das löscht <strong>alle Inhalte unwiderruflich</strong>, ohne dass du sie vorher ansehen
          kannst.
        </p>
      </div>

      {projects.length === 0 ? (
        <p className="muted" data-testid="private-projects-empty">
          Keine privaten Projekte, die dir verborgen sind.
        </p>
      ) : (
        <ul className="flex flex-col gap-4" data-testid="private-projects">
          {projects.map((p) => (
            <li key={p.id} className="card flex flex-col gap-3" data-testid="private-project" data-name={p.name}>
              <h2 className="break-all font-semibold">{p.name}</h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted">Eigentümer</dt>
                <dd className="break-all">{p.owner.name ? `${p.owner.name} (${p.owner.email})` : p.owner.email}</dd>
                <dt className="text-muted">Angelegt</dt>
                <dd>{formatDateTime(p.createdAt)}</dd>
              </dl>
              <details>
                <summary className="cursor-pointer text-sm text-danger max-md:min-h-11">Löschen …</summary>
                <div className="mt-3">
                  <ActionForm
                    action={deletePrivateProjectAction.bind(null, p.id)}
                    submitLabel="Endgültig löschen"
                    submitClassName="btn-danger"
                    confirm={`Privates Projekt „${p.name}“ mit allen Inhalten unwiderruflich löschen? Du kannst die Inhalte vorher nicht einsehen.`}
                  >
                    <div>
                      <label className="label" htmlFor={`confirm-${p.id}`}>
                        Zur Bestätigung den Projektnamen eintippen: <strong className="break-all">{p.name}</strong>
                      </label>
                      <input id={`confirm-${p.id}`} name="confirmName" required maxLength={200} autoComplete="off" className="input" />
                    </div>
                  </ActionForm>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
