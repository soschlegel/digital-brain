import { NotesListPage } from "@/components/content/notes-pages";
import { wantsInboxNew } from "@/components/inbox/inbox-parts";

import { topicContentCtx } from "../../../content";

export default async function TopicNotesPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; topicSlug: string }>;
  searchParams: Promise<{ eingang?: string | string[] }>;
}) {
  const { projectSlug, topicSlug } = await params;
  const { eingang } = await searchParams;
  return <NotesListPage ctx={await topicContentCtx(projectSlug, topicSlug)} inboxNew={wantsInboxNew(eingang)} />;
}
