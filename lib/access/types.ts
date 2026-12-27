import type { MemberRole, ScopeAccess, TransferAccess, UserRole } from "@/lib/generated/prisma/client";

export type { MemberRole, ScopeAccess, TransferAccess, UserRole };

/** Ein Scope eines API-Keys: genau ein Projekt ODER ein Topic. */
export type KeyScope =
  | { projectId: string; topicId?: undefined; access: ScopeAccess }
  | { projectId?: undefined; topicId: string; access: ScopeAccess };

/**
 * Repo-Zugriffstoken (Regel 9 in rules.ts): handelt als die Person, die es
 * angelegt hat, aber NUR für Git über HTTPS an genau einem Repo. Eine eigene
 * Akteur-Art statt eines API-Keys mit Sonderform, damit jede Regel, die nicht
 * ausdrücklich danach fragt, es wie einen Fremden behandelt (wirksame Rolle
 * überall NONE, alle „nur Web-Sitzung“-Regeln lehnen ab).
 */
export type RepoTokenActor = {
  kind: "repoToken";
  userId: string;
  userRole: UserRole;
  repoTokenId: string;
  /** Das einzige Repo, für das das Token gilt. */
  repoId: string;
  /** READ → höchstens clone/fetch, WRITE → auch push. */
  access: ScopeAccess;
  /** Name und Anzeige-Präfix — nur für AuditLog und Meldungen, nie das Geheimnis. */
  tokenName: string;
  tokenPrefix: string;
};

/**
 * Wer handelt? Eine Web-Sitzung, ein API-Key (MCP, Git-HTTP) oder ein
 * Repo-Zugriffstoken (nur Git-HTTP an einem Repo).
 * Jede Rechteentscheidung bekommt einen Akteur — nie eine nackte userId.
 */
export type Actor =
  | { kind: "session"; userId: string; userRole: UserRole }
  | RepoTokenActor
  | {
      kind: "apiKey";
      userId: string;
      userRole: UserRole;
      apiKeyId: string;
      scopes: readonly KeyScope[];
      /** Recht an der eigenen Transfer-Ablage (fehlt = NONE). */
      transfer?: TransferAccess;
      /** Darf Topics anlegen (Schalter am Key, fehlt = aus; Regel 5a in rules.ts). */
      topicCreate?: boolean;
      /** Darf per MCP in Repos committen (Schalter am Key, fehlt = aus; Regel 5b in rules.ts). */
      repoWrite?: boolean;
      /** Darf per MCP Dateien von öffentlichen Adressen laden lassen (Schalter am Key, fehlt = aus; Regel 5c in rules.ts). */
      fileFromUrl?: boolean;
    };

/**
 * Alles, was für Rechteentscheidungen innerhalb EINES Projekts nötig ist —
 * aus der Datenbank geladen von lib/access/context.ts, ausgewertet von den reinen
 * Funktionen in lib/access/rules.ts.
 */
export type ProjectAccessContext = {
  projectId: string;
  ownerId: string;
  /**
   * Privates Projekt: Die Instanz-Rolle ADMIN zählt hier nicht (Regel 1) —
   * ein Admin hat nur, was ihm Eigentum oder Mitgliedschaft geben.
   */
  isPrivate: boolean;
  /**
   * Archiviertes Projekt (Regel 7): für Inhalte höchstens VIEWER — für alle
   * Akteure, unabhängig von Rolle; Verwaltung nur Ansehen, Wiederherstellen,
   * Löschen.
   */
  archived: boolean;
  /**
   * Archivierte Topics dieses Projekts (Regel 7 je Topic): Für Inhalte darin
   * gilt dasselbe wie in einem archivierten Projekt. Ob ein Ort archiviert
   * ist, beantwortet `placeArchived` — nie `archived` allein.
   */
  archivedTopicIds: readonly string[];
  /** Projekt-Rolle des Nutzers (ProjectMember), null = kein Mitglied. */
  projectRole: MemberRole | null;
  /** Topic-Rollen des Nutzers (TopicMember) in diesem Projekt. */
  topicRoles: ReadonlyMap<string, MemberRole>;
  /** Alle Topic-Ids des Projekts. */
  topicIds: readonly string[];
};
