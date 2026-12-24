/** Sent when any admin call finds the sign-in gone (expired, or password changed). */
export const SIGNED_OUT_EVENT = "at-admin-signed-out";

/** Calls an admin endpoint; the session cookie goes along by itself. */
export async function adminFetch(path: string, method = "GET", body?: unknown): Promise<Response> {
  const res = await fetch(`/api/admin/${path}`, {
    method,
    cache: "no-store",
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (res.status === 401 && path !== "session") {
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  }
  return res;
}
