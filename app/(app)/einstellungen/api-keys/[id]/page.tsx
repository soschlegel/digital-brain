import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { HelpLink } from "@/components/HelpLink";
import { formatDateTime } from "@/components/labels";
import { keyUsable } from "@/lib/auth/api-key-format";
import { getApiKey } from "@/lib/auth/api-keys";
import { requirePageActor } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors";

import { updateApiKeyAction } from "../actions";
import { EditKeyForm } from "../edit-key-form";
import type { LostScope } from "../scope-picker";
import { scopeLabel, scopeTargets } from "../targets";

export const metadata: Metadata = { title: "API-Key bearbeiten" };

export default async function EditApiKeyPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePageActor();
  const { id } = await params;
  const key = await getApiKey(actor, id).catch((err: unknown) => {
    if (err instanceof NotFoundError) notFound();
    throw err;
  });
  const targets = await scopeTargets(actor);

  const selected: Record<string, "READ" | "WRITE"> = {};
  const lost: LostScope[] = [];
  for (const s of key.scopes) {
    if (!s.available) lost.push({ label: scopeLabel(s), access: s.access });
    else if (s.project) selected[`p:${s.project.id}`] = s.access;
    else if (s.topic) selected[`t:${s.topic.id}`] = s.access;
  }
  const expired = !key.revokedAt && !keyUsable(key);
  const expiryLabel = key.expiresAt
    ? `Unverändert (${expired ? "abgelaufen am" : "bis"} ${formatDateTime(key.expiresAt)})`
    : "Unverändert (unbegrenzt)";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Key bearbeiten</h1>
          <HelpLink to="apiKeyBearbeiten" />
        </div>
        <p className="muted">
          <Link href="/einstellungen/api-keys" className="link">
            API-Keys
          </Link>{" "}
          / {key.name} <code className="text-xs">{key.prefix}…</code>
        </p>
        <p className="text-xs text-muted">
          Angelegt {formatDateTime(key.createdAt)} · Zuletzt genutzt {formatDateTime(key.lastUsedAt)}
        </p>
      </div>
      <section className="card max-w-2xl">
        {key.revokedAt ? (
          <p className="muted" role="status">
            Dieser Key ist widerrufen und lässt sich nicht mehr bearbeiten. Leg bei Bedarf einen neuen an.
          </p>
        ) : (
          <EditKeyForm
            action={updateApiKeyAction.bind(null, key.id)}
            targets={targets}
            name={key.name}
            expiryLabel={expiryLabel}
            expired={expired}
            selected={selected}
            lost={lost}
            transfer={key.transferAccess}
            topicCreate={key.topicCreate}
            repoWrite={key.repoWrite}
            fileFromUrl={key.fileFromUrl}
          />
        )}
      </section>
    </div>
  );
}
