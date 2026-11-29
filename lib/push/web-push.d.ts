/**
 * Typen für das Paket `web-push` (4.x, ESM, bringt keine eigenen mit; die
 * Typen unter @types/web-push beschreiben 3.x). Nur der Teil, den
 * lib/push/send.ts und lib/push/vapid.ts nutzen.
 */
declare module "web-push" {
  export type PushSubscriptionLike = { endpoint: string; keys: { p256dh: string; auth: string } };
  export type RequestDetails = {
    method: "POST";
    headers: Record<string, string | number>;
    body: Buffer | null;
    endpoint: string;
  };
  export type RequestOptions = {
    vapidDetails?: { subject: string; publicKey: string; privateKey: string };
    TTL?: number;
    urgency?: "very-low" | "low" | "normal" | "high";
    topic?: string;
    contentEncoding?: "aes128gcm" | "aesgcm";
  };
  export function generateRequestDetails(subscription: PushSubscriptionLike, payload?: string | Buffer | null, options?: RequestOptions): RequestDetails;
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
}
