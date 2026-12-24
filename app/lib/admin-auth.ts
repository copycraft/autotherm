import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { getOrCreateSecret, getSetting } from "./db";

/**
 * Admin login: one password and a signed cookie that keeps the device signed in.
 *
 * The password is the `admin_password` setting, else the ADMIN_PASSWORD env
 * var. With neither set, production refuses every login (a fresh server starts
 * with an empty database); only local development accepts "admin".
 *
 * The signing key includes the password, so changing it signs every device out.
 */

const COOKIE = "at_admin";
const MAX_AGE_S = 90 * 24 * 60 * 60;

export async function adminPassword(): Promise<string> {
  return (
    (await getSetting("admin_password")) ||
    process.env.ADMIN_PASSWORD ||
    (process.env.NODE_ENV === "production" ? "" : "admin")
  );
}

function equal(a: string, b: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export async function passwordMatches(input: string): Promise<boolean> {
  const expected = await adminPassword();
  return expected !== "" && equal(input, expected);
}

async function sign(expires: string, password: string): Promise<string> {
  const secret = await getOrCreateSecret("admin_session_secret", () =>
    randomBytes(32).toString("base64url"),
  );
  return createHmac("sha256", `${secret}:${password}`).update(expires).digest("base64url");
}

function cookie(value: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

export async function sessionCookie(): Promise<string> {
  const expires = String(Math.floor(Date.now() / 1000) + MAX_AGE_S);
  return cookie(`${expires}.${await sign(expires, await adminPassword())}`, MAX_AGE_S);
}

export const clearedSessionCookie = () => cookie("", 0);

/** Browsers send this header; anything but our own pages may only read. */
export function isForeignRequest(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  return request.method !== "GET" && site !== null && site !== "same-origin";
}

export async function isAuthorized(request: NextRequest): Promise<boolean> {
  try {
    if (isForeignRequest(request)) return false;
    const [expires, signature] = (request.cookies.get(COOKIE)?.value ?? "").split(".");
    if (!expires || !signature || !(Number(expires) > Date.now() / 1000)) return false;
    const password = await adminPassword();
    if (!password) return false;
    return equal(signature, await sign(expires, password));
  } catch (err) {
    console.error("[admin-auth] failed:", err);
    return false;
  }
}

export function unauthorized(): Response {
  return Response.json({ success: false, message: "unauthorized" }, { status: 401 });
}
