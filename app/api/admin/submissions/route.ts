import type { NextRequest } from "next/server";
import { isAuthorized, unauthorized } from "@/app/lib/admin-auth";
import { deleteSubmission, getAllSubmissions, setSubmissionHandled } from "@/app/lib/db";

const invalid = () =>
  Response.json({ success: false, message: "invalid request" }, { status: 400 });

export async function GET(request: NextRequest) {
  if (!(await isAuthorized(request))) return unauthorized();
  return Response.json({ success: true, submissions: await getAllSubmissions() });
}

/** { id, handled } - marks an enquiry as handled, or opens it again. */
export async function PATCH(request: NextRequest) {
  if (!(await isAuthorized(request))) return unauthorized();
  const body = await request.json().catch(() => null);
  if (!Number.isInteger(body?.id) || typeof body.handled !== "boolean") return invalid();
  const ok = await setSubmissionHandled(body.id, body.handled);
  return Response.json({ success: ok }, { status: ok ? 200 : 404 });
}

export async function DELETE(request: NextRequest) {
  if (!(await isAuthorized(request))) return unauthorized();
  const body = await request.json().catch(() => null);
  if (!Number.isInteger(body?.id)) return invalid();
  const ok = await deleteSubmission(body.id);
  return Response.json({ success: ok }, { status: ok ? 200 : 500 });
}
