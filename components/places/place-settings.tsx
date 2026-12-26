/**
 * Einstellungsseiten eines Projekts bzw. Topics (Abschnitt „Einstellungen“
 * der Abschnittsleiste): Profil, KI-Auswertung, Export und Sicherung. Früher
 * standen sie gestapelt auf der Übersicht; die Formulare sind dieselben.
 * Rechte: Die Seiten unter app/ prüfen vorher (Verwalter bzw. Leserecht,
 * sonst 404); die Dienste prüfen beim Speichern erneut (lib/access).
 */
import type { Project, Topic } from "@/lib/generated/prisma/client";
import type { ReactNode } from "react";

import { adoptTextTagsAction } from "@/app/(app)/stichworte/actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { ExportPanel } from "@/components/export/export-panel";
import { GithubBackupSection } from "@/components/github-backup/github-backup-section";
import { PlaceLlmSettings } from "@/components/llm/place-llm-settings";
import { PlaceEditForm } from "@/components/place-edit-form";
import { ArchiveIcon, LockIcon, TrashIcon } from "@/components/shell/icons";
import { Row, RowIcon, RowList, Section } from "@/components/ui/rows";
import type { Actor } from "@/lib/access";
import type { ActionState } from "@/lib/action";
import type { HelpLinkKey } from "@/lib/help/links";

import {
  deleteProjectAction,
  deleteTopicAction,
  setProjectArchivedAction,
  setProjectPrivacyAction,
  updateProjectAction,
  updateTopicAction,
} from "@/app/(app)/projekte/actions";
import type { ProjectColor } from "@/lib/projects/colors";
import { projectIconOf } from "@/lib/projects/icons";
import { setTopicArchivedAction } from "@/app/(app)/projekte/archive-actions";

export function SettingsHeading({ title, help, testId }: { title: string; help?: HelpLinkKey; testId?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold" data-testid={testId}>
        {title}
      </h2>
      {help && <HelpLink to={help} compact />}
    </div>
  );
}

function DangerZone({ title, sub, label, confirm, action }: { title: string; sub: string; label: string; confirm: string; action: (state: ActionState, form: FormData) => Promise<ActionState> }) {
  return (
    <Section title="Gefahrenbereich" className="max-w-3xl">
      <RowList>
        <Row
          icon={
            <RowIcon className="text-danger">
              <TrashIcon size={18} />
            </RowIcon>
          }
          title={title}
          sub={sub}
          aside={
            <ActionForm action={action} submitLabel={label} submitClassName="btn-danger" confirm={confirm}>
              {null}
            </ActionForm>
          }
        />
      </RowList>
    </Section>
  );
}

/**
 * Hinweis statt eines Formulars in archivierten Projekten bzw. Topics
 * (Regel 7/7a) — nicht nur ausgegraut. `place`: was archiviert ist.
 */
export function ArchivedFormNotice({ what, place = "project" }: { what: string; place?: "project" | "topic" }) {
  return (
    <p className="muted max-w-xl rounded-lg border border-line px-4 py-3" data-testid="archived-form-notice">
      {place === "topic"
        ? `${what} geht nicht, solange das Topic archiviert ist. Wer es verwalten darf, stellt es unter Einstellungen → Profil des Topics wieder her.`
        : `${what} geht nicht, solange das Projekt archiviert ist. Wer es verwalten darf, stellt es unter Einstellungen → Profil wieder her.`}
    </p>
  );
}

