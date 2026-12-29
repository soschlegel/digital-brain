/**
 * Hinweis beim Anlegen, Bearbeiten und Wiederherstellen in einem öffentlich
 * geteilten Topic (Issues #160, #162) — der eine Wortlaut für Oberfläche
 * (components/shares/public-topic-notice.tsx) und MCP
 * (mcp/tools/public-topic.ts). Ob ein Topic geteilt ist, sagt
 * `publiclySharedTopicIds` (service.ts). Ohne Server-Code, im Browser nutzbar.
 */
export const PUBLIC_TOPIC_TEXT = "Dieses Topic ist öffentlich geteilt. Der Eintrag wird für Besucher mit dem Link sichtbar.";

/** Dasselbe für mehrere Einträge auf einmal (Hochladen, Sammel-Wiederherstellen, fester Eingang). */
export const PUBLIC_TOPIC_TEXT_MANY = "Dieses Topic ist öffentlich geteilt. Die Einträge werden für Besucher mit dem Link sichtbar.";

/** Beim Bearbeiten: Der Eintrag ist schon sichtbar, neu ist nur, was sich ändert. */
export const PUBLIC_TOPIC_TEXT_EDIT = "Dieses Topic ist öffentlich geteilt. Änderungen sind für Besucher mit dem Link sichtbar.";

/** Zusatz an geteilten Topics in nativen Auswahllisten — ohne JavaScript folgt der Hinweis der Auswahl nicht. */
export const PUBLIC_TOPIC_MARK = "(öffentlich geteilt)";
