import { BookmarksListPage } from "@/components/bookmarks/bookmarks-pages";
import { wantsArchive } from "@/components/content/archive-parts";
import { wantsInboxNew } from "@/components/inbox/inbox-parts";

import { topicContentCtx } from "../../../content";

export default async function TopicBookmarksPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; topicSlug: string }>;
  searchParams: Promise<{ q?: string | string[]; eingang?: string | string[]; archiv?: string | string[] }>;
}) {
  const { projectSlug, topicSlug } = await params;
  const { q, eingang, archiv } = await searchParams;
  return <BookmarksListPage ctx={await topicContentCtx(projectSlug, topicSlug)} query={typeof q === "string" ? q : undefined} inboxNew={wantsInboxNew(eingang)} archive={wantsArchive(archiv)} />;
}