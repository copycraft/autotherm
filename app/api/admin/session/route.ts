import type { NextRequest } from "next/server";
import {
  adminPassword,
  clearedSessionCookie,
  isAuthorized,
  isForeignRequest,
  passwordMatches,
  sessionCookie,
  unauthorized,
} from "@/app/lib/admin-auth";
import { clearLimit, overLimit, visitorIp } from "@/app/lib/rate-limit";

const WINDOW_MS = 5 * 60 * 1000;

const signedIn = async () =>
  Response.json({ success: true }, { headers: { "set-cookie": await sessionCookie() } });

/** Is this device signed in? Each visit restarts the 90 days. */
export async function GET(request: NextRequest) {
  return (await isAuthorized(request)) ? signedIn() : unauthorized();
}

export async function POST(request: NextRequest) {
  if (isForeignRequest(request)) return unauthorized();
  // Per address, and a wider cap in case guesses come from many addresses.
  const key = `login:${visitorIp(request.headers) ?? "local"}`;
  if (overLimit(key, 5, WINDOW_MS) || overLimit("login", 100, WINDOW_MS)) {
    return Response.json({ success: false, message: "too many attempts" }, { status: 429 });
  }
  if (!(await adminPassword())) {
    return Response.json({ success: false, message: "no password set" }, { status: 503 });
  }
  const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
  if (typeof body?.password !== "string" || !(await passwordMatches(body.password))) {
    return unauthorized();
  }
  clearLimit(key);
  return signedIn();
}

export async function DELETE(request: NextRequest) {
  if (isForeignRequest(request)) return unauthorized();
  return Response.json({ success: true }, { headers: { "set-cookie": clearedSessionCookie() } });
}
