/**
 * ABAP-Ansicht (abapGit): ein Objekt mit allen Teilen.
 */
import Link from "next/link";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { badgeClass } from "@/components/ui/badge";
import { getAbapObject } from "@/lib/git/abap/service";
import { repoAbapHref, repoAbapPackageHref, repoFileHref, repoTreeHref } from "@/lib/git/links";
import { listRepoRefs } from "@/lib/git/service";

import { CodeView } from "./code-view";
import { decodePath, loadRepoHere, orNotFound, RepoHeader } from "./repo-parts";

export async function RepoAbapObjectPage({ ctx, slug, path: rawPath, gitRef }: { ctx: ContentCtx; slug: string; path: string[]; gitRef?: string }) {
  const repo = await loadRepoHere(ctx, slug);
  const key = decodePath(rawPath);
  const refs = await listRepoRefs(ctx.actor, repo.id);
  const refParam = gitRef || null;
  const obj = await orNotFound(getAbapObject(ctx.actor, repo.id, { ref: refParam, key }));
  const meta = obj.metadata;
  const sources = obj.sections.filter((s) => s.kind === "source" || s.kind === "other");
  const baseinfos = obj.sections.filter((s) => s.kind === "baseinfo");
  const translations = obj.sections.filter((s) => s.kind === "i18n");
  const xmls = obj.sections.filter((s) => s.kind === "xml");
  const own = obj.packagePath.at(-1);
  return (
    <section className="flex flex-col gap-4">
      <RepoHeader
        ctx={ctx}
        repo={repo}
        active="abap"
        refs={refs}
        refName={obj.ref}
        refHref={(r) => repoAbapHref(ctx.place, repo.slug, r === repo.defaultBranch ? null : r, key)}
        abap
      />
      <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Paketpfad" data-testid="abap-crumbs">
        <Link href={repoAbapHref(ctx.place, repo.slug, refParam)} className="link">
          ABAP-Objekte
        </Link>
        {obj.packagePath.map((c) => (
          <span key={c.folder} className="flex min-w-0 items-center gap-1">
            <span className="text-muted">/</span>
            <Link href={repoAbapPackageHref(ctx.place, repo.slug, refParam, c.folder)} className="link font-mono [overflow-wrap:anywhere]" data-testid="abap-crumb" title={`Ordner /${c.folder}`}>
              {c.name}
            </Link>
          </span>
        ))}
      </nav>
      <p className="-mt-2 flex flex-wrap gap-x-3 text-xs text-muted">
        {own && (
          <Link href={repoAbapPackageHref(ctx.place, repo.slug, refParam, own.folder)} className="link" data-testid="abap-in-package">
            im Paket {own.name}
          </Link>
        )}
        <Link href={repoTreeHref(ctx.place, repo.slug, refParam, obj.folder)} className="link">
          Ordner /{obj.folder}
        </Link>
      </p>
      <div className="card flex flex-col gap-3" data-testid="abap-object-head">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted">{obj.typeLabel}</p>
          <h3 className="font-mono text-lg font-semibold [overflow-wrap:anywhere]" data-testid="abap-object-name">
            {obj.name}
          </h3>
          {meta.description && (
            <p className="text-sm [overflow-wrap:anywhere]" data-testid="abap-object-description">
              {meta.description}
            </p>
          )}
        </div>
        {meta.facts.length > 0 && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="abap-facts">
            {meta.facts.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted">{label}</dt>
                <dd className="font-mono">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {meta.tables.map((t) => (
          <div key={t.title} className="overflow-x-auto">
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{t.title}</h4>
            <table className="w-full text-left text-sm" data-testid="abap-table">
              <thead>
                <tr className="border-b border-line">
                  {t.columns.map((c) => (
                    <th key={c} className="px-2 py-1 font-medium">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((row, i) => (
                  <tr key={i} className="border-b border-line last:border-0">
                    {row.map((cell, j) => (
                      <td key={j} className={j === 0 ? "px-2 py-1 font-mono" : "px-2 py-1"}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      {sources.map((s, i) => (
        <section key={s.path} className="flex flex-col gap-2" data-testid="abap-section">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold" data-testid="abap-section-title">
              {s.title}
            </h3>
            <Link href={repoFileHref(ctx.place, repo.slug, refParam, s.path)} className="link font-mono text-xs">
              {s.fileName}
            </Link>
          </div>
          {s.kind === "other" || !s.file || s.file.text === null ? (
            <p className="text-sm text-muted">{s.file?.binary ? "Binärdatei — " : ""}Inhalt in der Dateiansicht.</p>
          ) : (
            <>
              {s.file.truncated && <p className="text-sm text-muted">Datei ist groß — gezeigt wird nur der Anfang.</p>}
              <CodeView text={s.file.text} fileName={s.fileName} anchorPrefix={`t${i}-`} />
            </>
          )}
        </section>
      ))}
      {baseinfos.map((s, i) => (
        <section key={s.path} className="flex flex-col gap-2" data-testid="abap-baseinfo">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">Basisinfo</h3>
            <Link href={repoFileHref(ctx.place, repo.slug, refParam, s.path)} className="link font-mono text-xs">
              {s.fileName}
            </Link>
          </div>
          {s.baseinfo?.ok ? (
            <div className="card flex flex-col gap-3 text-sm">
              {s.baseinfo.lists.map((l) => (
                <div key={l.key}>
                  <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{l.label}</h4>
                  {l.items.length ? (
                    <ul className="flex flex-wrap gap-1.5" data-testid="abap-baseinfo-list">
                      {l.items.map((item, j) => (
                        <li key={j} className={`${badgeClass({ tone: "outline", size: "sm" })} font-mono [overflow-wrap:anywhere]`}>
                          {item}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted">keine</p>
                  )}
                </div>
              ))}
              {s.baseinfo.values.length > 0 && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                  {s.baseinfo.values.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted">{k}</dt>
                      <dd className="font-mono [overflow-wrap:anywhere]">{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {s.baseinfo.lists.length === 0 && s.baseinfo.values.length === 0 && <CodeView text={s.baseinfo.pretty} fileName="baseinfo.json" anchorPrefix={`b${i}-`} />}
            </div>
          ) : s.file?.text != null ? (
            <>
              <p className="text-sm text-muted">{s.baseinfo && !s.baseinfo.ok ? `Nicht lesbar (${s.baseinfo.error}) — Rohinhalt:` : "Rohinhalt:"}</p>
              <CodeView text={s.file.text} fileName={s.fileName} anchorPrefix={`b${i}-`} />
            </>
          ) : (
            <p className="text-sm text-muted">Inhalt in der Dateiansicht.</p>
          )}
        </section>
      ))}
      {translations.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="abap-translations">
          <h3 className="font-semibold">Übersetzungen</h3>
          {translations.map((s, i) => (
            <details key={s.path} className="rounded-lg border border-line bg-surface" data-testid="abap-translation" data-language={s.language}>
              <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-sm">
                <span className="font-medium">
                  {s.language}
                  {s.translation?.ok ? ` · ${s.translation.entries.length} Text${s.translation.entries.length === 1 ? "" : "e"}` : ""}
                </span>
                <span className="font-mono text-xs text-muted">{s.fileName}</span>
              </summary>
              <div className="flex flex-col gap-2 border-t border-line p-2">
                <Link href={repoFileHref(ctx.place, repo.slug, refParam, s.path)} className="link text-xs">
                  In der Dateiansicht öffnen
                </Link>
                {s.translation?.ok ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm" data-testid="abap-translation-table">
                      <thead>
                        <tr className="border-b border-line">
                          <th className="px-2 py-1 font-medium">Original</th>
                          <th className="px-2 py-1 font-medium">Übersetzung</th>
                          <th className="px-2 py-1 font-medium">Kontext</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.translation.entries.map((e, j) => (
                          <tr key={j} className="border-b border-line align-top last:border-0">
                            <td className="whitespace-pre-wrap px-2 py-1 [overflow-wrap:anywhere]">{e.original}</td>
                            <td className="whitespace-pre-wrap px-2 py-1 [overflow-wrap:anywhere]">
                              {e.translation || <span className="text-muted">— fehlt —</span>}
                              {e.fuzzy && <span className="ml-1 text-xs text-muted">(unsicher)</span>}
                            </td>
                            <td className="px-2 py-1 font-mono text-xs text-muted [overflow-wrap:anywhere]">{[e.context, ...e.references].filter(Boolean).join(" ")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {s.translation.truncated && <p className="text-xs text-muted">Sehr viele Einträge — gezeigt werden die ersten.</p>}
                  </div>
                ) : s.file?.text != null ? (
                  <>
                    <p className="text-sm text-muted" data-testid="abap-translation-raw">
                      Nicht als Übersetzungsdatei lesbar{s.translation && !s.translation.ok ? ` (${s.translation.error})` : ""} — Rohinhalt:
                    </p>
                    <CodeView text={s.file.text} fileName={s.fileName} anchorPrefix={`p${i}-`} />
                  </>
                ) : (
                  <p className="text-sm text-muted">Inhalt in der Dateiansicht.</p>
                )}
              </div>
            </details>
          ))}
        </section>
      )}
      {xmls.map((s, i) => (
        <details key={s.path} className="rounded-lg border border-line bg-surface" data-testid="abap-xml">
          <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-sm">
            <span className="font-medium">{s.title}</span>
            <span className="font-mono text-xs text-muted">{s.fileName}</span>
          </summary>
          <div className="flex flex-col gap-2 border-t border-line p-2">
            <Link href={repoFileHref(ctx.place, repo.slug, refParam, s.path)} className="link text-xs">
              In der Dateiansicht öffnen
            </Link>
            {s.file?.text != null && <CodeView text={s.file.text} fileName={s.fileName} anchorPrefix={`x${i}-`} />}
          </div>
        </details>
      ))}
      <LiveRefresh types={["git.pushed", "git.synced"]} ids={[repo.id]} />
    </section>
  );
}
