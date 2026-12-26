import { NotesListPage } from "@/components/content/notes-pages";
import { wantsArchive } from "@/components/content/archive-parts";
import { wantsInboxNew } from "@/components/inbox/inbox-parts";
import { parsePage } from "@/lib/pages";

import { topicContentCtx } from "../../../content";

export default async function TopicNotesPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; topicSlug: string }>;
  searchParams: Promise<{ eingang?: string | string[]; archiv?: string | string[]; seite?: string | string[] }>;
}) {
  const { projectSlug, topicSlug } = await params;
  const { eingang, archiv, seite } = await searchParams;
  return <NotesListPage ctx={await topicContentCtx(projectSlug, topicSlug)} inboxNew={wantsInboxNew(eingang)} archive={wantsArchive(archiv)} page={parsePage(seite)} />;
}
