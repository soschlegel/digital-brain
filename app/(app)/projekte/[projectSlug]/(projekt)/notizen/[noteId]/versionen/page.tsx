import { NoteVersionsPage } from "@/components/content/notes-pages";
import { intParam } from "@/lib/content/http";

import { projectContentCtx } from "../../../../content";

export default async function ProjectNoteVersionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectSlug: string; noteId: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const { projectSlug, noteId } = await params;
  const { v } = await searchParams;
  return <NoteVersionsPage ctx={await projectContentCtx(projectSlug)} noteId={noteId} version={intParam(v ?? null)} />;
}