import { getRequestVehicles, pickRequestValue } from "./adminRequestPresentation.js";

const money = (amount) => new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
}).format(amount);

export function createAttachmentWhatsAppUrl({ request, data, status, quote, customerNote = "" }) {
  const phoneValue = pickRequestValue(data, "ownerWhatsapp", "owner_whatsapp", "whatsapp")
    || pickRequestValue(data.owner || data.contact || {}, "whatsapp", "mobile", "phone")
    || request.mobile;
  const digits = String(phoneValue || "").replace(/\D/g, "");
  if (!digits || status === "New" || (quote !== null && (!Number.isFinite(quote) || quote < 0))) return "";

  const phone = digits.length === 10 ? `91${digits}` : digits;
  const owner = String(request.customer_name || pickRequestValue(data, "ownerName", "owner_name", "name") || "there").trim();
  const reference = String(request.request_id || "").slice(0, 8).toUpperCase();
  const vehicles = getRequestVehicles(data).map((vehicle) => {
    const model = pickRequestValue(vehicle, "model") && pickRequestValue(vehicle, "category") === "Other"
      ? pickRequestValue(vehicle, "model")
      : pickRequestValue(vehicle, "category", "type", "model", "vehicleModel", "vehicle_model");
    const registration = pickRequestValue(vehicle, "registration", "registrationNumber", "registration_number", "vehicleNumber", "vehicle_number");
    return [model, registration].filter(Boolean).join(" · ");
  }).filter(Boolean);
  const includeQuote = quote !== null && !["Cancelled", "Rejected", "Completed"].includes(status);
  const lines = [
    `Hello ${owner || "there"},`,
    "",
    "An update on your CabConnect cab attachment enquiry:",
    `Reference: ${reference}`,
    `Enquiry status: ${status}`,
    `Location: ${pickRequestValue(data, "city", "ownerCity", "owner_city") || "Not recorded"}`,
    ...(vehicles.length ? [`Vehicle${vehicles.length === 1 ? "" : "s"}: ${vehicles.join(", ")}`] : []),
    ...(includeQuote ? [`Quotation: ${money(quote)}`] : []),
    ...(customerNote.trim() ? ["", customerNote.trim()] : []),
    "",
    "Our team will confirm any next steps with you. This enquiry does not itself approve or attach a vehicle.",
  ];
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join("\n"))}`;
}
