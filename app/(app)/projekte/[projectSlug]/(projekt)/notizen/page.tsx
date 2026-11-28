import { NotesListPage } from "@/components/content/notes-pages";

import { projectContentCtx } from "../../content";

export default async function ProjectNotesPage({ params }: { params: Promise<{ projectSlug: string }> }) {
  const { projectSlug } = await params;
  return <NotesListPage ctx={await projectContentCtx(projectSlug)} />;
}