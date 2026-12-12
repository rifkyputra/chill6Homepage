import type { Env } from "../env";
import { momentGuests } from "./service";
import type { MomentPushMessage } from "./types";

export interface PushRequest {
  endpoint: string;
  p256dh: string;
  auth: string;
  payload: { title: "chill6"; body: string; url: "https://chill6.space/lounge" };
}

// Only an explicit provider rejection can make another attempt safe. Network
// failures (including lost responses) leave acceptance unknown and keep the claim.
class PushRejected extends Error {
  constructor(readonly retryable: boolean) {
    super("Web push rejected");
  }
}

export async function deliverMomentPush(
  env: Env,
  message: MomentPushMessage,
  push: { send(request: PushRequest): Promise<void> },
  now: number,
): Promise<void> {
  // Every queued real change rings while its moment lives, even after later edits.
  const owner = await env.DB.prepare(
    `SELECT u.username FROM moments m JOIN user u ON u.id=m.owner_id
     WHERE m.id=? AND m.owner_id=? AND m.expires_at>?`,
  ).bind(message.momentId, message.ownerId, now).first<{ username: string }>();
  if (!owner) return;
  const payload: PushRequest["payload"] = {
    title: "chill6",
    body: `${owner.username} ${message.kind === "created" ? "naruh" : "ganti"} momen`,
    url: "https://chill6.space/lounge",
  };
  let failed = false;
  for (const guest of await momentGuests(env.DB, message.ownerId)) {
    const delivered = await env.DB.prepare(
      "SELECT 1 FROM moment_push_deliveries WHERE moment_id=? AND updated_at=? AND guest_id=?",
    ).bind(message.momentId, message.updatedAt, guest.id).first();
    if (delivered) continue;
    const { results } = await env.DB.prepare(
      `SELECT s.endpoint,s.p256dh,s.auth,EXISTS (
         SELECT 1 FROM moment_push_subscription_deliveries d
         WHERE d.moment_id=? AND d.updated_at=? AND d.guest_id=s.user_id AND d.endpoint=s.endpoint
       ) AS delivered FROM push_subscriptions s WHERE s.user_id=? ORDER BY s.created_at,s.endpoint`,
    ).bind(message.momentId, message.updatedAt, guest.id)
      .all<Omit<PushRequest, "payload"> & { delivered: number }>();
    if (results.length === 0) continue;
    let guestFailed = false;
    for (const { delivered: deviceDelivered, ...subscription } of results) {
      if (deviceDelivered) continue;
      try {
        // Claim before contacting the provider: an interrupted/ambiguous attempt
        // may miss one ring, but must never resend a possibly accepted ring.
        const claim = await env.DB.prepare(
          `INSERT INTO moment_push_subscription_deliveries(moment_id,updated_at,guest_id,endpoint)
           SELECT m.id,?,?,? FROM moments m WHERE m.id=? AND m.owner_id=? AND m.expires_at>?
           AND ? IN (SELECT g.guest_id FROM lounge_guests g JOIN user u ON u.id=g.guest_id
             WHERE g.owner_id=m.owner_id ORDER BY g.added_at DESC,u.username ASC LIMIT 5)
           ON CONFLICT(moment_id,updated_at,guest_id,endpoint) DO NOTHING
           RETURNING endpoint`,
        ).bind(message.updatedAt, guest.id, subscription.endpoint, message.momentId, message.ownerId, now, guest.id).first();
        if (claim) await push.send({ ...subscription, payload });
      } catch (error) {
        if (error instanceof PushRejected && error.retryable) {
          await env.DB.prepare(
            `DELETE FROM moment_push_subscription_deliveries
             WHERE moment_id=? AND updated_at=? AND guest_id=? AND endpoint=?`,
          ).bind(message.momentId, message.updatedAt, guest.id, subscription.endpoint).run();
        }
        // Successful, permanent-rejection and ambiguous attempts remain claimed.
        guestFailed = true;
      }
    }
    if (guestFailed) {
      failed = true;
      continue;
    }
    try {
      // Recheck current subscriptions: one may have been added while sends ran.
      // Completion requires every current device's attempt to be durable in D1.
      const result = await env.DB.prepare(
        `INSERT INTO moment_push_deliveries(moment_id,updated_at,guest_id)
         SELECT m.id,?,? FROM moments m WHERE m.id=? AND m.owner_id=? AND m.expires_at>?
         AND NOT EXISTS (
           SELECT 1 FROM push_subscriptions s WHERE s.user_id=? AND NOT EXISTS (
             SELECT 1 FROM moment_push_subscription_deliveries d
             WHERE d.moment_id=m.id AND d.updated_at=? AND d.guest_id=s.user_id AND d.endpoint=s.endpoint
           )
         ) ON CONFLICT(moment_id,updated_at,guest_id) DO NOTHING`,
      ).bind(message.updatedAt, guest.id, message.momentId, message.ownerId, now, guest.id, message.updatedAt).run();
      if (result.meta.changes === 0) failed = true;
    } catch {
      failed = true;
    }
  }
  if (failed) throw new Error("Moment push delivery failed");
}

const utf8 = new TextEncoder();
function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unbase64url(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}
function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}
async function hkdf(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** RFC 8291 single-record aes128gcm + RFC 8292 VAPID; no Node or web-push dependency. */
export async function sendWebPush(env: Env, request: PushRequest): Promise<void> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT)
    throw new Error("Push is not configured");
  const receiverPublic = unbase64url(request.p256dh);
  const receiver = await crypto.subtle.importKey("raw", receiverPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const sender = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey("raw", sender.publicKey) as ArrayBuffer);
  // Workers' declarations spell this optional property $public; Web Crypto uses public.
  const ecdh = { name: "ECDH", public: receiver };
  const shared = new Uint8Array(await crypto.subtle.deriveBits(ecdh, sender.privateKey, 256));
  const ikm = await hkdf(shared, unbase64url(request.auth), concat(utf8.encode("WebPush: info\0"), receiverPublic, senderPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, salt, utf8.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(ikm, salt, utf8.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce }, key,
    concat(utf8.encode(JSON.stringify(request.payload)), new Uint8Array([2])),
  ));
  const header = new Uint8Array(21);
  header.set(salt);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = senderPublic.length;

  const vapidPublic = unbase64url(env.VAPID_PUBLIC_KEY);
  const signingKey = await crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", x: base64url(vapidPublic.slice(1, 33)),
    y: base64url(vapidPublic.slice(33)), d: env.VAPID_PRIVATE_KEY,
  }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const token = `${base64url(utf8.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })))}.${base64url(utf8.encode(JSON.stringify({
    aud: new URL(request.endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: env.VAPID_SUBJECT,
  })))}`;
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey, utf8.encode(token)));
  const response = await fetch(request.endpoint, {
    method: "POST",
    redirect: "manual",
    headers: {
      Authorization: `vapid t=${token}.${base64url(signature)}, k=${env.VAPID_PUBLIC_KEY}`,
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "aes128gcm",
      TTL: "3600",
    },
    body: concat(header, senderPublic, ciphertext).buffer,
  });
  // A push service's response can contain the endpoint; never include it in errors.
  // Body disposal must not hide the provider's explicit acceptance/rejection.
  await response.body?.cancel().catch(() => {});
  if (!response.ok) throw new PushRejected(response.status === 429 || response.status >= 500);
}
