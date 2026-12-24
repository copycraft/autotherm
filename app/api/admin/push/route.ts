import type { NextRequest } from "next/server";
import { isAuthorized, unauthorized } from "@/app/lib/admin-auth";
import { deletePushDevice, getPushDevices, savePushDevice } from "@/app/lib/db";
import { parseSubscription, pushPublicKey } from "@/app/lib/web-push";

const invalid = () =>
  Response.json({ success: false, message: "invalid request" }, { status: 400 });

export async function GET(request: NextRequest) {
  if (!(await isAuthorized(request))) return unauthorized();
  const [key, devices] = await Promise.all([pushPublicKey(), getPushDevices()]);
  return Response.json({
    success: true,
    key,
    devices: devices.map(({ endpoint, name, created_at }) => ({ endpoint, name, created_at })),
  });
}

/** { subscription, name } - this device gets notifications from now on. */
export async function POST(request: NextRequest) {
  if (!(await isAuthorized(request))) return unauthorized();
  const body = await request.json().catch(() => null);
  const keys = parseSubscription(body?.subscription);
  if (!keys) return invalid();
  const name = typeof body.name === "string" ? body.name.slice(0, 80) : "";
  const ok = await savePushDevice({ ...keys, name });
  return Response.json({ success: ok }, { status: ok ? 200 : 500 });
}

export async function DELETE(request: NextRequest) {
  if (!(await isAuthorized(request))) return unauthorized();
  const body = await request.json().catch(() => null);
  if (typeof body?.endpoint !== "string") return invalid();
  const ok = await deletePushDevice(body.endpoint);
  return Response.json({ success: ok }, { status: ok ? 200 : 500 });
}
