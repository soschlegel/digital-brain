import type { Metadata } from "next";

import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { formatDateTime } from "@/components/labels";
import { PushDevice } from "@/components/reminders/push-device";
import { SettingSwitch } from "@/components/ui/switch";
import { requirePageActor } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { listMyDevices, pushPublicKey } from "@/lib/push/subscriptions";
import { getReminderPrefs, LEAD_CHOICES, listMutablePlaces } from "@/lib/reminders/settings";

import { removeDeviceAction, savePrefsAction, setMuteAction, setReminderSwitchAction, testPushAction } from "./actions";

export const metadata: Metadata = { title: "Erinnerungen" };

function leadLabel(n: number): string {
  if (n === 0) return "zur Uhrzeit";
  if (n < 60) return `${n} Minuten vorher`;
  return n === 60 ? "1 Stunde vorher" : `${n / 60} Stunden vorher`;
}

const SWITCHES = [
  {
    key: "showContent",
    label: "Inhalt in der Mitteilung zeigen",
    hint: "Titel der Aufgabe und Ort. Aus: nur „Du hast fällige Aufgaben“ — sicherer auf dem Sperrbildschirm.",
  },
  {
    key: "includeUnassigned",
    label: "Auch nicht zugewiesene Aufgaben aus meinen Projekten",
    hint: "Aufgaben ohne @Name aus Projekten und Topics, in denen du bearbeiten darfst — nur in der Zusammenfassung am Morgen.",
  },
  { key: "appBadge", label: "Zähler am App-Symbol", hint: "Zahl überfälliger Aufgaben am Symbol der installierten App (wo das Gerät es kann)." },
] as const;

/**
 * Erinnerungen an Aufgaben: Push je Gerät, Geräteliste mit Testmitteilung,
 * Zeiten, Ruhezeit, Inhalt der Mitteilung, nicht zugewiesene Aufgaben,
 * stummgeschaltete Orte. Alles gilt nur für die angemeldete Person.
 */
export default async function ReminderSettingsPage() {
  const actor = await requirePageActor();
  const [publicKey, devices, prefs, places, endpoints] = await Promise.all([
    pushPublicKey(),
    listMyDevices(actor),
    getReminderPrefs(actor.userId),
    listMutablePlaces(actor),
    prisma.pushSubscription.findMany({ where: { userId: actor.userId }, select: { endpoint: true } }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Erinnerungen</h1>
          <HelpLink to="erinnerungen" />
        </div>
        <p className="muted">
          Mitteilungen aufs Handy oder an den PC, wenn Aufgaben fällig werden — für Aufgaben mit <code>@</code>dir und, wenn du willst, für nicht
          zugewiesene Aufgaben in deinen Projekten.
        </p>
      </div>

      <section className="card flex flex-col gap-3" data-testid="reminder-device">
        {/* Nicht wie der Schalter darin nennen: Der heißt schon „Push auf diesem Gerät“. */}
        <h2 className="font-semibold">Dieses Gerät</h2>
        <PushDevice publicKey={publicKey} knownEndpoints={endpoints.map((e) => e.endpoint)} />
      </section>

      <section className="card flex flex-col gap-3" data-testid="reminder-devices">
        <h2 className="font-semibold">Meine Geräte</h2>
        {devices.length === 0 ? (
          <p className="text-sm muted">Noch kein Gerät. Schalte Push oben auf jedem Gerät ein, auf dem du erinnert werden möchtest.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {devices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2" data-testid="reminder-device-item">
                <span className="flex min-w-48 flex-1 flex-col text-sm">
                  <span className="font-medium">{d.label}</span>
                  <span className="text-xs text-muted [overflow-wrap:anywhere]">
                    seit {formatDateTime(d.createdAt)}
                    {d.lastSuccessAt ? ` · zuletzt zugestellt ${formatDateTime(d.lastSuccessAt)}` : ""} · über {d.endpointHost}
                  </span>
                  {d.lastError && <span className="text-xs text-danger">Letzter Fehler: {d.lastError}</span>}
                </span>
                <ActionForm action={testPushAction.bind(null, d.id)} submitLabel="Testmitteilung senden" submitClassName="btn" className="flex flex-col gap-1" resetOnSuccess={false}>
                  {null}
                </ActionForm>
                <ActionForm action={removeDeviceAction.bind(null, d.id)} submitLabel="Entfernen" submitClassName="btn-danger" confirm="Dieses Gerät entfernen? Es bekommt dann keine Erinnerungen mehr.">
                  {null}
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card flex flex-col gap-3" data-testid="reminder-prefs">
        <h2 className="font-semibold">Wann und wie</h2>
        <ActionForm action={savePrefsAction} submitLabel="Speichern" className="flex flex-col gap-4" resetOnSuccess={false}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Erinnerungszeit am Morgen</span>
              <input type="time" name="dailyTime" defaultValue={prefs.dailyTime} required className="input" />
              <span className="text-xs text-muted">Zusammenfassung des Tages; Aufgaben ohne Uhrzeit.</span>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Vorlauf bei Aufgaben mit Uhrzeit</span>
              <select name="leadMinutes" defaultValue={String(prefs.leadMinutes)} className="input">
                {LEAD_CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {leadLabel(n)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Ruhezeit von</span>
              <input type="time" name="quietStart" defaultValue={prefs.quietStart} required className="input" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Ruhezeit bis</span>
              <input type="time" name="quietEnd" defaultValue={prefs.quietEnd} required className="input" />
              <span className="text-xs text-muted">In der Ruhezeit kommt nichts; danach gebündelt. Gleiche Zeiten = keine Ruhezeit.</span>
            </label>
          </div>
        </ActionForm>
        {/* Schalter speichern sofort und stehen deshalb außerhalb des Formulars. */}
        <ul className="flex flex-col divide-y divide-line border-t border-line">
          {SWITCHES.map((o) => (
            <li key={o.key} className="py-2.5 last:pb-0">
              <SettingSwitch id={`schalter-${o.key}`} label={o.label} hint={o.hint} on={prefs[o.key]} action={setReminderSwitchAction.bind(null, o.key, !prefs[o.key])} testId={`reminder-switch-${o.key}`} />
            </li>
          ))}
        </ul>
      </section>

      <section className="card flex flex-col gap-3" data-testid="reminder-mutes">
        <h2 className="font-semibold">Hier nicht erinnern</h2>
        <p className="text-sm muted">Eingeschaltet ist ein Projekt oder Topic stumm — gilt nur für dich. „Heute“ auf der Übersicht zeigt sie weiter.</p>
        {places.length === 0 ? (
          <p className="text-sm muted">Keine Projekte.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {places.map((p) => (
              <li key={p.key} className="py-1" data-testid="reminder-place" data-muted={p.muted ? "1" : "0"}>
                <SettingSwitch
                  id={`stumm-${p.key}`}
                  label={
                    <>
                      <span className="sr-only">Nicht erinnern: </span>
                      {p.label}
                    </>
                  }
                  on={p.muted}
                  action={setMuteAction.bind(null, p.key, !p.muted)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