const ARCHIVE_TEXT = {
  project: {
    testId: "project-archive",
    help: "archivieren",
    archivedSub: "Das Projekt ist für alle schreibgeschützt. Wiederherstellen macht es wieder bearbeitbar; Erinnerungen, Spiegel und KI laufen dann wieder.",
    activeSub:
      "Abgeschlossenes Projekt einfrieren: Für alle Mitglieder (auch per API-Key und Git) nur noch lesbar, Hintergrundarbeit ruht. Lässt sich jederzeit wiederherstellen.",
    restoreConfirm: (name: string) =>
      `„${name}“ wiederherstellen? Danach können alle mit Schreibrecht wieder anlegen, ändern und abhaken; Erinnerungen, Spiegel, Sicherung und KI-Kurzfassungen laufen wieder.`,
    archiveConfirm: (name: string) =>
      `„${name}“ archivieren? Danach ist es für ALLE Mitglieder schreibgeschützt — auch über API-Keys, MCP und Git: nichts anlegen, ändern, verschieben oder abhaken. Lesen, Suchen und Exportieren gehen weiter. Erinnerungen, Spiegel, Sicherung und KI-Kurzfassungen ruhen. Du kannst es jederzeit wiederherstellen.`,
  },
  topic: {
    testId: "topic-archive",
    help: "archivTopic",
    archivedSub: "Das Topic ist für alle schreibgeschützt und fehlt in Listen und Aufgaben. Wiederherstellen macht es wieder bearbeitbar.",
    activeSub:
      "Abgeschlossenes Topic einfrieren: Für alle (auch per API-Key und Git) nur noch lesbar, verschwindet aus Seitenleiste, Listen und Aufgaben, bleibt in der Suche (weiter unten) auffindbar. Lässt sich jederzeit wiederherstellen.",
    restoreConfirm: (name: string) =>
      `„${name}“ wiederherstellen? Danach können alle mit Schreibrecht wieder anlegen, ändern und abhaken; das Topic steht wieder in Listen, Aufgaben und Erinnerungen.`,
    archiveConfirm: (name: string) =>
      `„${name}“ archivieren? Danach ist das Topic für ALLE schreibgeschützt — auch über API-Keys, MCP und Git: nichts anlegen, ändern, verschieben oder abhaken. Es verschwindet aus Seitenleiste, Listen, Aufgaben und Erinnerungen; Lesen, Suchen und Exportieren gehen weiter. Du kannst es jederzeit wiederherstellen.`,
  },
} as const;

/**
 * Archivieren bzw. Wiederherstellen eines Projekts (Regel 7) oder Topics
 * (Regel 7a) mit Rückfrage, die erklärt, was passiert. Dieselbe Karte für
 * beide; die Meldung nach dem Knopf bricht am Handy um (Issue #121).
 */
function ArchiveSection({
  kind,
  name,
  archived,
  action,
}: {
  kind: "project" | "topic";
  name: string;
  archived: boolean;
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
}) {
  const t = ARCHIVE_TEXT[kind];
  return (
    <Section title="Archiv" className="max-w-3xl" id="archiv">
      <RowList>
        <Row
          testId={t.testId}
          icon={
            <RowIcon>
              <ArchiveIcon size={18} />
            </RowIcon>
          }
          title={
            <span className="flex items-center gap-2">
              <span>{archived ? "Archiviert" : "Archivieren"}</span>
              <HelpLink to={t.help} compact label="Hilfe zum Archivieren" />
            </span>
          }
          sub={archived ? t.archivedSub : t.activeSub}
          aside={
            <ActionForm
              action={action}
              submitLabel={archived ? "Wiederherstellen" : "Archivieren"}
              submitClassName="btn"
              resetOnSuccess={false}
              confirm={archived ? t.restoreConfirm(name) : t.archiveConfirm(name)}
            >
              {null}
            </ActionForm>
          }
        />
      </RowList>
    </Section>
  );
}

