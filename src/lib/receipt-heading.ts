import type { SubmoduleDocBranding } from "@/lib/document-branding";

/** Former built-in receipt headings. Saving Branding stores every field, so these can sit in saved settings unedited. */
const FORMER_ACKNOWLEDGEMENT_HEADINGS: Partial<Record<keyof SubmoduleDocBranding, string[]>> = {
  documentTitle: ["PAYMENT & TOKEN ACKNOWLEDGEMENT RECEIPT"],
  documentSubtitle: ["Official Transaction & Security Booking Acknowledgment"],
  documentTitleAr: ["إيصال إقرار واستلام دفعة الحجز"],
  documentSubtitleAr: ["إقرار رسمي باستلام عربون حجز الوحدة العقارية"],
};

/** Saved receipt settings without the former built-in headings, so the current ones apply. Own wording is kept. */
export function savedAcknowledgement(saved: Partial<SubmoduleDocBranding> | undefined): Partial<SubmoduleDocBranding> {
  return Object.fromEntries(
    Object.entries(saved || {}).filter(([key, value]) =>
      !FORMER_ACKNOWLEDGEMENT_HEADINGS[key as keyof SubmoduleDocBranding]?.includes(String(value).trim())),
  ) as Partial<SubmoduleDocBranding>;
}
