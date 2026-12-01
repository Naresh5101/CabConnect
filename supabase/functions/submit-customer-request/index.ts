import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeadersForOrigin, isAllowedOrigin } from "../_shared/cors.js";
import { isValidTempleTourRequest } from "../_shared/customerRequestValidation.js";
const allowedTypes = new Set(["cab_booking", "tour_quote", "temple_tour", "cab_attachment"]);
const validMobile = (value: unknown) => typeof value === "string" && /^[6-9]\d{9}$/.test(value);
const validText = (value: unknown, max: number, required = false) => typeof value === "string" && value.length <= max && (!required || value.trim().length > 0);
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isIntegerBetween = (value: unknown, min: number, max: number) => Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const oneLine = (value: unknown) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
const time12h = (value: unknown) => {
  const raw = oneLine(value);
  const match = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return raw;
  const hours = Number(match[1]);
  if (!Number.isFinite(hours) || hours > 23) return raw;
  return `${hours % 12 || 12}:${match[2]} ${hours >= 12 ? "PM" : "AM"}`;
};

function whatsappEnquiryDetails(type: string, data: Record<string, unknown>, requestId: string) {
  const details: string[] = [`Reference: ${requestId}`];
  if (type === "cab_booking") {
    details.push(`Service: ${oneLine(data.service)}`, `Pickup: ${oneLine(data.pickup)}`);
    if (data.destination) details.push(`Destination: ${oneLine(data.destination)}`);
    details.push(`Date/time: ${oneLine(data.travelDate)} ${time12h(data.pickupTime)}`, `Passengers: ${oneLine(data.passengers)}`, `Vehicle: ${oneLine(data.vehicleLabel)}`);
  } else if (type === "tour_quote") {
    details.push(`Tour: ${oneLine(data.destination)}`, `Pickup: ${oneLine(data.pickup)}`, `Date: ${oneLine(data.travelDate)}`,
      `Travellers/days: ${oneLine(data.travellers)}/${oneLine(data.days)}`, `Vehicle: ${oneLine(data.vehicle)}`, `Trip: ${oneLine(data.tripType)}`);
  } else if (type === "temple_tour") {
    const temples = Array.isArray(data.temples)
      ? data.temples.map((temple) => isObject(temple) ? oneLine(temple.name) : "").filter(Boolean).slice(0, 8).join(", ")
      : "";
    details.push(`Start: ${oneLine(data.start)}`, `Date: ${oneLine(data.travelDate)}`, `Days/travellers: ${oneLine(data.days)}/${oneLine(data.travellers)}`,
      `Vehicle: ${isObject(data.vehicle) ? oneLine(data.vehicle.label) : oneLine(data.vehicle)}`, `Temples: ${temples || "See admin console"}`);
  }
  return details.join(" | ").slice(0, 900);
}

async function sendWhatsAppEnquiryAlert(type: string, name: string, mobile: string, data: Record<string, unknown>, requestId: string) {
  // Missing credentials intentionally leaves the existing enquiry flow operational.
  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  const recipient = Deno.env.get("WHATSAPP_ALERT_TO");
  const templateName = Deno.env.get("WHATSAPP_TEMPLATE_NAME");
  const templateLanguage = Deno.env.get("WHATSAPP_TEMPLATE_LANGUAGE");
  const apiVersion = Deno.env.get("WHATSAPP_GRAPH_API_VERSION");
  if (!token || !phoneNumberId || !recipient || !templateName || !templateLanguage || !apiVersion) return "not_configured";

  const normalizedRecipient = recipient.replace(/\D/g, "");
  if (!/^\d{8,15}$/.test(normalizedRecipient) || !/^v\d+\.\d+$/.test(apiVersion)) return "not_configured";

  const typeLabel = ({ cab_booking: "Cab booking", tour_quote: "Tour quote", temple_tour: "Temple tour" } as Record<string, string>)[type];
  if (!typeLabel) return "not_applicable";
  const response = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: normalizedRecipient,
      type: "template",
      template: {
        name: templateName,
        language: { code: templateLanguage },
        components: [{
          type: "body",
          parameters: [
            { type: "text", text: typeLabel },
            { type: "text", text: oneLine(name).slice(0, 120) },
            { type: "text", text: mobile },
            { type: "text", text: requestId },
            { type: "text", text: whatsappEnquiryDetails(type, data, requestId) },
          ],
        }],
      },
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    // Do not log the provider body: it may echo request data or credentials.
    console.error("WhatsApp enquiry alert failed", { status: response.status });
    return "failed";
  }
  return "sent";
}

