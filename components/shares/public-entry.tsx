/**
 * Ein gezeigter Inhalt der öffentlichen Seite — einzeln geteilt oder Eintrag
 * eines geteilten Topics. Lädt, was die Ansicht dazu braucht (erlaubte
 * Verweise, Text einer Datei); OB er gezeigt wird, hat lib/shares/public.ts
 * vorher entschieden.
 */
import { serverCodeRenderer } from "@/components/content/code-block-server";
import { fileKind } from "@/lib/content/mime";
import { referenceOrigins } from "@/lib/content/references";
import { publicFileText, publicLinksOf, type PublicEntryView } from "@/lib/shares/public";

import type { PublicBack } from "./public-frame";
import { PublicBookmarkView, PublicDiagramView, PublicFileView, PublicNoteView } from "./public-view";

const TEXT_KINDS = new Set(["markdown", "code", "text"]);

export async function PublicEntry({ token, view, back }: { token: string; view: PublicEntryView; back?: PublicBack }) {
  switch (view.state) {
    case "bookmark":
      return <PublicBookmarkView bookmark={view.bookmark} back={back} />;
    case "diagram":
      return <PublicDiagramView diagram={view.diagram} back={back} />;
    case "note": {
      const links = await publicLinksOf(view.share, view.note);
      return <PublicNoteView token={token} note={view.note} {...links} origins={referenceOrigins()} renderCode={serverCodeRenderer} back={back} />;
    }
    case "file": {
      const text = TEXT_KINDS.has(fileKind(view.file.name, view.file.mimeType)) ? await publicFileText(view.file) : null;
      const links = await publicLinksOf(view.share, { id: view.file.id, content: text?.text ?? "" });
      return <PublicFileView token={token} file={view.file} text={text} {...links} origins={referenceOrigins()} renderCode={serverCodeRenderer} back={back} />;
    }
  }
}
