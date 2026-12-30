# Git (Repos, Smart-HTTP, Spiegel, Anzeige, Index)

**Zweck:** Echte Git-Repos in der App — eigene Repos (clone/push über HTTPS
mit API-Key oder Zugriffstoken des Repos) und schreibgeschützte Spiegel
externer Repos — mit Anzeige im Browser und Indexierung für die Suche.

## Bausteine (`lib/git/`)
| Datei | Aufgabe |
|---|---|
| `exec.ts` | **Einzige** Stelle, die git startet (`spawn`, Argumentliste, feste Umgebung, Zeit-/Ausgabelimit) |
| `validate.ts` | Prüfung von Refs, Revisionen, Pfaden, Kurznamen, Ids (rein) |
| `paths.ts` | `DATA_DIR/repos/<id>.git` — nur aus der Datenbank-Id |
| `repo-git.ts` | Git-Operationen auf einem Bare-Repo, **ohne** Rechteprüfung (nur intern) |
| `service.ts` | Dienste mit Akteur (Web, MCP) — Rechte über `lib/access`, AuditLog |
| `http.ts` | Smart-HTTP-Andockstelle (`handleGitHttp`), `cgi.ts` (CGI-Antwort, pkt-line), `auth-limit.ts` (Fehlversuche) |
| `repo-tokens.ts` | Zugriffstokens je Repo: anlegen, auflisten, widerrufen, Akteur für Git-HTTP, Aufräumen — siehe „Zugriffstokens“ |
| `mirror.ts`, `mirror-url.ts` | Spiegel-Job, Planung, SSRF-Schutz, Token-Behandlung |
| `push-mirror.ts`, `push-mirror-service.ts`, `push-mirror-github.ts` | Push-Ziel eigener Repos: Lauf, Planung, Holen/Erzwingen (ohne Rechte), Dienste mit Akteur, Pull Request bei GitHub — siehe „Push-Ziel“ |
| `index-source.ts` | Quellart `REPO` der Such-Registry (dateiweise, inkrementell) |
| `links.ts` | Seitenadressen, Git-Adresse `/git/<projekt>/<repo>.git` |
| `cleanup.ts` | verwaiste Bare-Repos (nach Löschen von Projekt/Topic) entfernen |
| `zip-import.ts` | ZIP für den Import lesen und prüfen (yauzl, Grenzen, Pfade); `checkRepoPath` prüft auch die Pfade von `commit_repo_files` |
| `commit-plan.ts` | Commit einzelner Dateien (MCP): Pfade, Grenzen, base64, Abgleich mit dem bestehenden Baum, Trailer (rein) |
| `abap/` | ABAP-Ansicht: `files.ts` (abapGit-Namen, Erkennung, Gruppierung, Reihenfolge der Teile, Ordnerstatistik), `xml.ts` (schlanker, sicherer XML-Leser), `metadata.ts` (Eckdaten), `packages.ts` (`.abapgit.xml`, Ordnerlogik, Paketbaum), `i18n.ts` (PO-Leser, CDS-Basisinfo), `service.ts` (Dienste mit Akteur) — alle außer `service` rein |

Oberfläche: `components/git/` (Seiten, Code-/Diff-Ansicht mit shiki,
Formulare). Je Seite eine Datei: `repo-list-page.tsx`, `repo-tree-page.tsx`
(Übersicht und Ordner), `repo-file-page.tsx`, `repo-log-page.tsx`,
`repo-commit-page.tsx`, `repo-settings-page.tsx`, `repo-abap-page.tsx`
(Paketbaum), `repo-abap-object-page.tsx`; Gemeinsames (Kopf mit Reitern,
Pfadleiste, Laden) in `repo-parts.tsx`. Dessen `orNotFound` macht anders als
das der übrigen Inhalte auch ungültige Refs, Pfade und Commit-Ids
(`ValidationError`) zur 404-Seite, weil sie hier aus der Adresse kommen.
Routen unter `…/(projekt)/repos/…` und
`…/topics/[topicSlug]/repos/…` (dünne Hüllen), Server Actions
`app/(app)/projekte/repo-actions.ts`, Download
`GET /api/repos/<id>/raw?ref=&path=` (Sitzung, Anhang, `nosniff`,
CSP-Sandbox, höchstens 50 MB; mit `&anzeige=1` inline nur für Bilder im
README, siehe unten).

## Rechte
Ort eines Repos = Projekt bzw. Topic. Lesen (Liste, Baum, Datei, Verlauf,
Commit, clone/fetch) braucht `VIEWER`, alles Ändernde (anlegen, umbenennen,
Einstellungen, löschen, „Jetzt abholen“, Index neu, **push**) `EDITOR` — wie
bei Notizen (Löschen ist Inhaltsänderung). API-Keys wirken über ihre Scopes
(`READ` → clone, `WRITE` → push). Unsichtbares antwortet 404 — auch über
Git-HTTP („repository not found“). Committen über MCP (`commit_repo_files`)
braucht zusätzlich den Schalter `repoWrite` am Key ([rechte.md](rechte.md),
Regel 5b; siehe „Commit über MCP“). Das Push-Ziel hat eigene Regeln (siehe
„Push-Ziel“): Einrichten und Erzwingen nur Verwalter. Zugriffstokens gelten
nur für Git an ihrem einen Repo (Regel 9, siehe „Zugriffstokens“); Git-HTTP
fragt deshalb `requireGitRepoRole` (für API-Keys gleichbedeutend mit
`requireContentRole` am Ort).

## Dienste (Signaturen, für UI und MCP)
Alle in `lib/git/service.ts` (Sammelexport `@/lib/git`). `actor` ist immer
der erste Parameter; Fehler: `NotFoundError` (fehlt/unsichtbar, auch
unbekannter Ref/Pfad), `AccessDeniedError`, `ValidationError` (ungültiger
Ref/Pfad/Eingabe), `ConflictError` (Kurzname vergeben).

