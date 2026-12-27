import { NotePage } from "@/components/content/notes-pages";
import { parseLeftAttachments } from "@/lib/content/move-text";

import { projectContentCtx } from "../../../content";

export default async function ProjectNotePage({ params, searchParams }: { params: Promise<{ projectSlug: string; noteId: string }>; searchParams: Promise<{ geblieben?: string | string[] }> }) {
  const { projectSlug, noteId } = await params;
  return <NotePage ctx={await projectContentCtx(projectSlug)} noteId={noteId} leftIds={parseLeftAttachments((await searchParams).geblieben)} />;
}