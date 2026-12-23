import { NextResponse, type NextRequest } from "next/server";
import { isAuthorized, unauthorized } from "@/app/lib/admin-auth";
import { importRows } from "@/app/lib/db";

/** Receives the old Cloudflare D1 rows from scripts/import-d1.mjs. */
export async function POST(request: NextRequest) {
  if (!(await isAuthorized(request))) return unauthorized();
  try {
    const imported = await importRows(await request.json());
    return NextResponse.json({ success: true, imported });
  } catch (err) {
    console.error("[import] failed:", err);
    return NextResponse.json({ success: false, message: "import failed" }, { status: 400 });
  }
}