Schreibend (EDITOR, AuditLog `repo.*`):
```ts
createRepo(actor, { kind: "HOSTED", projectId, topicId?, name, slug?, description?, defaultBranch? = "main" }
                | { kind: "MIRROR", projectId, topicId?, name, slug?, description?, remoteUrl, accessToken?, syncIntervalMinutes? = 60 })
  → RepoDetail
updateRepo(actor, repoId, { name?, slug?, description?, defaultBranch? /*HOSTED*/,
                            remoteUrl?, accessToken? /*string=setzen, null=entfernen*/, syncIntervalMinutes? /*MIRROR*/ })
  → RepoDetail
moveRepo(actor, repoId, { topicId: string | null }) → RepoDetail   // EDITOR alt + neu, nur im Projekt
deleteRepo(actor, repoId) → void            // Datensatz, Chunks, Verzeichnis
syncMirrorNow(actor, repoId) → void         // Abruf einstellen
rebuildRepoIndex(actor, repoId) → void      // Index vollständig neu
importRepoZip(actor, { repoId } | { projectId, topicId?, name, slug? } & { fileName, message? }, inhalt, limits?)
  → { repo, commit, changed, created, files, strippedRoot }   // siehe „ZIP-Import“
commitRepoFiles(actor, repoId, { branch?, baseCommit?, createBranch? = false, message, files?: { path, content, encoding? = "utf8"|"base64", executable? }[], delete?: string[] })
  → { repo, branch, commit, previousCommit, changed, createdBranch, written, deleted }   // Regel 5b, siehe „Commit über MCP“
```
Lesend (VIEWER):
```ts
listRepos(actor, { projectId, topicId? }) → RepoSummary[]
getRepo(actor, repoId) → RepoDetail                  // + role, canEdit, projectSlug, topicSlug
getRepoBySlug(actor, projectId, slug) → RepoDetail
listRepoRefs(actor, repoId) → { defaultBranch, empty, branches: GitRef[], tags: GitRef[] }
resolveRepoRef(actor, repoId, ref?) → { ref, commit } | null          // null = leeres Repo
getRepoTree(actor, repoId, { ref?, path? = "" }) → { ref, commit, path, entries: TreeEntry[] } | null
getRepoFile(actor, repoId, { ref?, path, maxBytes? = 1 MB (≤ 10 MB) })
  → { ref, commit, path, oid, mode, size, binary, truncated, text: string | null }
getRepoLog(actor, repoId, { ref?, path?, page? = 1, limit? = 30 (≤ 100) })
  → { ref, commit, path, commits: CommitInfo[], page, hasMore } | null
getRepoCommit(actor, repoId, rev, { maxFiles? = 300, maxPatchBytes? = 2 MB })
  → { commit: CommitInfo, diff: { files: ChangedFile[], patches: FilePatch[], truncated } }
readRepoFileRaw(actor, repoId, { ref?, path, maxBytes }) → { path, data: Buffer, size, truncated, binary }
listRepoAllFiles(actor, repoId, { ref? }) → { ref, commit, files: TreeEntry[] /*nur Blobs, ≤ 50 000*/, truncated } | null
readRepoFiles(actor, repoId, { ref?, paths /*≤ 5000*/, maxBytes?, skipLarger? }) → { ref, commit, files: { path, oid, size, binary, truncated, text }[] }
repoCommitOrigins(actor, repoId, oids) → Map<oid, { keyName }>   // Commits über API-Key (AuditLog repo.commit), für Verlauf/Commit-Seite
// lib/git/abap/service.ts
isAbapRepo(actor, repoId, ref?) → boolean
getAbapOverview(actor, repoId, ref?) → { ref, commit, settings /*.abapgit.xml oder null*/, hasDotAbapgit,
  packages: [{ folder, name, nameKind, description, parent, depth, children, direct, total, groups: [{ type, label, objects }] }] /*Baumreihenfolge*/,
  objectCount, truncated } | null
getAbapObject(actor, repoId, { ref?, key /*"<ordner>/<name>.<typ>"*/ }) → { …, name, typeLabel, metadata, sections /*+ translation, baseinfo*/, settings, packagePath }
findAbapObjectKey(actor, repoId, { ref?, type, name }) → key        // NotFoundError, wenn unbekannt
getRepoContentSummary(actor, repoId, ref?) → { ref, commit, files, folders, maxDepth, abap: { packages, objects } | null } | null
```
`ref` ist ein Branch-/Tag-Name oder eine Commit-Id (keine Ausdrücke wie
`main~1`); ohne Angabe der Standard-Branch. `RepoSummary` enthält nie das
Token, nur `hasToken`; `gitPath` ist der Pfad der Clone-URL.
`TreeEntry = { name, path, type: "tree"|"blob"|"commit", mode, oid, size }`,
`CommitInfo = { oid, parents, authorName, authorEmail, authorDate,
committerName, committerDate, subject, body }`,
`ChangedFile = { status: A|M|D|R|C|T, path, oldPath?, additions, deletions, binary }`.

## Git ausführen — Sicherheitsregeln
- Nur `exec.ts` startet git: `spawn` mit Argumentliste, `shell: false`.
- Umgebung fest: nur `PATH` (+ Windows-Systemvariablen); `HOME` und
  `GIT_CONFIG_GLOBAL` in einem eigenen `mkdtemp`-Verzeichnis je Prozess,
  `GIT_CONFIG_NOSYSTEM=1`, `GIT_TERMINAL_PROMPT=0`,
  `GIT_ALLOW_PROTOCOL=none` (Spiegel: `https`), `GIT_LITERAL_PATHSPECS=1`,
  `GIT_NO_REPLACE_OBJECTS=1`. Globale Konfiguration: `safe.directory=*`,
  `protocol.allow=never`, `http.followRedirects=false`,
  `receive.fsckObjects=true` (Altlasten wie `zeroPaddedFilemode` nur Warnung).
- **Hooks laufen nie:** `core.hooksPath` zeigt per Kommandozeilen-Ebene
  (`GIT_CONFIG_COUNT`) auf ein leeres Verzeichnis; Repos entstehen mit
  `--template=` (keine Beispiel-Hooks). Nutzer können per Push weder Hooks
  noch Konfiguration ändern.
- Zeitlimit (Standard 60 s) und Ausgabelimit (32 MB) je Aufruf; Dateien,
  Diffs und Verlauf zusätzlich fachlich begrenzt.
- Refs: Regeln von `git check-ref-format`, zusätzlich kein führendes `-`,
  kein `HEAD`/`refs/…`, keine Leerzeichen, ≤ 200 Zeichen. Revisionen nur
  Ref-Name oder Commit-Id. Pfade: keine `.`/`..`-Segmente, kein Backslash,
  keine Steuerzeichen, nicht mit `:` beginnend. Revisionen stehen immer
  hinter `--end-of-options`, Pfade hinter `--` bzw. als `<volle-id>:<pfad>`.
- Repo-Pfad nur aus der Datenbank-Id (`isRepoId`), nie aus Slugs.
- Konfigurationswerte mit Geheimnissen (Authorization-Header) gehen per
  `GIT_CONFIG_COUNT`-Umgebung an genau einen Aufruf — nicht in die
  Prozessliste, nicht in `config`.

## Smart-HTTP (`/git/<projekt>/<repo>.git/…`)
- Erlaubt: `GET info/refs?service=git-upload-pack|git-receive-pack`,
  `POST git-upload-pack`, `POST git-receive-pack`. Alles andere 404 (kein
  „dummes“ Protokoll; zusätzlich `http.getanyfile=false`).
