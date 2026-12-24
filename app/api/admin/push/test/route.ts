import type { NextRequest } from "next/server";
import { isAuthorized, unauthorized } from "@/app/lib/admin-auth";
import { countOpenSubmissions } from "@/app/lib/db";
import { sendPush } from "@/app/lib/web-push";

/** { endpoint } - a trial notification to that one device. */
export async function POST(request: NextRequest) {
  if (!(await isAuthorized(request))) return unauthorized();
  const body = await request.json().catch(() => null);
  if (typeof body?.endpoint !== "string") {
    return Response.json({ success: false, message: "invalid request" }, { status: 400 });
  }
  const sent = await sendPush(
    {
      title: "Próbaértesítés",
      body: "Működik: így szólunk, ha új ajánlatkérés érkezik.",
      url: "/at-admin",
      tag: "test",
      badge: await countOpenSubmissions(),
    },
    body.endpoint,
  );
  return Response.json({ success: sent > 0 }, { status: sent > 0 ? 200 : 502 });
}
