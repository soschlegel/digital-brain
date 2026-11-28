import { BookmarkPage, bookmarkNotice } from "@/components/bookmarks/bookmarks-pages";

import { projectContentCtx } from "../../../content";

export default async function ProjectBookmarkPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; bookmarkId: string }>;
  searchParams: Promise<{ hinweis?: string | string[] }>;
}) {
  const { projectSlug, bookmarkId } = await params;
  const { hinweis } = await searchParams;
  return <BookmarkPage ctx={await projectContentCtx(projectSlug)} bookmarkId={bookmarkId} notice={bookmarkNotice(hinweis)} />;
}