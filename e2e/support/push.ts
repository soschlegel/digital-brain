/**
 * Push im Browser für E2E: Headless-Chromium hat keinen echten Push-Dienst
 * (kein FCM). Deshalb holt der Test ein Abo beim Schein-Push-Dienst
 * (scripts/push-fake.mjs, PUSH_FAKE_URL) und ersetzt im Browser NUR
 * `pushManager.subscribe/getSubscription` durch eines, das genau dieses Abo
 * liefert. Alles andere — Berechtigung, Service Worker, Server Action,
 * Verschlüsselung, Versand, Entschlüsselung — läuft echt.
 */
import type { Page } from "@playwright/test";

export type FakeSub = { id: string; endpoint: string; keys: { p256dh: string; auth: string } };

export function pushFakeUrl(): string {
  const url = process.env.PUSH_FAKE_URL;
  if (!url) throw new Error("PUSH_FAKE_URL fehlt — E2E über npm run test:e2e starten.");
  return url;
}

export async function fakeSubscription(gone = false): Promise<FakeSub> {
  const res = await fetch(`${pushFakeUrl()}/abo${gone ? "?weg=1" : ""}`, { method: "POST" });
  return (await res.json()) as FakeSub;
}

export async function fakeMessages(id: string): Promise<Array<{ payload: { title: string; body: string; url: string; tag: string }; ttl: string }>> {
  return (await (await fetch(`${pushFakeUrl()}/nachrichten?abo=${encodeURIComponent(id)}`)).json()) as never;
}

/** Ersetzt subscribe/getSubscription im Browser durch das gegebene Abo (vor dem Laden der Seite). */
export async function stubPushManager(page: Page, sub: FakeSub) {
  await page.addInitScript((s) => {
    const KEY = "e2e-push-abo";
    const make = (serverKey: ArrayBuffer | null) => ({
      endpoint: s.endpoint,
      expirationTime: null,
      options: { userVisibleOnly: true, applicationServerKey: serverKey },
      toJSON: () => ({ endpoint: s.endpoint, expirationTime: null, keys: s.keys }),
      unsubscribe: async () => {
        localStorage.removeItem(KEY);
        return true;
      },
    });
    const toBuffer = (b64: string | null) => {
      if (!b64) return null;
      const raw = atob(b64);
      const out = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      return out.buffer;
    };
    PushManager.prototype.subscribe = async function (opts?: PushSubscriptionOptionsInit) {
      const k = opts?.applicationServerKey;
      const bytes = k instanceof Uint8Array ? k : k instanceof ArrayBuffer ? new Uint8Array(k) : null;
      const b64 = bytes ? btoa(String.fromCharCode(...bytes)) : "";
      localStorage.setItem(KEY, b64);
      return make(toBuffer(b64)) as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async function () {
      const b64 = localStorage.getItem(KEY);
      return (b64 === null ? null : make(toBuffer(b64))) as unknown as PushSubscription | null;
    };
  }, sub);
}
