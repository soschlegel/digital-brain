/**
 * Git: Repos (eigene und Spiegel), Smart-HTTP, Anzeige, Indexierung.
 * Überblick und Signaturen: docs/komponenten/git.md.
 *
 * Öffentliche Dienste mit Akteur (für Web und MCP) stehen in service.ts;
 * repo-git.ts arbeitet ohne Rechteprüfung und ist nur für diesen Bereich.
 */
export {
  commitFilesInput,
  commitRepoFiles,
  createRepo,
  createRepoInput,
  deleteRepo,
  DIFF_LIMITS,
  findReadme,
  getRepo,
  getRepoBySlug,
  getRepoCommit,
  getRepoFile,
  getRepoLog,
  getRepoTree,
  listRepoRefs,
  listRepos,
  MAX_FILE_BYTES,
  MAX_LOG_LIMIT,
  readRepoFileRaw,
  rebuildRepoIndex,
  repoCommitOrigins,
  resolveRepoRef,
  syncMirrorNow,
  updateRepo,
  updateRepoInput,
  type CommitFilesInput,
  type CommitFilesResult,
  type CommitResult,
  type CreateRepoInput,
  type FileResult,
  type LogResult,
  type RefsResult,
  type RepoDetail,
  type RepoSummary,
  type ResolvedRef,
  type TreeResult,
  type UpdateRepoInput,
} from "./service";
export { REPO_COMMIT_LIMITS } from "./commit-plan";
export type { ChangedFile, CommitDiff, CommitInfo, FilePatch, GitRef, TreeEntry } from "./repo-git";
export { gitUrlPath, repoAbapHref, repoAbapPackageHref, repoCommitHref, repoFileHref, repoHref, repoLogHref, repoSettingsHref, repoTreeHref, reposHref } from "./links";
