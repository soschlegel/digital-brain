import { NotesListPage } from "@/components/content/notes-pages";
import { wantsArchive } from "@/components/content/archive-parts";
import { wantsInboxNew } from "@/components/inbox/inbox-parts";

import { projectContentCtx } from "../../content";

export default async function ProjectNotesPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<{ eingang?: string | string[]; archiv?: string | string[] }>;
}) {
  const { projectSlug } = await params;
  const { eingang, archiv } = await searchParams;
  return <NotesListPage ctx={await projectContentCtx(projectSlug)} inboxNew={wantsInboxNew(eingang)} archive={wantsArchive(archiv)} />;
}
