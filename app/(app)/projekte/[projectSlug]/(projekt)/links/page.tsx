import { BookmarksListPage } from "@/components/bookmarks/bookmarks-pages";

import { projectContentCtx } from "../../content";

export default async function ProjectBookmarksPage({ params, searchParams }: { params: Promise<{ projectSlug: string }>; searchParams: Promise<{ q?: string | string[] }> }) {
  const { projectSlug } = await params;
  const { q } = await searchParams;
  return <BookmarksListPage ctx={await projectContentCtx(projectSlug)} query={typeof q === "string" ? q : undefined} />;
}