function validateRequest(type: string, data: Record<string, unknown>) {
  if (type === "cab_booking") {
    const validService = ["daily", "oneway", "roundtrip", "rentals", "airport"].includes(String(data.service));
    return validService && validText(data.pickup, 300, true) && (data.service === "rentals" || validText(data.destination, 300, true))
      && validText(data.travelDate, 10, true) && validText(data.pickupTime, 10, true)
      && isIntegerBetween(data.passengers, 1, 12) && validText(data.vehicleId, 40, true) && validText(data.vehicleLabel, 100, true)
      && validText(data.notes, 2000);
  }
  if (type === "tour_quote") {
    return validText(data.packageId, 100, true) && validText(data.destination, 150, true) && validText(data.pickup, 300, true)
      && validText(data.travelDate, 10, true) && isIntegerBetween(data.travellers, 1, 40) && isIntegerBetween(data.days, 1, 30)
      && validText(data.vehicle, 100, true) && validText(data.tripType, 60, true) && validText(data.notes, 1000);
  }
  if (type === "temple_tour") {
    return isValidTempleTourRequest(data);
  }
  if (type === "cab_attachment") {
    if (!validText(data.ownerName, 120, true) || !validMobile(data.ownerMobile) || !validText(data.city, 100, true)
      || !validText(data.operatingArea, 160) || !Array.isArray(data.vehicles) || data.vehicles.length < 1 || data.vehicles.length > 10) return false;
    return data.vehicles.every((vehicle) => isObject(vehicle) && validText(vehicle.category, 100, true)
      && validText(vehicle.model, 100) && validText(vehicle.registration, 30, true) && validText(vehicle.commercial, 40, true)
      && ["yes", "no"].includes(String(vehicle.driverAssigned)) && validText(vehicle.driverName, 120)
      && validText(vehicle.driverMobile, 10) && validText(vehicle.licence, 40) && validText(vehicle.badge, 40)
      && validText(vehicle.experience, 3) && ["rc", "insurance", "permit", "fitness", "puc"].every((field) => validText(vehicle[field], 300)));
  }
  return false;
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");
  const responseHeaders = corsHeadersForOrigin(origin, Deno.env.get("APP_ORIGIN"));
  if (!isAllowedOrigin(origin, Deno.env.get("APP_ORIGIN"))) {
    return Response.json({ error: "Origin not allowed." }, { status: 403, headers: responseHeaders });
  }
  if (request.method === "OPTIONS") return new Response("ok", { headers: responseHeaders });
  if (request.method !== "POST") return Response.json({ error: "Method not allowed." }, { status: 405, headers: responseHeaders });
  try {
    if (Number(request.headers.get("content-length") || 0) > 32000) throw new Error("Request is too large.");
    const body = await request.json();
    if (!isObject(body) || !allowedTypes.has(String(body.request_type)) || !uuidPattern.test(String(body.submission_id))
      || !validText(body.customer_name, 120, true) || !validMobile(body.mobile) || body.contact_consent !== true
      || !isObject(body.request_data) || JSON.stringify(body.request_data).length > 30000
      || !validateRequest(String(body.request_type), body.request_data)) {
      return Response.json({ error: "Some request details are invalid. Review the form and try again." }, { status: 400, headers: responseHeaders });
    }
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const hashSecret = Deno.env.get("RATE_LIMIT_HASH_SECRET");
    if (!supabaseUrl || !serviceKey || !hashSecret) throw new Error("The request service is not configured.");
    const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${hashSecret}:${ip}`));
    const ipHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const { data: allowed, error: rateError } = await supabase.rpc("consume_driver_application_rate_limit", { p_ip_hash: ipHash });
    if (rateError) throw rateError;
    if (!allowed) return Response.json({ error: "Too many requests from this connection. Please try again later." }, { status: 429, headers: responseHeaders });

    const row = {
      submission_id: body.submission_id,
      request_type: body.request_type,
      customer_name: body.customer_name.trim(),
      mobile: body.mobile,
      request_data: body.request_data,
      contact_consent: true,
    };
    const { data, error } = await supabase.from("customer_requests").insert(row).select("request_id").single();
    if (error?.code === "23505") {
      const { data: existing, error: existingError } = await supabase.from("customer_requests").select("request_id").eq("submission_id", row.submission_id).single();
      if (!existingError && existing) return Response.json({ request_id: existing.request_id }, { status: 200, headers: responseHeaders });
    }
    if (error) throw error;
    let whatsappAlert = "not_applicable";
    if (["cab_booking", "tour_quote", "temple_tour"].includes(String(body.request_type))) {
      try {
        whatsappAlert = await sendWhatsAppEnquiryAlert(String(body.request_type), row.customer_name, row.mobile, body.request_data, data.request_id);
      } catch (error) {
        console.error("WhatsApp enquiry alert request failed", error instanceof Error ? error.name : "UnknownError");
        whatsappAlert = "failed";
      }
    }
    return Response.json({ request_id: data.request_id, whatsapp_alert: whatsappAlert }, { status: 201, headers: responseHeaders });
  } catch (error) {
    console.error("Customer request submission failed", error);
    return Response.json({ error: "We could not save your request right now. Please try again shortly." }, { status: 500, headers: responseHeaders });
  }
});
