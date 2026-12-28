/**
 * Erinnerungen gegen die Testdatenbank und einen Schein-Push-Dienst
 * (scripts/push-fake.mjs, freigegeben über PUSH_TEST_ORIGIN — wirkt nur mit
 * dieser *_test-Datenbank): VAPID-Schlüssel (anlegen, verschlüsselt,
 * ersetzen), Kontakt, Abos (erlaubte Hosts, nur Web-Sitzung, Gerätegrenze,
 * Besitzerwechsel nur mit den Schlüsseln des Abos),
 * Lauf mit Idempotenz, Rechte zum Zeitpunkt des Sendens, nicht zugewiesene
 * Aufgaben nur als Bearbeiter, Admin ohne Mitgliedschaft, 410 löscht,
 * vorübergehender Fehler nimmt Vermerke zurück, Sperren löscht Abos.
 */
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { createNote, moveNote } from "@/lib/content/notes";
import { sealSecret } from "@/lib/crypto/secret-box";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { listMyDevices, MAX_DEVICES, PUSH_REJECTED_MESSAGE, removeMyDevice, savePushSubscription, sendTestNotification } from "@/lib/push/subscriptions";
import { getVapidKeys, VAPID_FALLBACK_SUBJECT, VAPID_SETTING_KEY, vapidSubject } from "@/lib/push/vapid";
import { DEFAULT_PREFS, testMessage } from "@/lib/reminders/plan";
import { runForUser, runReminders } from "@/lib/reminders/run";
import { listMutablePlaces, setPlaceMuted, setReminderPrefs, getReminderPrefs } from "@/lib/reminders/settings";
import { overdueCount, todayOverview } from "@/lib/reminders/today";
import { listOverviewTasks } from "@/lib/tasks/service";
import { setUserBlocked } from "@/lib/users/service";

import { startPushFake } from "../../scripts/push-fake.mjs";

import { hasTestDb, makeProject, makeUser } from "./helpers";

/** Berliner Wanduhrzeit (Winter, +1 h) → Zeitpunkt. */
const berlinWinter = (s: string) => new Date(`${s.replace(" ", "T")}:00+01:00`);

