import "server-only";
import { headers } from "next/headers";
import { after } from "next/server";
import { countOpenSubmissions, insertSubmission } from "./db";
import { escapeHtml, sendNotificationEmail } from "./email";
import { enquirySite } from "./enquiry-site";
import { sendOrder } from "./orders-api";
import { overLimit, visitorIp } from "./rate-limit";
import { sendPush } from "./web-push";

export interface Enquiry {
  name: string;
  email: string;
  phone?: string | null;
  message: string;
  page?: string | null;
  lang?: string | null;
  quotation?: boolean;
}

/**
 * Takes in one enquiry from any of the sites. It is saved in the admin inbox
 * first; the push, the e-mail and the external order API follow after the
 * visitor has their answer, so none of them can lose it or slow it down.
 */
export async function receiveEnquiry(input: Enquiry): Promise<boolean> {
  const ip = visitorIp(await headers());
  if (ip && overLimit(`enquiry:${ip}`, 10, 10 * 60 * 1000)) {
    console.warn("[enquiries] too many from one address, refused");
    return false;
  }

  const enquiry = {
    name: input.name.slice(0, 200),
    email: input.email.slice(0, 200),
    phone: input.phone?.slice(0, 60) || null,
    message: input.message.slice(0, 10_000),
    page: input.page?.slice(0, 300) || null,
    lang: input.lang?.slice(0, 10) || null,
  };

  const forward = () => Promise.all([sendEmail(enquiry), sendOrder(enquiry)]);

  const id = await insertSubmission(enquiry);
  // Not saved: only a delivered e-mail or order counts as received.
  if (id === null) return (await forward()).some(Boolean);

  after(async () => {
    // The push carries no personal data: it shows on the lock screen.
    const push = async () =>
      sendPush({
        title: `${input.quotation ? "Új ajánlatkérés" : "Új üzenet"}: ${enquirySite(enquiry.page)}`,
        body: "Koppints a megnyitáshoz.",
        url: `/at-admin?enquiry=${id}`,
        tag: `enquiry-${id}`,
        badge: await countOpenSubmissions(),
      });
    const results = await Promise.allSettled([push(), forward()]);
    for (const r of results) {
      if (r.status === "rejected") console.error("[enquiries] notify failed:", r.reason);
    }
  });
  return true;
}

function sendEmail(e: Required<Omit<Enquiry, "quotation">>): Promise<boolean> {
  return sendNotificationEmail({
    subject: `Autotherm web enquiry - ${e.name}`,
    replyTo: { email: e.email, name: e.name },
    html: `
      <h2>New enquiry from ${escapeHtml(enquirySite(e.page ?? null))}</h2>
      <p><strong>Name:</strong> ${escapeHtml(e.name)}</p>
      <p><strong>Email:</strong> ${escapeHtml(e.email)}</p>
      <p><strong>Phone:</strong> ${escapeHtml(e.phone ?? "-")}</p>
      <p><strong>Page:</strong> ${escapeHtml(e.page ?? "-")} (${escapeHtml(e.lang ?? "-")})</p>
      <p><strong>Message:</strong></p>
      <p>${escapeHtml(e.message).replaceAll("\n", "<br/>")}</p>
    `,
  });
}
