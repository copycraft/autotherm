/** Which of the four sites an enquiry came from, by the form's `page` value. */
export function enquirySite(page: string | null): string {
  if (page?.startsWith("ehutoauto")) return "eHűtőautó";
  if (page?.startsWith("halottszallito")) return "Halottszállító";
  if (page?.startsWith("pharmacontrol")) return "Pharmacontrol";
  return "Autotherm";
}
