import "server-only";
import { deletePushDevice, getOrCreateSecret, getPushDevices, type PushDevice } from "./db";

/**
 * Web Push to the admin's own devices, without a package or outside service.
 *
 *   VAPID (RFC 8292): the server identifies itself to the browser's push service
 *   (Apple, Google, Mozilla) with a signed token. The key pair is created on
 *   first use and stays in the database.
 *   Encryption (RFC 8291, aes128gcm): only the subscribed device can read it.
 */

const SUBJECT = "mailto:autotherm@autotherm.hu";
const TTL_S = 2 * 24 * 60 * 60;

type Bytes = Uint8Array<ArrayBuffer>;
type Keys = Pick<PushDevice, "endpoint" | "p256dh" | "auth">;

export interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
  /** Number on the app icon: enquiries still open. */
  badge?: number;
}

const encoder = new TextEncoder();
const bytes = (s: string): Bytes => encoder.encode(s) as Bytes;
const toB64 = (b: Bytes | ArrayBuffer) => Buffer.from(b as Bytes).toString("base64url");
const fromB64 = (s: string): Bytes => new Uint8Array(Buffer.from(s, "base64url"));

function concat(...parts: Bytes[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/* ----------------------------------- VAPID ----------------------------------- */

interface Vapid {
  privateKey: JsonWebKey;
  publicKey: string;
}

async function vapid(): Promise<Vapid> {
  const stored = await getOrCreateSecret("push_vapid", async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);
    return JSON.stringify({
      privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey),
      publicKey: toB64(await crypto.subtle.exportKey("raw", pair.publicKey)),
    });
  });
  return JSON.parse(stored) as Vapid;
}

export async function pushPublicKey(): Promise<string> {
  return (await vapid()).publicKey;
}

async function authorization(keys: Vapid, endpoint: string): Promise<string> {
  const header = toB64(bytes(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = toB64(
    bytes(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
        sub: SUBJECT,
      }),
    ),
  );
  const key = await crypto.subtle.importKey(
    "jwk",
    keys.privateKey,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    bytes(`${header}.${claims}`),
  );
  return `vapid t=${header}.${claims}.${toB64(signature)}, k=${keys.publicKey}`;
}

/* --------------------------------- Encryption -------------------------------- */

async function hkdf(salt: Bytes, input: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", input, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8),
  );
}

async function encrypt(device: Keys, plain: Bytes): Promise<Bytes> {
  const devicePublic = fromB64(device.p256dh);
  const local = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  const localPublic = new Uint8Array(await crypto.subtle.exportKey("raw", local.publicKey));
  const deviceKey = await crypto.subtle.importKey(
    "raw",
    devicePublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: deviceKey }, local.privateKey, 256),
  );

  const input = await hkdf(
    fromB64(device.auth),
    shared,
    concat(bytes("WebPush: info\0"), devicePublic, localPublic),
    32,
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const contentKey = await hkdf(salt, input, bytes("Content-Encoding: aes128gcm\0"), 16);
  const iv = await hkdf(salt, input, bytes("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  // One record: the content followed by 0x02, the last-record marker.
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, concat(plain, new Uint8Array([2]))),
  );

  const header = new Uint8Array(16 + 4 + 1);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = localPublic.length;
  return concat(header, localPublic, sealed);
}

/* ----------------------------------- Sending ---------------------------------- */

type Outcome = "sent" | "gone" | "failed";

async function send(keys: Vapid, device: Keys, message: PushMessage): Promise<Outcome> {
  const host = new URL(device.endpoint).host;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(device.endpoint, {
        method: "POST",
        headers: {
          authorization: await authorization(keys, device.endpoint),
          "content-encoding": "aes128gcm",
          "content-type": "application/octet-stream",
          ttl: String(TTL_S),
          urgency: "high",
        },
        body: await encrypt(device, bytes(JSON.stringify(message))),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return "sent";
      if (res.status === 404 || res.status === 410) return "gone";
      console.error("[push]", host, res.status, (await res.text()).slice(0, 200));
      if (res.status < 500) return "failed";
    } catch (err) {
      console.error("[push]", host, err);
    }
  }
  return "failed";
}

/** Sends to every signed-up device, or only `endpoint`. Forgets devices that are gone. */
export async function sendPush(message: PushMessage, endpoint?: string): Promise<number> {
  const devices = (await getPushDevices()).filter((d) => !endpoint || d.endpoint === endpoint);
  if (devices.length === 0) return 0;
  const keys = await vapid();
  const outcomes = await Promise.all(devices.map((d) => send(keys, d, message)));
  await Promise.all(
    devices.filter((_, i) => outcomes[i] === "gone").map((d) => deletePushDevice(d.endpoint)),
  );
  return outcomes.filter((o) => o === "sent").length;
}

/** Checks a browser's PushSubscription JSON. */
export function parseSubscription(value: unknown): Keys | null {
  try {
    const { endpoint, keys } = value as {
      endpoint: string;
      keys: { p256dh: string; auth: string };
    };
    if (endpoint.length > 1000 || new URL(endpoint).protocol !== "https:") return null;
    if (fromB64(keys.p256dh).length !== 65 || fromB64(keys.auth).length !== 16) return null;
    return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
  } catch {
    return null;
  }
}