/** Profil eines Projekts: Name, Kurzname, Beschreibung, Farbe, Symbol; Privat (nur Eigentümer); Archiv; Löschen. */
export function ProjectProfile({
  project,
  color,
  repoCount,
  showPrivacy,
  archived = false,
  canArchive = false,
}: {
  project: Project;
  color: ProjectColor;
  repoCount: number;
  showPrivacy: boolean;
  archived?: boolean;
  canArchive?: boolean;
}) {
  return (
    <div className="flex flex-col gap-7">
      <SettingsHeading title="Profil" help="projektEinstellungen" testId="settings-title" />
      {archived ? (
        <ArchivedFormNotice what="Das Projekt bearbeiten" />
      ) : (
        <section className="card max-w-xl">
          <h3 className="mb-3 font-semibold">Projekt bearbeiten</h3>
          <PlaceEditForm
            action={updateProjectAction.bind(null, project.id)}
            kind="Projekt"
            idPrefix="edit-project"
            defaults={{ name: project.name, slug: project.slug, description: project.description }}
            repoCount={repoCount}
            color={color}
            icon={projectIconOf(project)}
          />
        </section>
      )}

      {canArchive && <ArchiveSection kind="project" name={project.name} archived={archived} action={setProjectArchivedAction.bind(null, project.id, !archived)} />}

      {!archived && (
        <Section title="Stichworte" className="max-w-3xl">
          <RowList>
            <Row
              testId="project-adopt-tags"
              title={
                <span className="flex items-center gap-2">
                  <span>Stichworte aus dem Text übernehmen</span>
                  <HelpLink to="stichworteUebernehmen" compact label="Hilfe zu Stichworten" />
                </span>
              }
              sub="Sucht in allen Notizen und Link-Beschreibungen dieses Projekts nach „#wort“ und Zeilen wie „Stichworte: a, b“ und vergibt sie als Stichworte. Der Text bleibt, wie er ist. Neue Einträge erkennt das Speichern von selbst."
              aside={
                <ActionForm action={adoptTextTagsAction.bind(null, project.id)} submitLabel="Übernehmen" submitClassName="btn">
                  {null}
                </ActionForm>
              }
            />
          </RowList>
        </Section>
      )}

      {showPrivacy && (
        <Section title="Sichtbarkeit" className="max-w-3xl">
          <RowList>
            <Row
              testId="project-privacy"
              icon={
                <RowIcon>
                  <LockIcon size={18} />
                </RowIcon>
              }
              title={
                <span className="flex items-center gap-2">
                  <span>Privat</span>
                  <HelpLink to="privat" compact label="Hilfe zu privaten Projekten" />
                </span>
              }
              sub={
                project.isPrivate
                  ? "An: Dieses Projekt ist privat. Admins sehen nur, dass es das Projekt gibt (Name, Eigentümer, Anlagedatum), aber keine Inhalte, Topics oder Mitglieder. Löschen kann ein Admin es trotzdem. Nur du als Eigentümer kannst das ändern."
                  : "Aus: Admins sehen die Inhalte dieses Projekts. Privat geschaltet sehen sie nur noch, dass es das Projekt gibt — Mitglieder behalten ihre Rechte."
              }
              aside={
                project.isPrivate ? (
                  <ActionForm
                    action={setProjectPrivacyAction.bind(null, project.id, false)}
                    submitLabel="Nicht mehr privat"
                    submitClassName="btn"
                    confirm={`„${project.name}“ wieder öffnen? Danach sehen Admins alle Inhalte, Topics und Mitglieder dieses Projekts und können es verwalten.`}
                  >
                    {null}
                  </ActionForm>
                ) : (
                  <ActionForm
                    action={setProjectPrivacyAction.bind(null, project.id, true)}
                    submitLabel="Privat schalten"
                    submitClassName="btn"
                    confirm={`„${project.name}“ privat schalten? Bisher hatten Admins Zugriff auf alle Inhalte — was sie schon gesehen oder heruntergeladen haben, lässt sich nicht zurückholen. Ab jetzt sehen sie nur noch Name, Eigentümer und Anlagedatum.`}
                  >
                    {null}
                  </ActionForm>
                )
              }
            />
          </RowList>
        </Section>
      )}

      <DangerZone
        title="Projekt löschen"
        sub="Löscht das Projekt mit allen Topics und Inhalten. Nicht umkehrbar."
        label="Projekt löschen"
        confirm={`Projekt „${project.name}“ mit allen Inhalten wirklich löschen?`}
        action={deleteProjectAction.bind(null, project.id)}
      />
    </div>
  );
}

/**
 * Profil eines Topics: Name, Kurzname, Beschreibung; Archiv (Verwalter des
 * Topics, nicht im archivierten Projekt); Löschen nur für Projekt-Verwalter
 * (auch im archivierten Topic — wie beim Projekt bleibt Löschen erlaubt).
 */
