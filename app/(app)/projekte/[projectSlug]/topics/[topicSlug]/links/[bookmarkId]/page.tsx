import { BookmarkPage, bookmarkNotice } from "@/components/bookmarks/bookmarks-pages";

import { topicContentCtx } from "../../../../content";

export default async function TopicBookmarkPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; topicSlug: string; bookmarkId: string }>;
  searchParams: Promise<{ hinweis?: string | string[] }>;
}) {
  const { projectSlug, topicSlug, bookmarkId } = await params;
  const { hinweis } = await searchParams;
  return <BookmarkPage ctx={await topicContentCtx(projectSlug, topicSlug)} bookmarkId={bookmarkId} notice={bookmarkNotice(hinweis)} />;
}