import assert from "node:assert/strict";
import test from "node:test";
import { createAttachmentWhatsAppUrl } from "./adminAttachmentWhatsApp.js";

test("creates a saved cab attachment WhatsApp draft with fleet details and quote", () => {
  const url = createAttachmentWhatsAppUrl({
    request: { request_id: "abc12345-0000", customer_name: "Test Fleet", mobile: "9000000000" },
    data: {
      city: "Chennai",
      useMobileForWhatsapp: true,
      vehicles: [
        { category: "Toyota Innova Crysta", registration: "TN 00 AB 1234" },
        { category: "Hyundai Aura", registration: "TN 00 CD 5678" },
      ],
    },
    status: "Quoted",
    quote: 12500,
    customerNote: "Subject to vehicle document review.",
  });

  assert.match(url, /^https:\/\/wa\.me\/919000000000\?/);
  const message = decodeURIComponent(url.split("?text=")[1]);
  assert.match(message, /Reference: ABC12345/);
  assert.match(message, /Enquiry status: Quoted/);
  assert.match(message, /Toyota Innova Crysta · TN 00 AB 1234/);
  assert.match(message, /Hyundai Aura · TN 00 CD 5678/);
  assert.match(message, /Quotation: ₹12,500/);
  assert.match(message, /Subject to vehicle document review\./);
  assert.match(message, /does not itself approve or attach a vehicle/);
});

test("uses a separate WhatsApp number and omits quotes on cancelled requests", () => {
  const url = createAttachmentWhatsAppUrl({
    request: { request_id: "12345678", customer_name: "Test Owner", mobile: "9000000000" },
    data: { ownerWhatsapp: "+91 91111 11111", vehicles: [] },
    status: "Cancelled",
    quote: 4000,
  });

  assert.match(url, /^https:\/\/wa\.me\/919111111111\?/);
  const message = decodeURIComponent(url.split("?text=")[1]);
  assert.match(message, /Enquiry status: Cancelled/);
  assert.doesNotMatch(message, /Quotation:/);
});

test("does not prepare a draft before the enquiry is reviewed or for invalid quotes", () => {
  const request = { request_id: "12345678", customer_name: "Test", mobile: "9000000000" };
  assert.equal(createAttachmentWhatsAppUrl({ request, data: {}, status: "New", quote: null }), "");
  assert.equal(createAttachmentWhatsAppUrl({ request, data: {}, status: "Quoted", quote: Number.NaN }), "");
});
