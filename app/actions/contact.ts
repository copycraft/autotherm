"use server";

import type { ContactFormState } from "@/app/lib/contact-state";
import { recordLead } from "@/app/lib/leads";
import { receiveEnquiry } from "@/app/lib/enquiries";

/**
 * Contact / quotation Server Action.
 * Consumed by useActionState - forms function natively without JavaScript
 * (progressive enhancement), and get optimistic pending UI with it.
 */

function asText(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function submitContact(
  _prev: ContactFormState,
  formData: FormData,
): Promise<ContactFormState> {
  try {
    // Honeypot - bots fill every field; humans never see this one.
    if (asText(formData.get("company_website")) !== "") {
      return { status: "success" };
    }

    const name = asText(formData.get("name"));
    const email = asText(formData.get("email"));
    const phone = asText(formData.get("phone"));
    const message = asText(formData.get("message"));
    const vehicle = asText(formData.get("vehicle"));
    const tempRange = asText(formData.get("tempRange"));
    const configuration = asText(formData.get("configuration"));
    const page = asText(formData.get("page"));
    const lang = asText(formData.get("lang"));

    const invalid: string[] = [];
    if (name.length < 2) invalid.push("name");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) invalid.push("email");
    if (message.length < 2 && configuration.length === 0) invalid.push("message");
    if (invalid.length > 0) return { status: "error", invalid };

    const parts: string[] = [];
    if (message) parts.push(message);
    if (vehicle) parts.push(`Jármű: ${vehicle}`);
    if (tempRange) parts.push(`Hőmérséklet: ${tempRange}`);
    if (configuration) parts.push(`Konfiguráció:\n${configuration}`);
    // Traffic source, only present when the visitor accepted cookies.
    const attribution = asText(formData.get("attribution")).slice(0, 600);
    if (attribution) parts.push(`--\n${attribution}`);
    const fullMessage = parts.join("\n\n");

    const formType = asText(formData.get("form_type"));
    const received = await receiveEnquiry({
      name,
      email,
      phone,
      message: fullMessage,
      page,
      lang,
      quotation: formType === "quotation",
    });
    if (!received) return { status: "error" };

    await recordLead({
      attributionJson: asText(formData.get("attribution_json")),
      formType,
      lang,
    });
    return { status: "success" };
  } catch (err) {
    console.error("[action] submitContact failed:", err);
    return { status: "error" };
  }
}
