import { ActionForm } from "@/components/action-form";
import { atLeast } from "@/lib/access";
import { CreateDisclosure } from "@/components/create-disclosure";
import { PlaceActivity } from "@/components/places/place-overview";
import { ProjectFields } from "@/components/project-fields";
import { RoleTag } from "@/components/role-tag";
import { Row, RowIcon, RowList, Section } from "@/components/ui/rows";

import { createTopicAction } from "../../actions";
import { loadProject } from "../load";

/**
 * Übersicht eines Projekts — nur Inhalt: Beschreibung, Topics (mit „+ Topic“
 * für Verwalter), zuletzt Geändertes und offene Aufgaben. Die Einstellungen
 * stehen auf eigenen Unterseiten (Profil, Mitglieder, KI-Auswertung, Export
 * und Sicherung; Abschnittsleiste im Layout).
 */
export default async function ProjectOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<{ neu?: string | string[] }>;
}) {
  const { projectSlug } = await params;
  const { actor, view } = await loadProject(projectSlug);
  // Archiviert: kein „+ Topic“ (Regel 7) — der Hinweis steht im Layout.
  const { project, topics, canChange: canManage } = view;
  // „+ Topic“ aus der Notizen-Ansicht führt mit ?neu=topic hierher: Formular gleich offen.
  const openNewTopic = (await searchParams).neu === "topic";

  return (
    <div className="flex flex-col gap-7">
      {project.description && view.role !== "NONE" && <p className="max-w-3xl whitespace-pre-line">{project.description}</p>}

      <Section title="Topics" testId="topics-section" id="topics">
        {topics.length === 0 ? (
          <p className="muted">Noch keine Topics.{canManage ? " Topics teilen ein Projekt in Bereiche, zum Beispiel „Garten“ und „Keller“." : ""}</p>
        ) : (
          <RowList testId="topic-list">
            {topics.map((t) => {
              const topicRole = view.topicRoles.get(t.id) ?? "NONE";
              return (
                <Row
                  key={t.id}
                  href={`/projekte/${project.slug}/topics/${t.slug}`}
                  icon={<RowIcon>{initialOf(t.name)}</RowIcon>}
                  title={t.name}
                  sub={t.description ? <span className="line-clamp-2">{t.description}</span> : undefined}
                  // Nur wenn das Recht hier anders ist als im Projekt (das steht im Kopf).
                  aside={topicRole !== view.role ? <RoleTag role={topicRole} testId="topic-card-role" /> : undefined}
                />
              );
            })}
          </RowList>
        )}
        {canManage && (
          <CreateDisclosure label="+ Topic" defaultOpen={topics.length === 0 || openNewTopic} testId="new-topic">
            <h3 className="mb-3 font-semibold">Neues Topic</h3>
            <ActionForm action={createTopicAction.bind(null, project.id)} submitLabel="Topic anlegen">
              <ProjectFields idPrefix="new-topic" kind="Topic" />
            </ActionForm>
          </CreateDisclosure>
        )}
      </Section>

      <PlaceActivity
        actor={actor}
        projectId={project.id}
        tasksHref={view.role !== "NONE" ? `/projekte/${project.slug}/aufgaben` : null}
        // Rolle ist schon durch das Archiv gedeckelt (lib/access): archiviert → kein Anlegen.
        createBase={atLeast(view.role, "EDITOR") ? `/projekte/${project.slug}` : null}
      />
    </div>
  );
}

function initialOf(name: string): string {
  return (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
}
