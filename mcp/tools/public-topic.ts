/**
 * Hinweis der Schreibwerkzeuge, wenn ihr Eintrag in einem öffentlich
 * geteilten Topic liegt (Issue #160): derselbe Satz wie in der Oberfläche,
 * dazu `publicTopic` in den Daten (wie bei `move_item`). Nur für Orte
 * aufrufen, die der Key schon lesen durfte.
 */
import { NOTE_ATTACHMENT_FOLDER } from "@/lib/content/names";
import { PUBLIC_TOPIC_TEXT } from "@/lib/shares/public-topic-text";
import { publiclySharedTopicIds, publicTopicOfFile } from "@/lib/shares/service";

export type PublicTopicNote = {
  /** Zeile für den Textteil, mit Zeilenumbruch davor; leer ohne Freigabe. */
  line: string;
  data: { publicTopic: boolean };
};

export async function publicTopicNote(topicId: string | null): Promise<PublicTopicNote> {
  const shared = (await publiclySharedTopicIds([topicId])).size > 0;
  return { line: shared ? `\nPUBLIC: ${PUBLIC_TOPIC_TEXT} Tell the user.` : "", data: { publicTopic: shared } };
}

/** Dateien: Im Ordner der Notiz-Anhänge zeigt der Link nur, was eine Notiz einbindet; eine erst angekündigte Datei (`id: null`) ist dort noch lose. */
export async function publicTopicFileNote(file: { id: string | null; projectId: string; topicId: string | null; folder: string }): Promise<PublicTopicNote> {
  const { id } = file;
  if (id === null) return publicTopicNote(file.folder === NOTE_ATTACHMENT_FOLDER ? null : file.topicId);
  return publicTopicNote(await publicTopicOfFile({ ...file, id }));
}
