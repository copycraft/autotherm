import { adminFetch } from "./api";

/** Browser side of the notifications: this device's sign-up and removal. */

export interface Device {
  endpoint: string;
  name: string;
  created_at: string;
}

export type PushState =
  | { kind: "loading" | "unsupported" | "needs-install" | "denied" | "error" }
  | { kind: "on" | "off"; endpoint: string | null; devices: Device[] };

const supported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches;

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const raw = atob(key.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function deviceName(): string {
  const ua = navigator.userAgent;
  const system = /iPhone/.test(ua)
    ? "iPhone"
    : isIos()
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac/.test(ua)
            ? "Mac"
            : "Eszköz";
  const browser = /Edg/.test(ua)
    ? "Edge"
    : /SamsungBrowser/.test(ua)
      ? "Samsung Internet"
      : /Firefox/.test(ua)
        ? "Firefox"
        : /Chrome/.test(ua)
          ? "Chrome"
          : /Safari/.test(ua)
            ? "Safari"
            : "";
  return [system, browser].filter(Boolean).join(" · ");
}

export function registerWorker(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register("/at-admin-worker.js", {
    scope: "/at-admin",
    updateViaCache: "none",
  });
}

async function serverState(): Promise<{ key: string; devices: Device[] }> {
  const res = await adminFetch("push");
  if (!res.ok) throw new Error(`push ${res.status}`);
  return res.json();
}

async function signUp(subscription: PushSubscription): Promise<void> {
  const res = await adminFetch("push", "POST", {
    subscription: subscription.toJSON(),
    name: deviceName(),
  });
  if (!res.ok) throw new Error(`push ${res.status}`);
}

export async function readPushState(): Promise<PushState> {
  if (!supported()) return { kind: isIos() && !isInstalled() ? "needs-install" : "unsupported" };
  if (Notification.permission === "denied") return { kind: "denied" };
  try {
    const registration = await registerWorker();
    let subscription = await registration.pushManager.getSubscription();
    const { key, devices } = await serverState();
    if (subscription) {
      const current = subscription.options.applicationServerKey;
      const expected = keyBytes(key);
      const sameKey =
        !current || new Uint8Array(current).every((byte, i) => byte === expected[i]);
      const known = devices.some((d) => d.endpoint === subscription!.endpoint);
      if (!sameKey || !known) {
        // The server's key changed, or this device was removed from the list elsewhere.
        await subscription.unsubscribe();
        subscription = null;
      }
    }
    return { kind: subscription ? "on" : "off", endpoint: subscription?.endpoint ?? null, devices };
  } catch (err) {
    console.error("[push]", err);
    return { kind: "error" };
  }
}

/** Must be called straight from a tap: iOS only then shows the permission question. */
export async function enablePush(): Promise<void> {
  if ((await Notification.requestPermission()) !== "granted") return;
  await registerWorker();
  const registration = await navigator.serviceWorker.ready;
  const { key } = await serverState();
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(key),
  });
  await signUp(subscription);
}

export async function sendTestPush(endpoint: string): Promise<boolean> {
  return (await adminFetch("push/test", "POST", { endpoint })).ok;
}

export async function removeDevice(endpoint: string): Promise<void> {
  await adminFetch("push", "DELETE", { endpoint });
}

/** Stops notifications here; also used when signing out. */
export async function disablePush(): Promise<void> {
  if (!supported()) return;
  const registration = await navigator.serviceWorker.getRegistration("/at-admin");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await removeDevice(subscription.endpoint);
  await subscription.unsubscribe();
}