export function TopicProfile({
  topic,
  canDelete,
  archived = false,
  topicArchived = false,
  canArchive = false,
}: {
  topic: Topic;
  canDelete: boolean;
  /** Projekt archiviert (Regel 7): alles gesperrt, auch Löschen und das Topic-Archiv. */
  archived?: boolean;
  /** Das Topic selbst archiviert (Regel 7a). */
  topicArchived?: boolean;
  canArchive?: boolean;
}) {
  return (
    <div className="flex flex-col gap-7">
      <SettingsHeading title="Profil" help="projektEinstellungen" testId="settings-title" />
      {archived ? (
        <ArchivedFormNotice what="Das Topic bearbeiten oder löschen" />
      ) : topicArchived ? (
        <ArchivedFormNotice what="Das Topic bearbeiten" place="topic" />
      ) : (
        <section className="card max-w-xl">
          <h3 className="mb-3 font-semibold">Topic bearbeiten</h3>
          <PlaceEditForm
            action={updateTopicAction.bind(null, topic.id)}
            kind="Topic"
            idPrefix="edit-topic"
            defaults={{ name: topic.name, slug: topic.slug, description: topic.description }}
          />
        </section>
      )}
      {canArchive && !archived && (
        <ArchiveSection kind="topic" name={topic.name} archived={topicArchived} action={setTopicArchivedAction.bind(null, topic.id, !topicArchived)} />
      )}
      {canDelete && !archived && (
        <DangerZone
          title="Topic löschen"
          sub="Löscht das Topic mit allen Inhalten. Nicht umkehrbar."
          label="Topic löschen"
          confirm={`Topic „${topic.name}“ mit allen Inhalten wirklich löschen?`}
          action={deleteTopicAction.bind(null, topic.id)}
        />
      )}
    </div>
  );
}

/** KI-Auswertung des Orts; ohne eingerichtete Endpunkte ein Hinweis statt eines leeren Formulars. */
export async function PlaceLlmPage({
  actor,
  projectId,
  topicId,
  archived = false,
  archivedPlace = "project",
}: {
  actor: Actor;
  projectId: string;
  topicId?: string;
  archived?: boolean;
  /** Was archiviert ist (Projekt oder das Topic selbst) — für den Wortlaut des Hinweises. */
  archivedPlace?: "project" | "topic";
}) {
  if (archived) {
    return (
      <div className="flex flex-col gap-5">
        <SettingsHeading title="KI-Auswertung" help="kiOrt" testId="settings-title" />
        <ArchivedFormNotice what="Die KI-Zuweisung ändern" place={archivedPlace} />
      </div>
    );
  }
  const settings: ReactNode = await PlaceLlmSettings({ actor, projectId, topicId });
  return (
    <div className="flex flex-col gap-5">
      <SettingsHeading title="KI-Auswertung" help="kiOrt" testId="settings-title" />
      {settings ?? (
        <p className="muted max-w-xl" data-testid="llm-place-none">
          Es ist noch kein KI-Endpunkt eingerichtet. Ein Admin richtet ihn unter Verwaltung → KI-Endpunkte ein; danach lässt er sich hier für
          diesen Ort einschalten.
        </p>
      )}
    </div>
  );
}

/** Export als ZIP (alle mit Leserecht) und Sicherung nach GitHub (Stand ab Leserecht am Ort, Einrichten nur Verwalter). */
export function PlaceBackupPage({ actor, projectId, topicId, kind, showGithub }: { actor: Actor; projectId: string; topicId?: string; kind: "Projekt" | "Topic"; showGithub: boolean }) {
  return (
    <div className="flex flex-col gap-5">
      <SettingsHeading title="Export und Sicherung" help="export" testId="settings-title" />
      <RowList className="max-w-3xl">
        <ExportPanel projectId={projectId} topicId={topicId} kind={kind} />
        {showGithub && <GithubBackupSection actor={actor} projectId={projectId} topicId={topicId} kind={kind} />}
      </RowList>
    </div>
  );
}
