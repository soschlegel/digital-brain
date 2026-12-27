import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { ChevronIcon } from "@/components/shell/icons";
import { Row, RowList, Section } from "@/components/ui/rows";
import type { Actor } from "@/lib/access";
import { getOwnProfile } from "@/lib/preferences/service";

const DATE = new Intl.DateTimeFormat("de-DE", { dateStyle: "long", timeZone: "Europe/Berlin" });

/**
 * Einstellungen → Profil (auch Startseite der Einstellungen ab Tablet-Breite):
 * Name, E-Mail und Rolle. Name und E-Mail kommen vom Anmeldeanbieter und
 * lassen sich hier nicht ändern; deshalb nur Zeilen ohne Formular.
 */
export async function ProfileSettings({ actor }: { actor: Actor }) {
  const me = await getOwnProfile(actor);
  return (
    <div className="flex flex-col gap-7">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Profil</h1>
          <HelpLink to="profil" />
        </div>
        <p className="muted">Name und E-Mail-Adresse kommen von deinem Anmeldekonto und lassen sich hier nicht ändern.</p>
      </div>
      <Section title="Konto">
        <RowList testId="profile-rows">
          <Row title="Name" sub={me.name?.trim() || "—"} />
          <Row title="E-Mail" sub={<span className="break-all">{me.email}</span>} />
          <Row title="Rolle" sub={me.role === "ADMIN" ? "Admin (verwaltet die Instanz)" : "Nutzer"} />
          <Row title="Dabei seit" sub={DATE.format(me.createdAt)} />
        </RowList>
      </Section>
      <Section title="Sicherheit">
        <RowList>
          <Row
            title="Zwei-Faktor-Anmeldung"
            href="/einstellungen/sicherheit"
            sub={me.totpEnabledAt ? "Eingerichtet" : "Nicht eingerichtet"}
            aside={<ChevronIcon />}
          />
        </RowList>
      </Section>
      <p className="text-sm text-muted">
        Farbschema und Navigation stellst du unter{" "}
        <Link href="/einstellungen/darstellung" className="link">
          Darstellung
        </Link>{" "}
        und{" "}
        <Link href="/einstellungen/navigation" className="link">
          Navigation
        </Link>{" "}
        ein.
      </p>
    </div>
  );
}
