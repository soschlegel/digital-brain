import Link from "next/link";

import { MEMBER_ROLE_LABEL } from "@/components/labels";
import { Tabs } from "@/components/nav-links";
import { PrivateBadge } from "@/components/private-badge";

import { loadTopic } from "../../load";

export default async function TopicLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ projectSlug: string; topicSlug: string }>;
}) {
  const { projectSlug, topicSlug } = await params;
  const { view, topic, role, canManage } = await loadTopic(projectSlug, topicSlug);
  const base = `/projekte/${view.project.slug}/topics/${topic.slug}`;
  const tabs = [
    { href: base, label: "Übersicht", exact: true },
    { href: `${base}/notizen`, label: "Notizen" },
    { href: `${base}/aufgaben`, label: "Aufgaben" },
    { href: `${base}/links`, label: "Links" },
    { href: `${base}/dateien`, label: "Dateien" },
    { href: `${base}/grafiken`, label: "Grafiken" },
    { href: `${base}/repos`, label: "Repos" },
  ];
  if (canManage) tabs.push({ href: `${base}/mitglieder`, label: "Mitglieder" });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm text-muted">
          <Link href="/projekte" className="hover:underline">
            Projekte
          </Link>
          {" / "}
          <Link href={`/projekte/${view.project.slug}`} className="hover:underline">
            {view.project.name}
          </Link>
          {view.project.isPrivate && <PrivateBadge className="ml-2" />}
        </p>
        <h1 className="text-2xl font-semibold" data-testid="topic-title">
          {topic.name}
        </h1>
        <p className="text-xs text-muted" data-testid="topic-role">{MEMBER_ROLE_LABEL[role]}</p>
      </div>
      <Tabs items={tabs} />
      {children}
    </div>
  );
}