describe.skipIf(!hasTestDb)("Erinnerungen mit Datenbank", () => {
  let fake: Awaited<ReturnType<typeof startPushFake>>;
  beforeAll(async () => {
    fake = await startPushFake();
    process.env.PUSH_TEST_ORIGIN = fake.url;
  });
  afterAll(async () => {
    delete process.env.PUSH_TEST_ORIGIN;
    await fake.close();
  });

  async function named(prefix: string, role: "USER" | "ADMIN" = "USER") {
    const u = await makeUser(role);
    const name = `${prefix}${randomUUID().slice(0, 6)}`;
    await prisma.user.update({ where: { id: u.user.id }, data: { name } });
    return { ...u, name };
  }

  async function subscribe(actor: Parameters<typeof savePushSubscription>[0], gone = false) {
    const sub = fake.subscribe(gone);
    await savePushSubscription(actor, { endpoint: sub.endpoint, keys: sub.keys }, "Mozilla/5.0 (Linux; Android 14) Chrome/130.0");
    return sub;
  }

  it("VAPID: einmal angelegt, privater Schlüssel verschlüsselt, unlesbar → ersetzt und Abos gelöscht", async () => {
    const a = await getVapidKeys();
    const b = await getVapidKeys();
    expect(b).toEqual(a);
    const row = await prisma.instanceSetting.findUniqueOrThrow({ where: { key: VAPID_SETTING_KEY } });
    expect(JSON.stringify(row.value)).not.toContain(a.privateKey);
    const { actor } = await makeUser();
    await subscribe(actor);
    // Mit anderem AUTH_SECRET verschlüsselt = für diese Instanz unlesbar.
    await prisma.instanceSetting.update({
      where: { key: VAPID_SETTING_KEY },
      data: { value: { publicKey: a.publicKey, privateKeyEnc: sealSecret(a.privateKey, "push.vapid", { masterSecret: "ein-ganz-anderes-geheimnis-123" }) } },
    });
    const c = await getVapidKeys();
    expect(c.publicKey).not.toBe(a.publicKey);
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it("Kontakt: Betreiber-E-Mail, sonst https-Adresse, sonst Platzhalter", async () => {
    await prisma.instanceSetting.deleteMany({ where: { key: "legal.operator" } });
    expect(await vapidSubject({ ...process.env, AUTH_URL: "https://brain.example.de/" })).toBe("https://brain.example.de");
    expect(await vapidSubject({ ...process.env, AUTH_URL: "http://192.168.1.5:3000" })).toBe(VAPID_FALLBACK_SUBJECT);
    try {
      await prisma.instanceSetting.create({ data: { key: "legal.operator", value: { name: "", email: "betrieb@example.test", address: "" } } });
      expect(await vapidSubject({ ...process.env, AUTH_URL: "https://brain.example.de" })).toBe("mailto:betrieb@example.test");
    } finally {
      await prisma.instanceSetting.deleteMany({ where: { key: "legal.operator" } });
    }
  });

  it("Abos: nur erlaubte Push-Dienste, nur Web-Sitzung, Gerätename grob, Gerätegrenze, Entfernen nur eigene", async () => {
    const { user, actor } = await makeUser();
    await expect(savePushSubscription(actor, { endpoint: "https://evil.example.org/push", keys: fake.subscribe().keys }, null)).rejects.toBeInstanceOf(ValidationError);
    await expect(savePushSubscription(actor, { endpoint: "http://127.0.0.1:1/push", keys: fake.subscribe().keys }, null)).rejects.toBeInstanceOf(ValidationError);
    const project = await makeProject(user.id);
    const key = await actorFromApiKey((await createApiKey(actor, { name: "k", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] })).secret);
    await expect(savePushSubscription(key!, { endpoint: fake.subscribe().endpoint, keys: fake.subscribe().keys }, null)).rejects.toBeInstanceOf(AccessDeniedError);

    await subscribe(actor);
    const devices = await listMyDevices(actor);
    expect(devices).toHaveLength(1);
    expect(devices[0].label).toBe("Android · Chrome");
    for (let i = 0; i < MAX_DEVICES + 2; i++) await subscribe(actor);
    expect(await prisma.pushSubscription.count({ where: { userId: user.id } })).toBe(MAX_DEVICES);

    const other = await makeUser();
    await expect(removeMyDevice(other.actor, { id: devices[0].id })).rejects.toThrow();
  });

  it("Fremdes Abo: Adresse allein reicht nicht — Besitzer, Schlüssel und Zustellung bleiben, Meldung verrät nichts", async () => {
    const anna = await makeUser();
    const ben = await makeUser();
    const sub = await subscribe(anna.actor);
    const before = await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: sub.endpoint } });

    const foreign = fake.subscribe().keys;
    // Ganz fremde Schlüssel und je nur einer richtig: immer dieselbe Meldung wie bei unbekanntem Push-Dienst.
    for (const keys of [foreign, { p256dh: sub.keys.p256dh, auth: foreign.auth }, { p256dh: foreign.p256dh, auth: sub.keys.auth }]) {
      const err = await savePushSubscription(ben.actor, { endpoint: sub.endpoint, keys }, null).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as Error).message).toBe(PUSH_REJECTED_MESSAGE);
    }
    await expect(savePushSubscription(ben.actor, { endpoint: "https://evil.example.org/push", keys: foreign }, null)).rejects.toThrow(PUSH_REJECTED_MESSAGE);
    expect(PUSH_REJECTED_MESSAGE).not.toMatch(/Konto|Person|Nutzer|vergeben|gehört/i);

    expect(await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: sub.endpoint } })).toEqual(before);
    expect(await listMyDevices(ben.actor)).toEqual([]);
    expect(await prisma.auditLog.count({ where: { userId: ben.user.id, action: "push.subscribe" } })).toBe(0);
    expect((await sendTestNotification(anna.actor, before.id, testMessage())).ok).toBe(true);
    expect(fake.messages(sub.id)).toHaveLength(1);
  });

  it("Kontowechsel im selben Browser: gleiches Abo mit gleichen Schlüsseln gehört danach dem neuen Konto", async () => {
    const anna = await makeUser();
    const ben = await makeUser();
    const sub = await subscribe(anna.actor);
    const { id } = await savePushSubscription(ben.actor, { endpoint: sub.endpoint, keys: sub.keys }, null);
    expect(await listMyDevices(anna.actor)).toEqual([]);
    expect((await listMyDevices(ben.actor)).map((d) => d.id)).toEqual([id]);
    expect(await prisma.auditLog.count({ where: { userId: ben.user.id, action: "push.subscribe", entityId: id } })).toBe(1);
    await expect(sendTestNotification(anna.actor, id, testMessage())).rejects.toThrow();
    expect((await sendTestNotification(ben.actor, id, testMessage())).ok).toBe(true);
    expect(fake.messages(sub.id)).toHaveLength(1);
  });

  it("Eigenes Abo erneut anmelden: bleibt eines, auch mit neuen Schlüsseln; gleichzeitige Anmeldungen vertragen sich", async () => {
    const { actor } = await makeUser();
    const sub = await subscribe(actor);
    const [first] = await listMyDevices(actor);
    expect((await savePushSubscription(actor, { endpoint: sub.endpoint, keys: sub.keys }, null)).id).toBe(first.id);
    const fresh = fake.subscribe().keys;
    expect((await savePushSubscription(actor, { endpoint: sub.endpoint, keys: fresh }, null)).id).toBe(first.id);
    expect(await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: sub.endpoint } })).toMatchObject(fresh);

    const twice = fake.subscribe();
    const save = () => savePushSubscription(actor, { endpoint: twice.endpoint, keys: twice.keys }, null);
    const [a, b] = await Promise.all([save(), save()]);
    expect(a.id).toBe(b.id);
    expect(await listMyDevices(actor)).toHaveLength(2);
  });

  it("Testmitteilung kommt entschlüsselt an; abgelaufenes Abo (410) wird gelöscht", async () => {
    const { actor } = await makeUser();
    const sub = await subscribe(actor);
    const [d] = await listMyDevices(actor);
    expect((await sendTestNotification(actor, d.id, testMessage())).ok).toBe(true);
    expect(fake.messages(sub.id)[0].payload).toMatchObject({ title: "Digital Brain", url: "/einstellungen/erinnerungen" });
    expect((await listMyDevices(actor))[0].lastSuccessAt).not.toBeNull();

    await subscribe(actor, true);
    const gone = (await listMyDevices(actor)).find((x) => x.id !== d.id)!;
    const r = await sendTestNotification(actor, gone.id, testMessage());
    expect(r.ok).toBe(false);
    expect((await listMyDevices(actor)).map((x) => x.id)).toEqual([d.id]);
  });

  it("Lauf: zur Zeit erinnert, einmal; Rechte zum Zeitpunkt des Sendens; erledigt entfällt", async () => {
    const anna = await named("Anna");
    const ben = await named("Ben");
    const project = await makeProject(anna.user.id, ["privat"]);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: ben.user.id, role: "EDITOR" } });
    const note = await createNote(anna.actor, { projectId: project.id, title: "Liste", content: `- [ ] Rasen mähen @${ben.name} @15.12.2030 15 Uhr\n` });
    const sub = await subscribe(ben.actor);

    expect(await runForUser(ben.actor, berlinWinter("2030-12-15 14:00"))).toBe("nothing");
    expect(await runForUser(ben.actor, berlinWinter("2030-12-15 14:30"))).toBe("sent");
    const [msg] = fake.messages(sub.id);
    expect(msg.payload.title).toContain("Rasen mähen");
    expect(msg.payload.body).toBe(`heute 15:00 Uhr · ${project.name}`);
    expect(msg.payload.url).toMatch(/\/notizen\/.+#aufgabe-z1$/);
    // Idempotent
    expect(await runForUser(ben.actor, berlinWinter("2030-12-15 14:35"))).toBe("nothing");
    expect(fake.messages(sub.id)).toHaveLength(1);

    // In ein Topic verschoben, in dem Ben nichts sehen darf → keine Erinnerung.
    await prisma.topicMember.create({ data: { topicId: project.topics[0].id, userId: ben.user.id, role: "NONE" } });
    const n2 = await createNote(anna.actor, { projectId: project.id, title: "Zwei", content: `- [ ] Hecke schneiden @${ben.name} @16.12.2030 15 Uhr\n` });
    await moveNote(anna.actor, n2.id, { topicId: project.topics[0].id });
    expect(await runForUser(ben.actor, berlinWinter("2030-12-16 14:30"))).toBe("nothing");

    // Erledigt → entfällt.
    await createNote(anna.actor, { projectId: project.id, title: "Drei", content: `- [x] Fenster @${ben.name} 17.12.2030 15 Uhr\n` });
    expect(await runForUser(ben.actor, berlinWinter("2030-12-17 14:30"))).toBe("nothing");
    expect(note.id).toBeTruthy();
  });

  it("Zusammenfassung: nicht zugewiesene nur als Bearbeiter und nur wenn gewünscht; Admin ohne Mitgliedschaft nicht; stumm", async () => {
    const anna = await named("Anna");
    const viewer = await named("Vera");
    const admin = await named("Ada", "ADMIN");
    const project = await makeProject(anna.user.id);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    await createNote(anna.actor, { projectId: project.id, title: "Haus", content: "- [ ] Keller aufräumen @18.12.2030\n" });
    const subAnna = await subscribe(anna.actor);
    await subscribe(viewer.actor);
    await subscribe(admin.actor);
    const at = berlinWinter("2030-12-18 08:00");

    expect(await runForUser(viewer.actor, at)).toBe("nothing");
    expect(await runForUser(admin.actor, at)).toBe("nothing");
    expect(await runForUser(anna.actor, at)).toBe("sent");
    expect(fake.messages(subAnna.id)[0].payload).toMatchObject({ title: "Aufgaben: 1 heute fällig", url: "/#heute" });

    // Inhalt aus: neutral.
    await createNote(anna.actor, { projectId: project.id, title: "Mehr", content: "- [ ] Dach prüfen @19.12.2030\n" });
    await setReminderPrefs(anna.actor, { ...(await getReminderPrefs(anna.user.id)), showContent: false });
    expect(await runForUser(anna.actor, berlinWinter("2030-12-19 08:00"))).toBe("sent");
    expect(fake.messages(subAnna.id)[1].payload).toMatchObject({ title: "Digital Brain", body: "Du hast fällige Aufgaben." });

    // Nicht zugewiesene abgeschaltet bzw. Ort stumm → nichts.
    await createNote(anna.actor, { projectId: project.id, title: "Noch", content: "- [ ] Garage @20.12.2030\n" });
    await setPlaceMuted(anna.actor, `p:${project.id}`, true);
    expect((await listMutablePlaces(anna.actor)).find((p) => p.key === `p:${project.id}`)?.muted).toBe(true);
    expect(await runForUser(anna.actor, berlinWinter("2030-12-20 08:00"))).toBe("nothing");
    await setPlaceMuted(anna.actor, `p:${project.id}`, false);
    await setReminderPrefs(anna.actor, { ...(await getReminderPrefs(anna.user.id)), includeUnassigned: false });
    expect(await runForUser(anna.actor, berlinWinter("2030-12-20 08:00"))).toBe("nothing");
    await expect(setPlaceMuted(viewer.actor, "p:gibtsnicht", true)).rejects.toThrow();
  });

  it("Zeiten und Schalter speichern getrennt, der Rest bleibt", async () => {
    const anna = await named("Anna");
    // Erster Schalter ohne gespeicherte Zeile: sonst Standardwerte.
    expect(await setReminderPrefs(anna.actor, { appBadge: true })).toEqual({ ...DEFAULT_PREFS, appBadge: true });
    await setReminderPrefs(anna.actor, { dailyTime: "07:30", leadMinutes: 15 });
    expect(await getReminderPrefs(anna.user.id)).toEqual({ ...DEFAULT_PREFS, appBadge: true, dailyTime: "07:30", leadMinutes: 15 });
    await expect(setReminderPrefs(anna.actor, { dailyTime: "25:00" })).rejects.toThrow();
  });

  it("vorübergehender Fehler: Vermerke zurück, nächster Lauf versucht erneut", async () => {
    const anna = await named("Anna");
    const project = await makeProject(anna.user.id);
    await createNote(anna.actor, { projectId: project.id, title: "X", content: `- [ ] Anrufen @${anna.name} @21.12.2030 10 Uhr\n` });
    // Push-Dienst gerade nicht erreichbar: erlaubter Ursprung, aber der Dienst ist weg.
    const down = await startPushFake();
    const s2 = down.subscribe();
    process.env.PUSH_TEST_ORIGIN = down.url;
    await savePushSubscription(anna.actor, { endpoint: s2.endpoint, keys: s2.keys }, null);
    await down.close();
    expect(await runForUser(anna.actor, berlinWinter("2030-12-21 09:31"))).toBe("failed");
    expect(await prisma.reminderSent.count({ where: { userId: anna.user.id } })).toBe(0);
    // Das Abo bleibt (nur Fehler vermerkt) — ein späterer Lauf versucht es wieder.
    expect((await listMyDevices(anna.actor))[0].lastError).toBeTruthy();
    process.env.PUSH_TEST_ORIGIN = fake.url;
  });

  it("Sperren löscht Abos; der Lauf überspringt Gesperrte", async () => {
    const admin = await makeUser("ADMIN");
    const anna = await named("Anna");
    await subscribe(anna.actor);
    await setUserBlocked(admin.actor, anna.user.id, true);
    expect(await prisma.pushSubscription.count({ where: { userId: anna.user.id } })).toBe(0);
    const stats = await runReminders({ now: berlinWinter("2030-12-22 12:00") });
    expect(stats.failed).toBe(0);
  });

  it("In der App: Heute, überfällig, als Nächstes; Zähler ohne stumme Orte", async () => {
    const anna = await named("Anna");
    const project = await makeProject(anna.user.id);
    await createNote(anna.actor, {
      projectId: project.id,
      title: "Heute",
      content: `- [ ] Alt @${anna.name} @1.12.2030\n- [ ] Jetzt @${anna.name} @10.12.2030\n- [ ] Bald @12.12.2030\n- [ ] Ohne Datum\n`,
    });
    const now = berlinWinter("2030-12-10 12:00");
    const t = await todayOverview(anna.actor, now);
    expect(t.overdue.map((x) => x.text)).toEqual([`Alt @${anna.name} @1.12.2030`]);
    expect(t.today.map((x) => x.text)).toEqual([`Jetzt @${anna.name} @10.12.2030`]);
    expect(t.next?.text).toBe("Bald @12.12.2030");
    expect((await overdueCount(anna.actor, now)).count).toBe(1);
    await setPlaceMuted(anna.actor, `p:${project.id}`, true);
    expect((await overdueCount(anna.actor, now)).count).toBe(0);
    expect((await todayOverview(anna.actor, now)).overdue).toHaveLength(1);
  });

  it("Übersicht: „Weitere offene Aufgaben“ bleibt gefüllt, auch wenn die ersten alle unter „Heute“ stehen", async () => {
    const anna = await named("Anna");
    const project = await makeProject(anna.user.id);
    const due = Array.from({ length: 10 }, (_, i) => `- [ ] Alt ${i} @${anna.name} @${i + 1}.12.2030`);
    const later = Array.from({ length: 9 }, (_, i) => `- [ ] Offen ${i}`);
    await createNote(anna.actor, { projectId: project.id, title: "Viel", content: [...due, ...later].join("\n") });
    const today = await todayOverview(anna.actor, berlinWinter("2030-12-10 12:00"));
    const shown = new Set([...today.overdue, ...today.today].map((t) => t.id));
    expect(shown.size).toBe(10);
    // Ohne Ausschluss stehen die fälligen vorn, erst ausschließen, dann auf 8 kürzen.
    expect((await listOverviewTasks(anna.actor, 8)).every((t) => shown.has(t.id))).toBe(true);
    expect((await listOverviewTasks(anna.actor, 8, shown)).map((t) => t.text)).toEqual(later.slice(0, 8).map((l) => l.slice("- [ ] ".length)));
  });
});
