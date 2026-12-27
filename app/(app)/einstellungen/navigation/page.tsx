import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { ChoiceForm } from "@/components/settings/choice-form";
import { ProjectTile } from "@/components/shell/project-color";
import { Row, RowList, Section } from "@/components/ui/rows";
import { SettingSwitch } from "@/components/ui/switch";
import { requirePageActor } from "@/lib/auth/session";
import { mailInboxNavState } from "@/lib/mail/account";
import { isPublicSharingEnabled } from "@/lib/shares/settings";
import { listHiddenProjects, listPinnedProjects } from "@/lib/navigation/service";
import { availableNavItems, BOTTOM_MAX, isNavOn } from "@/lib/preferences/nav";
import { getPreferences } from "@/lib/preferences/service";
import { PROJECT_ORDER_LABEL, PROJECT_ORDERS } from "@/lib/preferences/theme";

import { setHiddenFormAction } from "../../navigation-actions";
import { setProjectOrderAction, toggleNavAction, unpinAction } from "../preferences-actions";

export const metadata: Metadata = { title: "Navigation" };

/**
 * Einstellungen → Navigation (docs/komponenten/oberflaeche.md#navigation-selbst-bestimmen):
 * je Hauptpunkt ein Schalter, darunter angeheftete Projekte und ihre
 * Reihenfolge. Ausgeblendetes bleibt per Adresse, Suche und Strg+K erreichbar.
 */
export default async function NavigationSettingsPage() {
  const actor = await requirePageActor();
  const [prefs, mail, pinned, hidden, shares] = await Promise.all([
    getPreferences(actor.userId),
    mailInboxNavState(actor),
    listPinnedProjects(actor),
    listHiddenProjects(actor),
    isPublicSharingEnabled().catch(() => false),
  ]);
  const items = availableNavItems({ inbox: mail.enabled && mail.connected, shares });

  return (
    <div className="flex max-w-3xl flex-col gap-7">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Navigation</h1>
          <HelpLink to="navigation" />
        </div>
        <p className="muted">
          Wähle, welche Bereiche in deiner Seitenleiste stehen. Am Handy zeigt die untere Leiste die ersten {BOTTOM_MAX} davon, der Rest steht unter „Mehr“.
          Ausgeblendete Bereiche erreichst du weiter über die Suche und Strg K.
        </p>
      </div>

      <Section title="Seitenleiste" testId="nav-switches">
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface dark:border-transparent">
          {items.map((it) => {
            const on = isNavOn(it, prefs);
            return (
              <li key={it.key} className="px-4 py-2.5" data-testid="nav-switch-row" data-nav={it.key}>
                {/* Feste Punkte (Übersicht) sind sichtbar, aber gesperrt. */}
                <SettingSwitch
                  id={`schalter-nav-${it.key}`}
                  label={it.label}
                  hint={it.fixed ? `${it.hint} — immer sichtbar` : it.hint}
                  on={on}
                  disabled={Boolean(it.fixed)}
                  action={toggleNavAction.bind(null, it.key, !on)}
                  testId="nav-switch"
                />
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="Projekte in der Seitenleiste" testId="nav-projects">
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Angeheftet</h3>
          {pinned.length === 0 ? (
            <p className="text-sm text-muted" data-testid="nav-pinned-empty">
              Noch nichts angeheftet. Die Nadel neben einem Projekt in der Seitenleiste oder „Anheften“ im Projektkopf heftet es oben an.
            </p>
          ) : (
            <RowList testId="nav-pinned">
              {pinned.map((p) => (
                <Row
                  key={p.id}
                  icon={<ProjectTile color={p.color} icon={p.icon} name={p.name} letter size="lg" />}
                  title={p.name}
                  href={`/projekte/${p.slug}`}
                  aside={
                    <form action={unpinAction}>
                      <input type="hidden" name="projectId" value={p.id} />
                      <button type="submit" className="btn" aria-describedby={`pin-${p.id}`}>
                        Lösen
                      </button>
                      <span id={`pin-${p.id}`} className="sr-only">
                        {p.name}
                      </span>
                    </form>
                  }
                />
              ))}
            </RowList>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium" id="ausgeblendete-projekte">
            Ausgeblendete Projekte
          </h3>
          {hidden.length === 0 ? (
            <p className="text-sm text-muted" data-testid="nav-hidden-empty">
              Nichts ausgeblendet. „Ausblenden“ im Projektkopf oder am Eintrag der Seitenleiste nimmt ein Projekt nur für dich aus Seitenleiste, Listen, „Heute“
              und Erinnerungen — alle anderen sehen es wie bisher.
            </p>
          ) : (
            <RowList testId="nav-hidden">
              {hidden.map((p) => (
                <Row
                  key={p.id}
                  icon={<ProjectTile color={p.color} icon={p.icon} name={p.name} letter size="lg" />}
                  title={p.name}
                  href={`/projekte/${p.slug}`}
                  aside={
                    <form action={setHiddenFormAction}>
                      <input type="hidden" name="projectId" value={p.id} />
                      <input type="hidden" name="hidden" value="0" />
                      <button type="submit" className="btn" aria-describedby={`hide-${p.id}`}>
                        Einblenden
                      </button>
                      <span id={`hide-${p.id}`} className="sr-only">
                        {p.name}
                      </span>
                    </form>
                  }
                />
              ))}
            </RowList>
          )}
        </div>
        <ChoiceForm
          action={setProjectOrderAction}
          name="order"
          legend="Reihenfolge"
          value={prefs.projectOrder}
          options={PROJECT_ORDERS.map((o) => ({
            value: o,
            label: PROJECT_ORDER_LABEL[o],
            hint: o === "zuletzt" ? "Projekte, in denen du zuletzt warst, stehen oben." : "Nach Namen sortiert.",
          }))}
          testId="project-order-form"
        />
      </Section>
    </div>
  );
}
