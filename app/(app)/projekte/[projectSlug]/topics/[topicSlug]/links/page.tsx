import { BookmarksListPage } from "@/components/bookmarks/bookmarks-pages";

import { topicContentCtx } from "../../../content";

export default async function TopicBookmarksPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; topicSlug: string }>;
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { projectSlug, topicSlug } = await params;
  const { q } = await searchParams;
  return <BookmarksListPage ctx={await topicContentCtx(projectSlug, topicSlug)} query={typeof q === "string" ? q : undefined} />;
}