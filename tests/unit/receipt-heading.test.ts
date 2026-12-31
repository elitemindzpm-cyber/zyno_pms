import { test } from "node:test";
import assert from "node:assert/strict";
import { savedAcknowledgement } from "../../src/lib/receipt-heading";

test("former built-in receipt headings in saved settings are dropped, other settings stay", () => {
  const saved = {
    documentTitle: "PAYMENT & TOKEN ACKNOWLEDGEMENT RECEIPT",
    documentSubtitle: "Official Transaction & Security Booking Acknowledgment",
    bannerHeight: 90,
  };
  assert.deepEqual(savedAcknowledgement(saved), { bannerHeight: 90 });
});

test("a heading the organisation typed itself is kept", () => {
  assert.deepEqual(savedAcknowledgement({ documentTitle: "CHEQUE RECEIPT" }), {
    documentTitle: "CHEQUE RECEIPT",
  });
  assert.deepEqual(savedAcknowledgement(undefined), {});
});