- Anmeldung HTTP Basic, Benutzername beliebig, **Passwort = API-Key** oder
  — beginnt es mit `dbr_` — **Zugriffstoken dieses Repos** (siehe
  „Zugriffstokens“). Ohne oder falsch → `401` mit `WWW-Authenticate: Basic`. Je Client-Adresse
  höchstens 10 Fehlversuche in 10 min, dann 10 min `429` — im Speicher des
  Server-Prozesses (Grenzen: je Prozess, Neustart setzt zurück; hinter einem
  Proxy nur mit `TRUST_PROXY=1` — früher `GIT_TRUST_PROXY=1`, wirkt weiter —
  die vom Proxy angehängte Adresse aus `X-Forwarded-For`, siehe
  [betrieb.md](betrieb.md#begrenzungen-und-client-adresse)).
  Sitzungs-Cookies gelten hier nicht (kein CSRF), MFA betrifft API-Keys und
  Zugriffstokens nicht.
- Push nur bei HOSTED und `EDITOR`; sonst lehnt die Ref-Anzeige mit einem
  `ERR`-Paket ab — git zeigt „remote error: Kein Schreibrecht …“ bzw.
  „… ist ein Spiegel und schreibgeschützt“. Direkter POST → 403.
- `git http-backend` als CGI: `GIT_PROJECT_ROOT=DATA_DIR/repos`,
  `PATH_INFO=/<id>.git/…`, `REMOTE_USER`=Nutzer-Id, `GIT_HTTP_EXPORT_ALL`,
  `http.receivepack` nur bei erlaubtem Push, `receive.maxInputSize`
  (`GIT_MAX_PUSH_BYTES`, Standard 2 GiB). Anfrage-Body wird gestreamt
  (`Content-Encoding: gzip` entpackt http-backend selbst), Antwort nach den
  CGI-Kopfzeilen ebenfalls. Zeitlimit `GIT_HTTP_TIMEOUT_MS` (Standard 1 h);
  Abbruch des Clients beendet den Prozess.
- Nach erfolgreichem Push (vor dem Ende der Antwort): `lastPushedAt`,
  Standard-Branch nachziehen, falls der gesetzte nicht existiert (main →
  master → erster), HEAD setzen, Index-Job, Ereignis `git.pushed`, AuditLog
  `repo.push` (Kanal API_KEY bzw. REPO_TOKEN mit `details.repoToken`), dann
  wie immer das Push-Ziel einplanen — mit einem Token nichts anderes als bei
  einem gewöhnlichen Push.

## Zugriffstokens

Git über HTTPS an **genau einem** Repo, ohne einen API-Key herzugeben, der
auch MCP darf (z. B. für die Cloud-Sitzung eines KI-Assistenten). Rechte:
[rechte.md](rechte.md), Regel 9. Dienste in `lib/git/repo-tokens.ts`,
Format rein in `lib/auth/repo-token-format.ts`.

- **Daten:** `RepoToken` (Migration `20261231100000_repo_tokens`): Repo
  (Kaskade), Ersteller `userId` (Kaskade — das Token handelt als diese
  Person), Name, `tokenHash` (SHA-256, eindeutig), `prefix` (Anzeige),
  `access` (`READ`/`WRITE`), `expiresAt` (Pflicht), `revokedAt`,
  `lastUsedAt`, `createdAt`. Dazu der AuditLog-Kanal `REPO_TOKEN`.
- **Token:** `dbr_` + 36 Zufallsbytes base64url (48 Zeichen). Anzeige-Präfix
  `dbr_` + 8 Zeichen. Klartext nur einmal in der Antwort von
  `createRepoToken` — nie in Datenbank, Log oder AuditLog.
- **Dienste** (Akteur zuerst):
  ```ts
  createRepoToken(actor, repoId, { name, access: "READ"|"WRITE", days?: 1|7|30|90|365 = 30 })
    → { id, secret, prefix, name, access, expiresAt }      // nur Web-Sitzung
  listRepoTokens(actor, repoId) → { tokens: RepoTokenView[], canCreateRead, canCreateWrite, canManageAll }
  revokeRepoToken(actor, tokenId) → void                    // nur Web-Sitzung; fremd/unbekannt → 404
  deleteRepoToken(actor, tokenId) → void                    // endgültig, jeder Zustand; Rechte wie Widerrufen
  deleteEndedRepoTokens(actor, repoId) → Anzahl             // alle beendeten (abgelaufen/widerrufen) dieses Repos, die man verwalten darf
  actorFromRepoToken(secret) → RepoTokenActor | null        // für Git-HTTP
  purgeRepoTokens(now?) → Anzahl                            // Wartungslauf
  ```
  Anlegen: Lese-Token ab `VIEWER`, Schreib-Token ab `EDITOR` am Ort des
  Repos; Spiegel nur Lese-Tokens; im Archiv nur Lese-Tokens. Höchstens 20
  aktive (nicht abgelaufene, nicht widerrufene) Tokens je Person und Repo.
  Eingaben mit `zod`. `RepoTokenView` ohne Hash, mit Zustand
  (`active`/`expired`/`revoked`), `own` und — bei fremden — dem Ersteller.
- **Sehen, Widerrufen und Löschen:** eigene Tokens (solange man das Repo lesen darf);
  **alle** Tokens des Repos, wer den Ort verwaltet (`MANAGER`, Admin nur in
  nicht privaten Projekten) — dieselbe Abstufung wie bei öffentlichen
  Teilen-Links. Auch im Archiv (beides verringert Zugriff). Unbekannt oder
  nicht verwaltbar → 404 ohne Auskunft; API-Key und Token-Akteur → 403.
- **Löschen** entfernt die Zeile sofort, in jedem Zustand: Ein aktives Token
  ist damit ungültig (`actorFromRepoToken` findet nichts, Git → 401) und gibt
  seinen Platz in der Obergrenze frei; danach ist der Audit-Eintrag die
  einzige Spur. Widerrufen lässt den Eintrag dagegen bis zum Aufräumen
  sichtbar. Eine Git-Anfrage, die schon läuft (ein clone), endet wie beim
  Widerrufen noch regulär — geprüft wird je Anfrage.
- **Alle beendeten löschen** (`deleteEndedRepoTokens`): genau ein Repo; die
  Kandidaten sind die Tokens, die zum Zeitpunkt des Löschens in der
  Datenbank abgelaufen oder widerrufen sind, gefiltert über dieselbe
  Entscheidung je Token (`filterManageableRepoTokens`); das Löschen
  wiederholt die Bedingung „beendet“. Aktive Tokens fasst es nie an. Eine
  Transaktion, je Token ein Audit-Eintrag.
- **Git-HTTP:** Beginnt das Basic-Passwort mit `dbr_`, läuft
  `actorFromRepoToken` (Format, Hash, nicht abgelaufen, nicht widerrufen,
  Person nicht gesperrt), sonst unverändert `actorFromApiKey`. Ungültig →
  401 und Fehlversuch im Begrenzer. Danach `requireGitRepoRole`: Jedes
  andere Repo antwortet wie ein unsichtbares (404 „Repository nicht
  gefunden.“). Push braucht `WRITE`, `EDITOR` der Person und HOSTED; sonst
  `ERR`-Paket („Kein Schreibrecht … Zugriffstoken …“, Spiegel, Archiv).
  `lastUsedAt` höchstens einmal je Minute.
- **Verschieben/Löschen:** Das Token hängt an der Repo-Id. Verschoben gilt
  es an der neuen Adresse, bewertet mit der Rolle der Person am neuen Ort;
  gelöscht nimmt die Kaskade die Tokens mit (danach 401).
- **AuditLog:** `repo_token.create` (Repo, Name, Präfix, Recht, Ablauf),
  `repo_token.revoke` (Name, Präfix, bei fremden `ownerId`),
  `repo_token.delete` (Repo, Name, Präfix, Zustand `state`, `wasActive`, bei
  fremden `ownerId`, beim Sammel-Löschen `bulk: true`; nie Hash oder
  Klartext) — Kanal `WEB`.
  Push über ein Token: `repo.push` mit Kanal `REPO_TOKEN`, `userId` der
  Person, `details.repoToken = { id, name, prefix }` (`lib/audit.ts` setzt
  das für jeden Eintrag eines Token-Akteurs). So ist „über Repo-Token
  <Name>“ erkennbar — wie bei „über API-Key“ aus dem AuditLog, nicht aus
  Git. Eine Anzeige im Verlauf gibt es für Pushes nicht (auch nicht bei
  API-Keys; der Verlauf kennzeichnet nur `commit_repo_files`).
- **Oberfläche** (`components/git/repo-settings-page.tsx` `RepoTokensSection`,
  `components/git/repo-token-form.tsx`, Actions `createRepoTokenAction`,
  `revokeRepoTokenAction`, `deleteRepoTokenAction`,
  `deleteEndedRepoTokensAction`): Abschnitt „Zugriffstokens“ in den Einstellungen
  des Repos — Formular (Name, Recht, Gültigkeit), einmalige Anzeige des
  Tokens mit Kopieren, Hinweis „als Passwort“ und fertigem Clone-Befehl mit
  dem Token in der Adresse (Warnung: landet in `.git/config`); Liste mit
  Name, Präfix, Recht, Ersteller (bei fremden), Ablauf, letzter Nutzung,
  Zustand, „Widerrufen“ (aktive) und „Löschen“ (jeder Eintrag) mit Rückfrage
  — bei aktiven mit dem Hinweis, dass das Token sofort ungültig wird —, dazu
  „Alle beendeten löschen“ (nur, wenn es beendete gibt; Rückfrage mit
  Anzahl). **Wer nur lesen darf**, sieht unter
  derselben Adresse (`…/einstellungen`) nur diesen Abschnitt; der Reiter
  heißt dann „Zugriffstokens“. Die Clone-Box verlinkt auf `#zugriffstokens`.
- **Aufräumen:** Der Wartungslauf (`maintenance.cleanup`) löscht Tokens, die
  seit mehr als 30 Tagen abgelaufen oder widerrufen sind.
- **Gehört nicht dazu:** Tokens für MCP, Dateien oder andere Bereiche; eine
  Übersicht aller eigenen Tokens; SSH; Deploy-Keys.

## Spiegel
- Nur `https://`-Quellen ohne Zugangsdaten in der URL. Vor jedem Abruf:
  Host auflösen, **alle** Adressen müssen öffentlich sein (kein Loopback,
  privat, Link-Local/Metadaten, CGNAT, Multicast, Dokumentation, reserviert,
  auch nicht als IPv4-in-IPv6/NAT64/6to4); git nutzt genau diese Adressen
  (`http.curloptResolve`, gegen DNS-Rebinding), folgt keinen Weiterleitungen
  und darf nur `https`. Proxys aus der Umgebung werden nicht übernommen.
  Die Adressbereichsprüfung (`isPublicAddress`) nutzt auch der Abruf der
  Zielseiten gespeicherter Links ([links.md](links.md#zielseiten-abrufen)) —
  Änderungen hier wirken dort mit.
- Abruf: `ls-remote --symref` (Standard-Branch der Quelle), dann
  `fetch --prune <url> +refs/heads/*:refs/heads/* +refs/tags/*:refs/tags/*`
  ins Bare-Repo. Wirkt wie `clone --mirror`/`remote update --prune`, legt
  aber **keine Remote-Konfiguration** an (Abweichung vom Bauplan, bewusst).
- Token: verschlüsselt (`sealSecret(…, "git.token")`), nur als
  `http.extraHeader: Authorization: Basic …` über die Umgebung an den Aufruf
  (Benutzer `x-access-token` bzw. `benutzer:token`). Nie in URL, `config`,
  Meldungen (`redactSecrets`) oder Ausgaben der Dienste.
- Grenzen: `GIT_MIRROR_MAX_BYTES` (Standard 2 GiB, Größe von `objects/` wird
  während des Abrufs überwacht), `GIT_MIRROR_TIMEOUT_MS` (15 min), Abbruch
  bei < 1 KB/s über 60 s.
- Planung: Job `git.mirror.sync` (`{ repoId }`, dedupeKey `mirror:<id>`,
  ein Versuch). Spiegel werden so von selbst abgeholt, im Intervall
  `syncIntervalMinutes` (Standard 60; leer = nur von Hand). Jeder Lauf plant
  den nächsten (`runAt` = jetzt + Intervall);
  „Jetzt abholen“ zieht ihn vor. Fehler stehen am Repo (`lastSyncError`,
  ohne Token), der nächste Lauf folgt im Intervall. Fehlt einem Spiegel mit
  Intervall der Job (Absturz beim Einplanen), plant die Repo-Liste ihn neu
  und spätestens nach 15 min der regelmäßige Job `git.mirror.ensure`.
- **Nur für E2E:** `GIT_MIRROR_ALLOW_LOCAL=e2e-only` erlaubt `file://`-Quellen
  und interne Adressen — wirkt nur, wenn zugleich der Datenbankname auf
  `_e2e`/`_test` endet (wie der Dev-Login). Im Produktivstack ohne Wirkung.

## Push-Ziel

Issue #104. Ein **eigenes** Repo (HOSTED) überträgt seinen Standard-Branch
an **ein** fremdes Git-Repo per https (GitHub, GitLab, Gitea, Codeberg,
eigene Server). Das Brain ist führend, überschreibt aber nie von selbst.
**Abgrenzung:** Der *Spiegel* holt ein fremdes Repo herein (nur lesend,
alle Branches/Tags); die *Sicherung nach GitHub*
([github-sicherung.md](github-sicherung.md)) exportiert Notizen und Dateien
eines Orts und betrifft keine Repos; das *Push-Ziel* schickt den Verlauf
eines eigenen Repos hinaus — nur den Standard-Branch.

- **Daten:** `RepoPushTarget` (1:1 zum Repo, Kaskade; Migration
  `20261229100000_push_spiegel`): Adresse (ohne Zugangsdaten), optional
  Benutzername, Token (`sealSecret(…, "git.push-token")`), eingeschaltet,
  einrichtende Person, Status `NEVER`/`OK`/`BEHIND`/`DIVERGED`/`FAILED`,
  Branch, letzter Lauf/Erfolg, übertragener Commit, **zuletzt gesehener
  Ziel-Stand** (`lastRemoteCommit`, Grundlage der Lease), Fehler (ohne
  Geheimnisse), Nebenzweig mit dem dort zuletzt übertragenen Commit, Hinweis,
  Pull-Request- bzw. Anlege-Link. Neue Adresse → Stand beginnt von vorn.
- **Adresse und Token:** dieselbe Prüfung wie beim Spiegel (`parseMirrorUrl`
  mit `role: "target"`, `resolvePublicAddresses`, `http.curloptResolve`,
  keine Weiterleitungen, nur `https`; E2E-Freigabe
  `GIT_MIRROR_ALLOW_LOCAL=e2e-only` für `file://`). Token nur als
  `http.extraHeader` (Basic, Benutzer `x-access-token` bzw. der eingetragene)
  über `GIT_CONFIG_COUNT` an genau den Aufruf; gepusht wird mit der Adresse
  als Argument, nie über ein benanntes Remote — `.git/config` bleibt
  unberührt. Meldungen laufen durch `redactSecrets`.
- **Auslöser:** nach jedem erfolgreichen Schreiben — Smart-HTTP-Push
  (`afterPush`), `commitRepoFiles`, ZIP-Import — `requestPushMirror`: Job
  `git.push-mirror` mit dedupeKey `push-mirror:<id>` und Ruhezeit
  (`GIT_PUSH_MIRROR_DELAY_SECONDS`, Standard 20 s; mehrere Pushes → ein
  Lauf). „Jetzt übertragen“ und das Speichern des Ziels ziehen den Lauf vor
  (`manual`). Der Lauf löst zuerst seinen dedupeKey (Push währenddessen →
  neuer Lauf). Ohne `manual` und bei gleichem, schon übertragenem Commit
  kein Netzverkehr (Push auf einen anderen Branch).
- **Lauf** (`runPushMirror`, Worker): Person, die eingerichtet hat, muss das
  Ziel **jetzt** noch verwalten dürfen (`pushTargetRunActor`), sonst Fehler
  ohne Übertragung. `ls-remote` auf `refs/heads/<branch>` und
  `refs/heads/brain/<branch>`. Ist der Ziel-Stand unbekannt, wird er auf einen
  vorläufigen Ref (`refs/digital-brain/ziel-holen`, sofort wieder entfernt)
  geholt, um „nur weiter“ von „auseinandergelaufen“ zu unterscheiden.
  - gleich → `OK`; leer oder Vorfahre → `push <commit>:refs/heads/<branch>`
    **ohne Force** (erster Push in ein leeres Ziel geht so), `OK`;
  - Ziel weiter (Brain-Stand ist Vorfahre) → `BEHIND`, nichts übertragen;
  - auseinandergelaufen → `DIVERGED`: Brain-Stand auf `brain/<branch>` mit
    `--force-with-lease` — nur, wenn der Zweig fehlt (Lease „existiert
    nicht“), auf dem zuletzt vom Brain übertragenen Commit steht oder ein
    Vorfahre des Brain-Stands ist. **Ein fremder Zweig dieses Namens bleibt
    stehen** (Hinweis: dort umbenennen oder löschen). Dann bei `github.com`
    `ensurePullRequest` (offenen `brain/<branch>` → `<branch>` wiederverwenden,
    sonst anlegen; Titel/Text nur Repo-Name und Commit-Kürzel; 401/403/404,
    422 oder nicht erreichbar → kein Fehler des Laufs, Hinweis „Nebenzweig
    übertragen, Pull Request bitte selbst anlegen“ mit Vergleichs-Link).
    GitLab (Host `gitlab.*`): Link auf einen vorbereiteten Merge Request,
    sonst die Repo-Adresse. Keine weiteren Anbieter-APIs.
  - Nur der Standard-Branch: genau ein Refspec, `--no-follow-tags`; andere
    Branches und Tags am Ziel bleiben unberührt.
  - Fehler (`describePushFailure`): Datei zu groß (GitHub 100 MB), Push zu
    groß (2 GB/413), geschützter Branch/Regel, kein Schreibrecht, Anmeldung,
    nicht gefunden → deutscher Text, **keine** Wiederholung; Netzfehler →
    neuer Versuch nach 1, 5, 30 min (`schedulePushMirrorRetry`), danach
    bleibt der Fehler stehen. Zeitlimit `GIT_PUSH_MIRROR_TIMEOUT_MS`
    (15 min), Abbruch bei < 1 KB/s über 60 s, Abbruch beim Beenden des Workers.
- **Stand vom Ziel holen** (`pullFromTarget`, direkt in der Server Action):
  `ls-remote`, dann `fetch` des Ziel-Branches auf den vorläufigen Ref
  (`fetch.fsckObjects`, Größe wie beim Spiegel überwacht). Brain-Stand ist
  Vorfahre → `update-ref` des Standard-Branches mit erwartetem Altwert
  (Fast-Forward), danach wie nach einem Push (HEAD, `lastPushedAt`, Index,
  `git.pushed`) und Status `OK` — **kein** neuer Push-Lauf (keine Schleife).
  Sonst landet der Ziel-Stand als Branch `ziel/<branch>` (gehört dem Brain,
  wird bei jedem Holen neu gesetzt); zusammengeführt wird mit dem eigenen
  Git-Client, nie im Brain. Danach ist der nächste Push wieder ein
  Fast-Forward. Brain weiter → „nichts zu holen“.
- **Brain-Stand erzwingen** (`forcePushToTarget`): nur bei `DIVERGED`/
  `BEHIND`, `push --force-with-lease=refs/heads/<branch>:<lastRemoteCommit>`.
  Hat sich das Ziel seit der letzten Prüfung geändert → `ConflictError`,
  nichts überschrieben, neuer Prüflauf eingestellt.
- **Rechte** (`lib/access`, [rechte.md](rechte.md)): Stand sehen `VIEWER`
  (`RepoSummary.pushTarget`, ohne Token); „Jetzt übertragen“ ab `EDITOR`;
  „Stand vom Ziel holen“ `EDITOR` nur Web-Sitzung; Einrichten, Ändern,
  Entfernen, Erzwingen wie die Sicherung nach GitHub: Web-Sitzung, `MANAGER`
  am Ort, privat nur der Eigentümer. Spiegel haben kein Push-Ziel.
- **AuditLog** `repo.push_target.create`/`update` (Adresse, `tokenChanged`,
  Benutzername gesetzt ja/nein), `delete`, `trigger`, `force` (Branch,
  Commit, vorheriger Ziel-Stand), `pull` (Ergebnis, Branch, Commits) — nie
  das Token. Ereignis `git.push-target { repoId, projectId, topicId }`.
- **Oberfläche:** `components/git/push-target.tsx`: in den Einstellungen
  Abschnitt „Push-Ziel“ (Stand, `Guide` mit GitHub-Anleitung, `ActionForm`
  mit `requireChange`, Token-Feld leer = bisheriges, „Push-Ziel entfernen“);
  auf der Repo-Seite dezenter Stand (Host, zuletzt übertragen, Commit-Kürzel,
  „Ziel weicht ab“ mit Pull-Request- bzw. Anlege-Link) mit „Jetzt
  übertragen“, „Stand vom Ziel holen“, „Brain-Stand erzwingen“ (Rückfrage)
  je nach Recht. Server Actions in `repo-actions.ts`.
- **MCP:** nur lesend über `list_repos` (Stand, Adresse, Commit, Pull
  Request); kein Werkzeug zum Einrichten oder Erzwingen.
- **Archiv:** Lauf überspringt, `requestPushMirror` plant nicht, Einrichten/
  Holen/Übertragen gesperrt (`ArchivedProjectError`). Nach dem Wiederherstellen
  überträgt der nächste Schreibvorgang bzw. „Jetzt übertragen“.

## Indexierung (Quellart `REPO`)
Stand des Standard-Branches. Chunks: `sourceId` = Repo-Id, `sourcePath` =
Dateipfad, `metadata.source = { path, blob, commit }`, bei Code
`lineStart/lineEnd`. Auswahl: normale Dateien ≤ 512 KB, nicht in
`node_modules`, `dist`, `build`, `vendor`, `target`, `.git`, `.next`, … ;
keine Lockfiles, `*.min.js/css`, `*.map`, Bilder/Schriften/Archive/
Binärformate (Endung oder NUL-Bytes), keine minifizierten Inhalte; höchstens
5000 Dateien / 50 MB (Rest gezählt, Hinweis im Status).
**Inkrementell nach Blob-Id:** unveränderte Dateien behalten ihre Chunks;
entfernte/geänderte verlieren sie; neu eingebettet werden nur geänderte
Dateien (Kandidaten ohne Chunks — z. B. binär — nur, wenn sie sich seit
`Repo.indexedCommit` geändert haben). So laufen Push, Spiegel-Abruf, Commit,
ZIP-Import, Verschieben und „Neu indexieren“.
**„Index neu aufbauen“** (`rebuildRepoIndex`, EDITOR) erneuert dagegen alle
Chunks, auch bei gleichem Blob: Es setzt `indexedCommit` zurück und
`Repo.indexRebuildAt` auf jetzt; Dateien mit Chunks von davor (`createdAt`)
gelten als veraltet. Damit verschwinden auch falsche Texte, fehlende Vektoren
und Lücken nach einem gescheiterten Auszug.
- Ersetzt wird je Stapel (25 Dateien) in einer Transaktion nach dem Einbetten:
  Unveränderte Dateien bleiben bis dahin mit den alten Chunks durchsuchbar.
- Nach Abbruch, Fehler oder einem Push währenddessen macht der Folgelauf mit
  den noch veralteten Dateien weiter. Ein erneuter Klick beginnt von vorn; ein
  gerade laufender Index-Lauf bricht dafür ab („stale“).
- Stürzt der Textauszug einer Datei ab, behält sie Chunks desselben Inhalts und
  bleibt veraltet; der nächste Lauf versucht sie erneut.
- Kosten: so viel wie die erste Indexierung (höchstens 5000 Dateien / 50 MB).

Tests: `tests/db/repo-reindex.db.test.ts`. Die Registry kennt dafür `SourceProvider.index`
(eigener Lauf) und `describeChunk` (Titel „Repo: pfad“, Link auf die Datei
mit `?zeilen=a-b#La`); die Suche begrenzt Treffer je Datei statt je Repo.
Löschen eines Repos entfernt Chunks und Status in derselben Transaktion.

## Oberfläche
Liste je Projekt/Topic (Art, Indexstatus, letzter Push/Abruf, Clone-URL zum
Kopieren mit Hinweis „Passwort = API-Key oder Zugriffstoken des Repos“, „+ Repo“ im Kopf, darunter „ZIP importieren“). Repo-Seite:
Branch/Tag-Auswahl, Dateibaum mit letztem Commit, README (Markdown wie bei
Notizen, sanitisiert, mit Mermaid-Diagrammen und hervorgehobenen
Codeblöcken — Optionen `diagrams`/`renderCode` der Markdown-Komponente, siehe
[notizen.md](notizen.md)), Spiegelstatus mit „Jetzt abholen“; der
Suchindex nur als Hinweis, solange er wartet oder fehlgeschlagen ist (mit
Link auf die Einstellungen, Seite lädt sich beim Warten selbst neu).
Datei: shiki-Hervorhebung serverseitig (hell/dunkel; ohne Hervorhebung ab
200 KB/5000 Zeilen), Zeilennummern als Sprungmarken, Bereich aus
`?zeilen=` hervorgehoben, Markdown wahlweise gerendert, PDFs (bis 50 MB) im
PDF-Betrachter der App über den Rohinhalt (`/api/repos/<id>/raw`, weiterhin
Anhang mit Sandbox — pdf.js liest nur die Bytes), andere Binärdateien nur
Download. Verlauf (30 je Seite, optional je Pfad), Commit mit Diff je Datei,
Einstellungen (Name, Kurzname, Beschreibung, Standard-Branch bzw. Quelle,
Token, Intervall; Verschieben; Suchindex mit Status, „Neu indexieren“ und
„Index neu aufbauen“; Löschen).

**ABAP-Objekte (abapGit)** (`lib/git/abap/`, Routen `…/repos/<repo>/abap` und
`…/abap/<ordner>/<name>.<typ>`): Reiter „ABAP-Objekte“, wenn der Stand wie
ein abapGit-Repo aussieht — `.abapgit.xml` in der Wurzel oder mindestens zwei
Dateien `<name>.<typ>[.<teil>].<endung>` eines bekannten Typs mit
Quelltext-Endung (`.abap`, `.asddls`, `.asdcls`, `.asbdef`, …). Ergebnis je
Commit im Prozess zwischengespeichert (nach der Rechteprüfung).
- **Paketnamen** (`abap/packages.ts`, Regeln nach der abapGit-Doku
  „Repository Settings → .abapgit.xml / Folder Logic“): `.abapgit.xml` der
  Wurzel liefert Startordner (Vorgabe `/src/`), Ordnerlogik (Vorgabe
  `PREFIX`), Hauptsprache, Übersetzungssprachen. Der Startordner ist das
  Wurzelpaket — dessen **Name steht nicht im Repo** (er entsteht beim
  Verknüpfen im System); er erscheint als „(Wurzelpaket)“, außer
  `package.devc.xml` nennt ihn ausdrücklich (`DEVCLASS`, selten).
  `FULL`: Ordner = Paketname (`#` → `/`) — sicher. `PREFIX`: Unterpaket =
  `<ELTERN>_<ORDNER>`, `MIXED`: `<WURZEL>_<ORDNER>` — ohne Wurzelnamen
  **relativ** angezeigt (`…_SUB_QUX`). Ohne `.abapgit.xml`, bei unbekannter
  Logik und außerhalb des Startordners: Ordnername („aus Ordner
  abgeleitet“). Nichts wird geraten; einen „verdächtig unvollständigen“
  Stand meldet die Ansicht nicht, weil das Repo kein belastbares Merkmal dafür
  enthält (`package.devc.xml` nennt keine Unterpakete).
- **Paketbaum:** aufklappbare Pakete (`<details>`, ohne JavaScript
  bedienbar) aus der Ordnerhierarchie; Zwischenordner ohne eigene Objekte
  werden Knoten. Je Paket Name mit Kennzeichnung der Namensart,
  Beschreibung (`package.devc.xml`), Objekte direkt und inklusive
  Unterpaketen; darin Gruppen je Typ mit lesbarer Bezeichnung (Klasse,
  Interface, Programm, Funktionsgruppe, Tabelle/Struktur, Datenelement,
  Domäne, Tabellentyp, CDS-View, Nachrichtenklasse, … — sonst das Kürzel
  groß), Name groß (`#ns#` → `/NS/`, `%xx` dekodiert), Kurzbeschreibung aus
  `<name>.<typ>.xml`. Kopfzeile mit Startordner, Ordnerlogik, Hauptsprache.
  Offen sind anfangs nur die obersten Pakete; `?paket=<ordner>` klappt den
  Weg bis dahin auf und springt hin. Der Filter (Browser) wirkt über alle
  Ebenen: Objekte nach Name/Beschreibung, Pakete nach Name/Ordner/
  Beschreibung (ein passendes Paket zeigt seinen Inhalt), Pakete mit
  Treffern klappen auf; leeres Feld stellt den Ausgangszustand her. Am
  Handy ist die Einrückung ab Ebene 3 minimal (keine Überbreite).
  **Kosten:** ein `ls-tree -r` (nur Namen) und ein `cat-file --batch` für
  `.abapgit.xml` und die Metadaten-XML bis 64 KB je Datei (höchstens 5000
  Objekte mit Beschreibung); der Baum entsteht linear in Ordnern × Tiefe
  und wird je Commit im Prozess zwischengespeichert. Gerendert werden alle
  Objekte (eingeklappt) — beim abapGit-Repo selbst (≈ 1 000 Objekte) sind
  das einige hundert KB HTML.
- **Objektseite:** nur der Ordner des Objekts wird gelistet und nur seine
  Dateien gelesen (je ≤ 1 MB), dazu `.abapgit.xml` (und die Paketdatei des
  Startordners) für die **Brotkrume** mit dem Paketpfad und den Link „im
  Paket …“ in den Baum. Abschnitte in fester Reihenfolge — Klasse:
  Hauptteil, Lokale Definitionen/Implementierungen, Makros, Testklassen;
  Funktionsgruppe: Rahmenprogramm, TOP, UXX, Funktionsbausteine (mit
  Kurztext aus dem XML), übrige Includes; CDS: Quelltext, **Basisinfo**
  (`.ddls.baseinfo`: JSON, ≤ 512 KB; die Listen `FROM`, `ASSOCIATED`,
  `BASE`, `ANNO_REF`, `SCALAR_FUNCTION` als Listen, einfache Werte als
  Eckdaten, sonst formatiertes JSON; ungültig → Rohinhalt);
  **Übersetzungen** (`<name>.<typ>.i18n.<sprache>.po`) je Sprache
  aufklappbar als Tabelle Original/Übersetzung/Kontext (`msgctxt` bzw.
  `#:`-Fundstelle, „unsicher“ bei `#, fuzzy`). PO-Leser (`abap/i18n.ts`):
  `msgctxt`/`msgid`/`msgid_plural`/`msgstr[n]` (erste Form), mehrzeilige
  Strings, C-Escapes; ≤ 1 MB, 50 000 Zeilen, 5 000 Einträge; fehlerhafte
  Datei → Rohansicht mit Grund. Texte im Objekt-XML und andere Ablagen
  bleiben XML bzw. weitere Dateien.
  XML eingeklappt am Ende; jeder Abschnitt verlinkt die Datei. Eckdaten aus
  dem XML: Beschreibung; Klasse Final/Instanziierung; Programm Art; Tabelle
  Art, Auslieferungsklasse, Felder (Schlüssel, Datenelement, Typ, Text);
  Datenelement/Domäne Typ und Länge, Festwerte; Tabellentyp Zeilentyp;
  Nachrichtenklasse Nachrichten; sonst die erste Beschreibung
  (`DESCRIPT`/`DDTEXT`/`CTEXT`/…). Funktioniert für jeden Ref/Commit.
- **XML sicher:** eigener Leser ohne Paket (`abap/xml.ts`): `<!DOCTYPE`/
  `<!ENTITY` werden abgelehnt, nur die fünf Standard-Entitäten und
  Zeichenreferenzen, ≤ 1 MB, Tiefe ≤ 64, ≤ 50 000 Elemente. Kaputtes XML →
  keine Eckdaten, die Datei bleibt sichtbar.
- Hervorhebung: `.abap` → shiki `abap` (Endung in `lib/content/mime.ts`, gilt
  auch für Dateien und Indexierung als Code); `.xml` → xml; CDS-Quellen
  (`.asddls` …) ohne Hervorhebung (shiki kennt nur CAP-CDS).

**ZIP-Import** (`importRepoZip`, Route `PUT /api/repos/import`, Formular
„ZIP importieren“ im Reiter Repos): neues HOSTED-Repo aus einem ZIP oder
neuer Commit in einem vorhandenen eigenen Repo (Spiegel abgelehnt). Rechte
wie Repo anlegen bzw. Push (EDITOR am Ort), geprüft **vor** dem Lesen des
Rumpfs (Datenstrom, kein Multipart, Herkunftsprüfung, Rate-Limit `upload`).
- Der Baum des Commits ist **genau** der ZIP-Inhalt (vollständiger Ersatz:
  ein neuer Export erscheint als sauberer Diff). Ziel ist der
  Standard-Branch; im leeren Repo wird er angelegt. Gleicher Baum → kein
  Commit (`changed: false`). Hat das ZIP genau einen gemeinsamen
  Wurzelordner (GitHub-ZIP), fällt er weg. Ausführbare Dateien (Unix-Modus
  im ZIP) werden `100755`.
- Commit ohne Arbeitsverzeichnis: ein `git fast-import --done` bekommt
  Blobs und Commit als Datenstrom (Pfade nur als Daten, quotiert) auf einen
  temporären Ref; danach `update-ref` mit erwartetem Altwert (inzwischen
  gepusht → `ConflictError`), temporärer Ref und Absturzberichte werden
  entfernt. Autor: Name der Person, E-Mail `nutzer-<id>@digital-brain.invalid`;
  Eintragender „Digital Brain“ `import@digital-brain.invalid`. Nachricht
  Vorgabe „ZIP-Import <Dateiname>“.
- **Zusammenfassung:** Die Antwort nennt Dateien, Ordner (alle Ebenen) und
  bei abapGit-Repos Pakete und Objekte des neuen Stands
  (`getRepoContentSummary`); danach öffnet die Repo-Seite mit
  `?importiert=<commit>` und zeigt „N Dateien in M Ordnern übernommen (bis
  T Ebenen tief) · abapGit: K Pakete, L Objekte“ — am Commit selbst gezählt,
  die Adresse trägt keine Zahlen. So sieht man sofort, was im ZIP war
  (fehlende Unterpakete fehlten im ZIP).
- Danach wie nach einem Push: `lastPushedAt`, HEAD auf den Standard-Branch,
  Index-Job, Ereignis `git.pushed`; AuditLog `repo.import` (Dateiname,
  Zahl, Commit, neu angelegt, geändert) auch ohne Änderung. Scheitert der
  Import eines neu angelegten Repos, wird es wieder entfernt.
- **Grenzen** (`ZIP_IMPORT_LIMITS`): ZIP ≤ 50 MB (Content-Length und beim
  Lesen gezählt), ≤ 5000 Dateien (Einträge im Verzeichnis ≤ 20 000),
  entpackt ≤ 200 MB, je Datei ≤ 50 MB. Größen erst nach dem Verzeichnis,
  dann beim Streamen erzwungen (yauzl `validateEntrySizes` und eigener
  Zähler): eine ZIP-Bombe mit gefälschten Größen bricht ab, `--done` sorgt
  dafür, dass nichts übernommen wird.
- **Pfade/Einträge:** Namen selbst dekodiert (UTF-8-Flag, Info-ZIP-Feld,
  sonst UTF-8 bzw. Latin-1); abgelehnt werden Backslash, Steuerzeichen,
  absolute Pfade und Laufwerke, leere/`.`/`..`-Abschnitte, `.git` (auch
  `.GIT`, `.git.`, `git~1`), Abschnitte > 255 Bytes, doppelte Pfade, Datei
  und Ordner gleichen Namens, Symlinks und andere Nicht-Dateien
  (Unix-Modus), verschlüsselte Einträge, andere Verfahren als
  Stored/Deflate. Pfade, die git selbst ablehnt (unter Windows z. B. `"`),
  ergeben eine Meldung mit dem Pfad. Fehlertexte nennen die Datei.

## Commit über MCP

`commitRepoFiles` (MCP `commit_repo_files`, [mcp.md](mcp.md)): Ein Commit,
der **nur die genannten Pfade** ändert — `files` anlegen/ersetzen, `delete`
entfernen; alle übrigen Dateien des Branches bleiben (anders als der
ZIP-Import, der den Baum ersetzt). Rechte: `requireRepoCommitter`
([rechte.md](rechte.md), Regel 5b) — Key mit Schalter `repoWrite`, wirksam
EDITOR am Ort, HOSTED, nicht archiviert.
- **Gleicher Weg wie der ZIP-Import:** `commitFilesAsTree` mit
  `keepOtherFiles` — fast-import setzt mit `from <Elternteil>` auf und
  bekommt nur `D`- und `M`-Zeilen (kein `deleteall`); der Befehlsteil
  entsteht rein in `fastImportCommitCommands`. Modi nur `100644`/`100755`
  (`executable` fehlt → Modus der vorhandenen Datei), keine Symlinks, keine
  Submodule.
- **Konflikte:** `base_commit` (Pflicht außer im leeren Repo, abgekürzt ab
  7 Zeichen) muss die aktuelle Spitze des Branches sein; sonst
  `ConflictError` mit der Spitze, nichts geschrieben — kein Mergen, kein
  Rebase. Ein Push zwischen Prüfung und Schreiben scheitert an `update-ref`
  mit erwartetem Altwert (Branch neu: „darf nicht existieren“) und meldet
  ebenfalls die neue Spitze; ein Commit geht so nie verloren.
- **Branches:** nur `refs/heads/<name>` (`assertRefName`: kein `HEAD`, kein
  `refs/…`, kein führendes `-`). Ziel Standard-Branch; ein fehlender Branch
  entsteht nur mit `create_branch: true` (auf `base_commit` bzw. dem
  Standard-Branch) — ein Tippfehler legt so keinen Branch an. Löschen,
  Zurücksetzen oder Force gibt es nicht. Im leeren Repo entsteht der Branch
  mit dem ersten Commit; Standard-Branch/HEAD werden danach wie nach einem
  Push nachgezogen.
- **Pfade:** dieselbe Prüfung wie beim ZIP-Import (`checkRepoPath`: kein
  `..`, nichts Absolutes, keine Laufwerke, kein Backslash, keine
  Steuerzeichen, kein `.git` in allen Schreibweisen, Abschnitte ≤ 255 Bytes),
  dazu Pfad ≤ 1000 Zeichen und gegen den bestehenden Baum
  (`planCommit`): eine Datei ersetzt keinen Ordner und liegt nicht unter
  einer Datei (fast-import würde sonst still einen ganzen Ordner
  entfernen), keine doppelten Pfade, nichts zugleich schreiben und löschen,
  gelöscht werden nur vorhandene Dateien (keine Ordner, keine Submodule).
- **Grenzen** (`REPO_COMMIT_LIMITS`): 200 Dateien und 200 Löschungen je
  Aufruf, 5 MB je Datei, 10 MB gesamt (dekodiert; base64 streng geprüft),
  Nachricht ≤ 2000 Zeichen. Die Anfragegrenze schreibender MCP-Keys
  (`MCP_MAX_UPLOAD_BYTES` × 4/3 + 1 MiB) trägt das.
- **Autor/Eintragender** wie beim ZIP-Import (Name der Person,
  `nutzer-<id>@digital-brain.invalid`; „Digital Brain“
  `import@digital-brain.invalid`). Am Ende der Nachricht der Trailer
  `Digital-Brain-API-Key: <Name> (<Präfix>)` — sichtbar für jeden, der klont;
  nie das Geheimnis.
- **Danach wie nach einem Push** (nur bei Änderung): Standard-Branch/HEAD,
  `lastPushedAt`, Index-Job, Ereignis `git.pushed`. AuditLog `repo.commit`
  immer (Kanal `API_KEY`, Key-Id; Branch, `previousCommit`, `commit`,
  `changed`, `createdBranch`, Zahl geschriebener/gelöschter Dateien,
  Key-Name und Präfix — keine Inhalte). Gleicher Inhalt → kein Commit
  (`changed: false`), ein neuer Branch entsteht dann nicht.
- **Anzeige:** Verlauf und Commit-Seite zeigen bei solchen Commits dezent
  „über API-Key „<Name>““ — aus dem AuditLog (`repoCommitOrigins`), nicht
  aus dem Trailer, den jeder per Hand schreiben könnte. Diese Einträge
  bleiben deshalb über die Frist des Protokolls hinaus, solange es das Repo
  gibt ([betrieb.md](betrieb.md#protokoll-auditlog)).

**README und Markdown-Dateien: relative Pfade** (`lib/git/markdown-links.ts`,
rein): Links und Bilder relativ zum Ordner der Markdown-Datei (`/pfad` =
Wurzel des Repos) werden aufgelöst — Links auf die Datei- bzw.
Ordneransicht im selben Ref (ein Datei-Link auf einen Ordner leitet zur
Ordneransicht um), Bilder auf den Rohinhalt des angezeigten Commits mit
`anzeige=1`. Anker, Adressen mit Schema und `//host` bleiben (wie bei
Notizen entschärft). Abgelehnt werden Backslash, Steuerzeichen, kaputte
%-Kodierung, kodierte Trenner und `..` über die Wurzel — ein abgelehnter Link
wird zu Text, ein abgelehntes Bild zum Alternativtext. **Bildanzeige:** Der
Rohinhalt bleibt grundsätzlich Anhang; nur bei `anzeige=1` und nur wenn
Endung **und** Dateisignatur dasselbe Rasterformat ergeben (PNG, JPEG, GIF,
WebP — nie SVG), Datei ≤ 10 MB, geht er inline mit dem Bildtyp, weiterhin
`nosniff` und CSP-Sandbox; Rechte wie beim Download (VIEWER).

**In ein anderes Projekt** (`moveRepo` mit `projectId`, gleiche Auswahl;
Regeln in [projekte-topics.md](projekte-topics.md#verschieben)): EDITOR an
beiden Orten; der Kurzname muss im Zielprojekt frei sein (sonst Konflikt
„… im Zielprojekt schon vergeben“, nichts umbenannt); die Clone-Adresse
wird `/git/<zielprojekt>/<kurzname>.git` — die Rückfrage nennt sie, die
Einstellungen danach auch (`?verschoben=projekt`). Bare-Repo
(`DATA_DIR/repos/<id>.git`), Spiegel-Quelle, Token und Abruf-Zeitplan
hängen an der Repo-Id bzw. der Zeile und wandern unverändert mit; auch
Spiegel lassen sich deshalb verschieben (wer am Ziel bearbeiten darf, kann
dann „Jetzt abholen“ — das Token sieht er nie). AuditLog `repo.move` mit
`fromProjectId`/`toProjectId` und Kurzname.

**Verschieben** (`moveRepo`, Einstellungen → „Verschieben“): an ein anderes
Topic desselben Projekts, ans Projekt oder (siehe oben) in ein anderes
Projekt; Ziele sind die Orte mit EDITOR-Recht. Braucht EDITOR an Quelle und Ziel. Die Git-Adresse
`/git/<projekt>/<kurzname>.git` hängt nicht vom Topic ab und bleibt gleich
(die Seite zeigt das an); der Kurzname ist je Projekt eindeutig und kann
deshalb nicht kollidieren (geprüft wird trotzdem). In derselben Transaktion
ziehen die Chunks mit (`moveIndex`, Rechtefilter der Suche stimmt sofort),
AuditLog `repo.move` (`fromTopicId`, `toTopicId`), Ereignis `repo.moved`
je für alten und neuen Ort; danach ein Index-Job (ein gerade laufender Lauf
verwirft sein Ergebnis wegen des geänderten Orts). Zu beachten: API-Keys mit
Topic-Scope greifen nach dem Topic — ein Key nur für das alte Topic klont
danach nicht mehr. Leeres Repo zeigt `git remote add …`
/ `git push`.

## Daten
`Repo` (Schema), dazu Migration `repo_last_pushed` (`lastPushedAt`) und
`RepoToken` (Migration `20261231100000_repo_tokens`, siehe „Zugriffstokens“).
Löscht jemand ein Projekt oder Topic, entfernt die Kaskade die Repo-Zeilen,
die Verzeichnisse bleiben zunächst liegen; `cleanup.ts`
(`removeOrphanRepoDirs`) löscht `<id>.git` ohne Zeile (älter als 10 min).
Aufgerufen wird es vom Aufräumlauf im Worker (`maintenance.cleanup`, nach
dem Löschen eines Projekts/Topics und regelmäßig), der vorher prüft, dass
`DATA_DIR` zu dieser Datenbank gehört (siehe [betrieb.md](betrieb.md)). Ereignisse
`git.pushed { repoId, projectId, topicId }`, `git.synced { repoId, ok,
projectId, topicId }` — mit Ort, damit sie Browser mit Leserecht erreichen;
Repo-Liste, -Dateien, -Datei und -Verlauf laden sich daraufhin neu.

## Tests
Zugriffstokens: `tests/access/repo-tokens.test.ts` (Format, Regel 9,
Ablehnung überall sonst), `tests/db/repo-tokens.db.test.ts` (Dienste, Rechte,
Obergrenze, Audit, echter git-Client: lesen, schreiben, falsches Repo,
abgelaufen, widerrufen, Rolle entzogen, gesperrt, Spiegel, Archiv,
verschoben, gelöscht, privat/Admin, Bearer an `/api/mcp`, Aufräumen),
`e2e/repo-tokens.spec.ts` (anlegen, einmal anzeigen, clone/push, widerrufen).
`tests/git/pure.test.ts` (Refs, Pfade, Kurznamen, URL/SSRF, Redaktion,
CGI, Routen, Basic-Auth, Fehlversuche, Index-Auswahl, Diff, Links),
`tests/git/markdown-links.test.ts` (Pfadauflösung, Ausbrüche, Bildsignaturen),
`tests/git/abap.test.ts` (abapGit-Namen, Erkennung, Gruppierung, Reihenfolge,
XML-Leser inkl. DOCTYPE/Tiefe, Eckdaten), `tests/git/abap-packages.test.ts`
(`.abapgit.xml`, Ordnerlogik PREFIX/FULL/MIXED/ohne Datei, Namensräume,
tiefe und große Bäume mit Zählung, Brotkrume, PO-Leser, Basisinfo),
`tests/db/mcp-abap.db.test.ts` (die drei MCP-Werkzeuge: Rechte, Nicht-ABAP,
Größe), `tests/git/zip-import.test.ts`
(Pfade, Symlink, verschlüsselt, Grenzen, ZIP-Bombe, Wurzelordner, Commit mit
Ersatz des Baums/Konflikt/Bombe gegen ein temporäres Bare-Repo),
`tests/git/commit-plan.test.ts` (Commit über MCP: Pfade, base64, Grenzen,
Datei/Ordner gegen den Baum, fast-import-Strom, Ändern-Modus mit Konflikt
und neuem Branch gegen ein Bare-Repo), `tests/db/mcp-repo-write.db.test.ts`
(Regel 5b und das Werkzeug mit echtem git), `e2e/mcp-repo.spec.ts`,
`tests/db/git-import.db.test.ts` (Rechte, neues/vorhandenes Repo, Spiegel,
Aufräumen, Audit, ABAP-Liste und -Objekte, alter Stand, tiefe Struktur mit
FULL und PREFIX samt Zusammenfassung), `e2e/abap.spec.ts`
(Import im Browser mit Zusammenfassung, Paketbaum auf-/zuklappen, Zählung,
Filter bis Ebene 5, Brotkrume, Übersetzungen, Basisinfo, Handy ohne
Überbreite, zweiter Import, Ausbruch),
`e2e/readme.spec.ts` (Bild geladen, Kopfzeilen, SVG und Ausbruch blockiert,
Links in Datei- und Ordneransicht, Mermaid als Bild, Code hervorgehoben,
eingeschleustes HTML wirkungslos), `tests/db/git-move.db.test.ts` (Verschieben: Rechte an Quelle/Ziel, fremdes
Projekt, Chunks, Audit, Ereignisse, Git-Adresse), `e2e/repo-umzug.spec.ts`,
`tests/db/git.db.test.ts` (echtes git: Dienste, Rechte, Baum/Datei/
Verlauf/Diff, inkrementeller Index, Suche mit Zeilenlink, Smart-HTTP mit
git-Client, Lese-/fremder/falscher Key, Spiegel inkl. Prune, Fehler ohne
Token, SSRF im Worker), `e2e/git.spec.ts` (UI + echter git-Client gegen den
Produktionsserver, Spiegel über die E2E-Freigabe, Suche).
Push-Ziel: `tests/git/push-mirror.test.ts` (GitHub-Erkennung, Links für
GitHub/GitLab/sonst, Ziel-Adressen, ls-remote, Fehlertexte, Anmeldung und
Schwärzen, Pull-Request-Text, Regeln), `tests/db/git-push-mirror.db.test.ts`
(gegen lokale Bare-Repos: erster Push ins leere Ziel, Fast-Forward, nur
Standard-Branch, Abweichung → `brain/<branch>` ohne Überschreiben, fremder
Nebenzweig bleibt, Holen per Fast-Forward und als `ziel/<branch>` ohne
Push-Schleife, Erzwingen mit Lease, Rechte für Leser/Bearbeiter/Verwalter/
fremd/API-Key/privat/Rechteverlust, Archiv, Adress-Schutz, Token weder in
Log, Fehler, `.git/config` noch Ausgaben, MCP `list_repos` und Auslöser
durch `commit_repo_files`, Pull Request gegen eine Schein-API: angelegt,
wiederverwendet, 403 → Hinweis mit Link), `e2e/push-spiegel.spec.ts`
(Einrichten, Push per git, Abweichung, alle drei Wege, Handy). **Nicht
automatisch geprüft:** ein echter Push zu github.com/GitLab und die
Pull-Request-API von GitHub selbst.

## Archivierte Projekte

Clone/Fetch bleiben, Push über HTTP lehnt `lib/git/http.ts` mit der Meldung
„Dieses Projekt ist archiviert und schreibgeschützt.“ ab (Entscheidung in
`requireContentRole … EDITOR`, lib/access Regel 7). Commit über MCP, ZIP-Import, Repo
anlegen/ändern/löschen, Spiegel einrichten und „Jetzt abholen“ sind
gesperrt. Spiegel ruhen: `runMirrorSync` überspringt, `scheduleNextMirrorSync`
und `ensureMirrorSchedules` planen nicht; nach dem Wiederherstellen plant
`git.mirror.ensure` wieder ein. Das Push-Ziel ruht ebenso (siehe „Push-Ziel“). Tests: `tests/db/archive.db.test.ts`.
