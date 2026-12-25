// The server keeps a receipt's delivery note and supplier invoice numbers on their own rows at the top of its remarks
// (see receiptRemarks in server/lib/procurement-qty.ts).
export function parseReceiptRemarks(remarks?: string | null): { deliveryNote: string; supplierInvoice: string; remarks: string } {
  const out = { deliveryNote: "", supplierInvoice: "", remarks: "" };
  const rest: string[] = [];
  for (const row of String(remarks || "").split("\n")) {
    const m = !rest.length && /^(Delivery note|Supplier invoice): (.+)$/.exec(row);
    if (!m) rest.push(row);
    else if (m[1] === "Delivery note") out.deliveryNote = m[2].trim();
    else out.supplierInvoice = m[2].trim();
  }
  out.remarks = rest.join("\n").trim();
  return out;
}
