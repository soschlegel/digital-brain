/**
 * Hinweis „Dieses Topic ist öffentlich geteilt …“ am Formular bzw. Knopf, mit
 * dem ein Eintrag in ein geteiltes Topic kommt (Issue #160) oder dort geändert
 * wird (`edit`, Issue #162). Nur Anzeige: kein Stopp, keine Rückfrage. Auch in Client-Komponenten nutzbar; auf
 * Serverseiten mit bekanntem Ort: `PublicTopicNoticeAt`.
 */
import { HelpLink } from "@/components/HelpLink";
import { GlobeIcon } from "@/components/shell/icons";
import { PUBLIC_TOPIC_TEXT, PUBLIC_TOPIC_TEXT_EDIT, PUBLIC_TOPIC_TEXT_MANY } from "@/lib/shares/public-topic-text";

export function PublicTopicNotice({ many = false, edit = false, className = "" }: { many?: boolean; edit?: boolean; className?: string }) {
  return (
    <p
      role="note"
      className={`rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100 ${className}`}
      data-testid="public-topic-notice"
    >
      <GlobeIcon className="mr-1.5 inline align-[-0.15em]" />
      {edit ? PUBLIC_TOPIC_TEXT_EDIT : many ? PUBLIC_TOPIC_TEXT_MANY : PUBLIC_TOPIC_TEXT} <HelpLink to="oeffentlichesTopic" compact label="Was heißt öffentlich geteilt?" className="align-middle max-md:-my-3" />
    </p>
  );
}
