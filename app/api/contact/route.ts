import { NextResponse, type NextRequest } from "next/server";
import { receiveEnquiry } from "@/app/lib/enquiries";

/**
 * POST /api/contact - JSON contact endpoint.
 * The public forms use Server Actions; this route remains for programmatic
 * clients and backwards compatibility.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const text = (key: string) => (typeof body[key] === "string" ? body[key].trim() : "");

    const name = text("name");
    const email = text("email");
    const message = text("message");
    if (!name || !email || !message) {
      return NextResponse.json(
        { success: false, message: "name, email and message are required" },
        { status: 400 },
      );
    }

    const received = await receiveEnquiry({
      name,
      email,
      phone: text("phone"),
      message,
      page: text("page"),
      lang: text("lang"),
    });
    if (!received) {
      return NextResponse.json({ success: false, message: "delivery failed" }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[api/contact] failed:", err);
    return NextResponse.json({ success: false, message: "invalid request" }, { status: 400 });
  }
}
