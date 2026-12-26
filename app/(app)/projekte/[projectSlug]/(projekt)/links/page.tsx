import { BookmarksListPage } from "@/components/bookmarks/bookmarks-pages";
import { wantsArchive } from "@/components/content/archive-parts";
import { wantsInboxNew } from "@/components/inbox/inbox-parts";
import { parsePage } from "@/lib/pages";

import { projectContentCtx } from "../../content";

export default async function ProjectBookmarksPage({ params, searchParams }: { params: Promise<{ projectSlug: string }>; searchParams: Promise<{ q?: string | string[]; eingang?: string | string[]; archiv?: string | string[]; seite?: string | string[] }> }) {
  const { projectSlug } = await params;
  const { q, eingang, archiv, seite } = await searchParams;
  return <BookmarksListPage ctx={await projectContentCtx(projectSlug)} query={typeof q === "string" ? q : undefined} inboxNew={wantsInboxNew(eingang)} archive={wantsArchive(archiv)} page={parsePage(seite)} />;
}