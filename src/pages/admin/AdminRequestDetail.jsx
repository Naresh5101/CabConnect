import { useEffect, useState } from "react";
import { fetchQuoteAuditHistory } from "../../services/farePricingService";
import { asRequestObject, flattenRequestDetails, getRequestVehicles, normalizeRequestData, pickRequestValue } from "./adminRequestPresentation.js";
import { createAttachmentWhatsAppUrl } from "./adminAttachmentWhatsApp.js";
import { formatTime12h } from "../../utils/timeFormat.js";

const money = (value) => Number.isFinite(Number(value)) ? new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(value)) : "—";
const asObject = asRequestObject;
const pick = pickRequestValue;
const readable = (value) => Array.isArray(value) ? value.map((item) => item && typeof item === "object" ? pick(asObject(item), "name", "label", "title") || JSON.stringify(item) : item).join(", ") : typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);
const attachmentDocumentLabels = [["rc", "RC"], ["insurance", "Insurance"], ["permit", "Commercial permit"], ["fitness", "Fitness certificate"], ["puc", "Pollution certificate"]];
const QUOTE_BREAKDOWN_MARKER = /\n?<!--cabconnect-quote-breakdown:([^>]+)-->/;
const QUOTE_AMOUNT_KEYS = ["baseFare", "tolls", "driverAllowance", "interstatePermit"];
const REQUEST_STATUSES = ["New", "Reviewing", "Quoted", "Contacted", "On hold", "Approved", "Cancelled", "Completed", "Confirmed", "Rejected"];

function statusGuidance(status) {
  if (status === "Approved" || status === "Confirmed") return { title: "Ready to confirm", message: "Save this status, then open the confirmation in WhatsApp and send it to the customer.", action: "Open confirmation in WhatsApp ↗", tone: "approved" };
  if (status === "On hold") return { title: "Customer update: on hold", message: "Save this status to prepare a WhatsApp update explaining the booking is on hold.", action: "Open hold update in WhatsApp ↗", tone: "hold" };
  if (status === "Cancelled") return { title: "Customer update: cancelled", message: "Save this status to prepare a WhatsApp cancellation message.", action: "Open cancellation in WhatsApp ↗", tone: "cancelled" };
  if (status === "Completed") return { title: "Trip completed", message: "Save this status to prepare a thank-you message with the booking reference.", action: "Open completion message in WhatsApp ↗", tone: "completed" };
  if (status === "Rejected") return { title: "Request declined", message: "This older status does not create a customer message. Choose Cancelled to prepare a cancellation update.", action: "", tone: "cancelled" };
  return { title: "Quote message", message: "Save the final quote to prepare the WhatsApp message for the customer.", action: "Open quote in WhatsApp ↗", tone: "quote" };
}

function initialQuoteBreakdown(request, estimate) {
  const storedNotes = String(request.quote_notes || "");
  const marker = storedNotes.match(QUOTE_BREAKDOWN_MARKER);
  if (marker) {
    try {
      const saved = JSON.parse(decodeURIComponent(marker[1]));
      if (QUOTE_AMOUNT_KEYS.every((key) => Number.isFinite(Number(saved[key])))) {
        return { ...Object.fromEntries(QUOTE_AMOUNT_KEYS.map((key) => [key, Number(saved[key])])), vehicleDetails: String(saved.vehicleDetails || "") };
      }
    } catch { /* Fall back to the saved total or estimate if an older marker is malformed. */ }
  }
  if (request.quoted_amount != null) return { baseFare: Number(request.quoted_amount), tolls: 0, driverAllowance: 0, interstatePermit: 0, vehicleDetails: "" };
  const total = Number(estimate.total) || 0;
  const tolls = Number(estimate.tolls) || 0;
  const driverAllowance = Number(estimate.driverAllowance) || 0;
  return { baseFare: Math.max(0, total - tolls - driverAllowance), tolls, driverAllowance, interstatePermit: 0, vehicleDetails: "" };
}

function customerNoteFromStored(value) {
  return String(value || "").replace(QUOTE_BREAKDOWN_MARKER, "").trim();
}

function quoteNotesWithBreakdown(note, breakdown) {
  const marker = `<!--cabconnect-quote-breakdown:${encodeURIComponent(JSON.stringify(breakdown))}-->`;
  return `${String(note || "").trim()}\n\n${marker}`.trim();
}

function createQuoteWhatsAppUrl(request, data, breakdown, total, customerNote, status) {
  const digits = String(request.mobile || "").replace(/\D/g, "");
  if (!digits || !Number.isFinite(total)) return "";
  const phone = digits.length === 10 ? `91${digits}` : digits;
  const amount = (value) => money(Number(value) || 0);
  const estimate = asObject(pick(data, "estimatedFare", "estimate", "fare"));
  const service = pick(data, "serviceName", "service_name", "service", "requestType")
    || (request.request_type === "temple_tour" ? "Temple tour" : request.request_type === "tour_quote" ? "Tour package" : "CabConnect ride");
  const vehicle = pick(data, "vehicleLabel", "vehicle_label", "vehicleCategory", "vehicle_category", "vehicle", "vehicleId", "vehicle_id") || "As requested";
  const temples = Array.isArray(data.temples)
    ? data.temples.map((temple) => typeof temple === "string" ? temple : pick(asObject(temple), "name", "title")).filter(Boolean)
    : [];
  const approved = status === "Approved" || status === "Confirmed";
  const onHold = status === "On hold";
  const cancelled = status === "Cancelled";
  const completed = status === "Completed";
  const includeFare = !onHold && !cancelled && !completed;
  const customerName = String(request.customer_name || "").trim() || "there";
  const bookingReference = String(request.request_id || "").slice(0, 8).toUpperCase();
  const rentalPackage = pick(data, "rentalPackage", "rental_package") || (pick(data, "hours") ? `${pick(data, "hours")} hours${pick(data, "includedKm", "included_km") ? ` · ${pick(data, "includedKm", "included_km")} km` : ""}` : "");
  const roadDistanceKm = pick(estimate, "roadDistanceKm", "distanceKm", "routeDistanceKm") ?? pick(data, "routeDistanceKm", "route_distance_km");
  const billedDistanceKm = pick(estimate, "billedDistanceKm", "billed_distance_km");
  const tripType = pick(data, "tripType", "trip_type");
  const isCabBooking = request.request_type === "cab_booking";
  const lines = [
    approved
      ? `Hello ${customerName}, thank you for approving your CabConnect quotation. Your booking is confirmed.`
      : onHold
        ? `Hello ${customerName}, a quick update from CabConnect: your booking is on hold while we review availability. We’ll update you as soon as we can.`
        : cancelled
          ? `Hello ${customerName}, your CabConnect booking has been cancelled. Reply here if you need help or would like us to check another date.`
          : completed
            ? `Hello ${customerName}, thank you for travelling with CabConnect. Your booking is marked complete.`
            : `Hello ${customerName}, your CabConnect quotation is ready.`,
    "",
    `Booking reference: ${bookingReference}`,
    `Service: ${service}`,
    `Pickup: ${pick(data, "pickup", "startingLocation", "start") || "—"}`,
    ...(pick(data, "destination", "dropoff") ? [`Destination: ${pick(data, "destination", "dropoff")}`] : []),
    ...(temples.length ? [`Temples: ${temples.join(" → ")}`] : []),
    `Travel date: ${pick(data, "travelDate", "pickupDate", "date") || "—"}${pick(data, "pickupTime", "time") ? ` at ${formatTime12h(pick(data, "pickupTime", "time"))}` : ""}`,
    ...(pick(data, "returnDate", "returnTravelDate") ? [`Return date: ${pick(data, "returnDate", "returnTravelDate")}`] : []),
    ...(tripType ? [`Trip type: ${tripType}`] : []),
    `Vehicle: ${breakdown.vehicleDetails.trim() || `${vehicle}${pick(data, "passengers") ? ` · ${pick(data, "passengers")} passengers` : ""}`}`,
    ...(rentalPackage ? [`Rental package: ${rentalPackage}`] : []),
    ...(pick(data, "tripDays", "trip_days", "days") ? [`Trip duration: ${pick(data, "tripDays", "trip_days", "days")} day(s)`] : []),
    ...(roadDistanceKm != null ? [`Estimated road distance: ${Number(roadDistanceKm).toLocaleString("en-IN")} km`] : []),
    ...(billedDistanceKm != null && Number(billedDistanceKm) !== Number(roadDistanceKm) ? [`Billable distance: ${Number(billedDistanceKm).toLocaleString("en-IN")} km`] : []),
    ...(includeFare ? [
      "",
      "Fare breakdown:",
      ...(isCabBooking ? [
        `Base fare: ${amount(breakdown.baseFare)}`,
        ...(Number(breakdown.tolls) > 0 ? [`FASTag tolls: ${amount(breakdown.tolls)}`] : []),
        ...(Number(breakdown.driverAllowance) > 0 ? [`Driver allowance: ${amount(breakdown.driverAllowance)}`] : []),
        ...(Number(breakdown.interstatePermit) > 0 ? [`Interstate permits: ${amount(breakdown.interstatePermit)}`] : []),
      ] : [
        ...(pick(estimate, "distanceCharge", "distance_charge") != null ? [`Distance fare: ${amount(Number(pick(estimate, "distanceCharge", "distance_charge")))}`] : []),
        ...(pick(estimate, "driverAllowance", "driver_allowance") > 0 ? [`Driver allowance: ${amount(Number(pick(estimate, "driverAllowance", "driver_allowance")))}`] : []),
        ...(pick(estimate, "tolls", "tollAmount", "toll_amount") > 0 ? [`Estimated FASTag tolls: ${amount(Number(pick(estimate, "tolls", "tollAmount", "toll_amount")))}`] : []),
      ]),
      `Final quotation: ${amount(total)}`,
      ...(customerNote.trim() ? ["", customerNote.trim()] : []),
    ] : []),
    ...(approved ? ["", "Please keep this booking reference for your trip. Our team will contact you before pickup if any details need to be confirmed."] : []),
    ...(onHold ? ["", "We’ll contact you again once availability is checked. Thank you for your patience."] : []),
    ...(completed ? ["", "We appreciate your business and hope to welcome you again."] : []),
    ...(!approved && !onHold && !cancelled && !completed ? ["", "Please reply if you would like to proceed. The booking is confirmed only after our team confirms availability."] : []),
  ];
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join("\n"))}`;
}

function isAssigned(value) {
  return value === true || ["yes", "true", "assigned"].includes(String(value || "").toLowerCase());
}

function DetailGrid({ rows }) {
  const present = rows.filter(([, value]) => value !== undefined && value !== null && value !== "");
  if (!present.length) return <p className="admin-detail-empty">No recorded details in this section.</p>;
  return <div className="admin-detail-grid">{present.map(([label, value]) => <div className="admin-detail-item" key={label}><span>{label}</span><strong>{readable(value)}</strong></div>)}</div>;
}

function dateTime(value) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default function AdminRequestDetail({ request, onClose, onSave, onDelete }) {
  const rawData = asObject(request.request_data);
  const data = normalizeRequestData(rawData);
  const isAttachment = request.request_type === "cab_attachment";
  const isCabBooking = request.request_type === "cab_booking";
  const vehicles = getRequestVehicles(data);
  const estimate = asObject(pick(data, "estimatedFare", "estimate", "fare"));
  const [breakdown, setBreakdown] = useState(() => initialQuoteBreakdown(request, estimate));
  const [status, setStatus] = useState(request.status);
  const [quote, setQuote] = useState(request.quoted_amount == null ? "" : String(request.quoted_amount));
  const [quoteNotes, setQuoteNotes] = useState(() => customerNoteFromStored(request.quote_notes));
  const [adminNotes, setAdminNotes] = useState(request.admin_notes || "");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");

  useEffect(() => {
    if (isAttachment) return undefined;
    let active = true;
    fetchQuoteAuditHistory(request.request_id).then((rows) => { if (active) setHistory(rows); }).catch((cause) => { if (active) setHistoryError(cause.message || "Quote history is unavailable."); });
    return () => { active = false; };
  }, [isAttachment, request.request_id, request.updated_at]);

  const numericQuote = isCabBooking
    ? Math.round(QUOTE_AMOUNT_KEYS.reduce((sum, key) => sum + (Number(breakdown[key]) || 0), 0) * 100) / 100
    : quote === "" ? null : Number(quote);
  const quoteInvalid = isCabBooking
    ? QUOTE_AMOUNT_KEYS.some((key) => breakdown[key] === "" || !Number.isFinite(Number(breakdown[key])) || Number(breakdown[key]) < 0 || Number(breakdown[key]) > 9999999999.99) || numericQuote <= 0 || numericQuote > 9999999999.99
    : quote !== "" && (!Number.isFinite(numericQuote) || numericQuote < 0 || numericQuote > 9999999999.99);
  const previousQuote = request.quoted_amount == null ? null : Number(request.quoted_amount);
  const difference = numericQuote === null || quoteInvalid ? null : numericQuote - (previousQuote ?? 0);
  const storedQuoteNotes = isCabBooking ? quoteNotesWithBreakdown(quoteNotes, breakdown) : quoteNotes;
  const bookingStatus = statusGuidance(status);
  const isStatusMessage = ["On hold", "Cancelled", "Completed"].includes(status);
  const hasChanges = status !== request.status || adminNotes !== (request.admin_notes || "")
    || (!isCabBooking && (numericQuote !== previousQuote || storedQuoteNotes !== (request.quote_notes || "")));
  const whatsappDraftUrl = !hasChanges
    ? isAttachment
      ? createAttachmentWhatsAppUrl({ request, data, status, quote: numericQuote, customerNote: quoteNotes })
      : status !== "Rejected" && (isStatusMessage || (!quoteInvalid && numericQuote !== null))
        ? createQuoteWhatsAppUrl(request, data, breakdown, numericQuote, quoteNotes, status)
        : ""
    : "";
  const owner = asObject(pick(data, "owner", "contact"));

  const customerRows = [
    ["Booking reference", String(request.request_id || "").slice(0, 8).toUpperCase()], ["Email", pick(data, "email", "customerEmail")],
    ["Created", dateTime(request.created_at)],
    ["Contact consent", request.contact_consent ? "Granted" : "Not recorded"],
  ];
  const attachmentOwnerRows = [
    ["Owner", pick(data, "ownerName", "owner_name", "name") || pick(owner, "name", "fullName", "full_name") || request.customer_name],
    ["Mobile", pick(data, "ownerMobile", "owner_mobile", "mobile") || pick(owner, "mobile", "phone") || request.mobile],
    ["Enquiry reference", request.request_id],
    ["Submitted", dateTime(request.created_at)],
    ["WhatsApp", pick(data, "ownerWhatsapp", "owner_whatsapp", "whatsapp") || pick(owner, "whatsapp", "mobile") || request.mobile],
    ["Email", pick(data, "ownerEmail", "owner_email", "email") || pick(owner, "email")],
    ["City", pick(data, "city", "ownerCity", "owner_city") || pick(owner, "city", "location")],
    ["Operating area", pick(data, "operatingArea", "operating_area", "cityArea", "city_area") || pick(owner, "operatingArea", "operating_area")],
    ["Owner type", pick(data, "ownerType", "owner_type", "fleetType", "fleet_type") || pick(owner, "type")],
    ["WhatsApp uses mobile", pick(data, "useMobileForWhatsapp", "use_mobile_for_whatsapp") === undefined ? undefined : pick(data, "useMobileForWhatsapp", "use_mobile_for_whatsapp") ? "Yes" : "No"],
    ["Contact consent", request.contact_consent ? "Granted" : "Not recorded"],
  ];
  const ownerExtraRows = flattenRequestDetails(data, new Set([
    "ownername", "owner_name", "ownermobile", "owner_mobile", "mobile", "ownerwhatsapp", "owner_whatsapp", "whatsapp",
    "owneremail", "owner_email", "email", "city", "ownercity", "owner_city", "operatingarea", "operating_area",
    "cityarea", "city_area", "ownertype", "owner_type", "fleettype", "fleet_type", "usemobileforwhatsapp",
    "use_mobile_for_whatsapp", "owner", "contact", "vehicles", "cabs", "fleetvehicles", "fleet_vehicles",
    "vehicledetails", "vehicle_details", "vehicle", "service", "requesttype", "request_type",
    "formdata", "form_data", "details",
    "name", "mobile", "phone", "email", "city", "location",
    "consent", "contactconsent", "contact_consent",
  ]));
  const requestExtraRows = flattenRequestDetails(data, new Set([
    "email", "customer_email", "customeremail", "service", "serviceName", "service_name", "requesttype", "request_type", "tripType", "trip_type",
    "pickup", "startinglocation", "starting_location", "pickupaddress", "pickup_address",
    "destination", "dropoff", "destinationaddress", "destination_address", "traveldate",
    "pickupdate", "pickup_date", "date", "pickuptime", "pickup_time", "time", "returndate",
    "return_date", "returntraveldate", "return_travel_date", "passengers", "travellers",
    "tripdays", "trip_days", "days", "hours", "includedkm", "included_km", "rentalpackage", "rental_package", "vehiclelabel", "vehicle_label", "vehicleid",
    "vehicle_id", "vehiclecategory", "vehicle_category", "vehicle", "notes",
    "additionalinformation", "additional_information", "message", "estimatedfare",
    "estimated_fare", "estimate", "fare", "tollamount", "toll_amount", "tolls",
    "parkingamount", "parking_amount", "parking", "discountamount", "discount_amount",
    "discount", "taxamount", "tax_amount", "tax", "amountpaid", "amount_paid",
    "paidamount", "paid_amount", "outstandingbalance", "outstanding_balance", "balance",
    "packageid", "package_id", "packageName", "package_name", "category", "start", "startcoordinates",
    "start_coordinates", "routedistancekm", "route_distance_km", "consent", "contactconsent",
    "contact_consent",
  ]));
  const durationHours = pick(data, "hours");
  const durationDays = pick(data, "tripDays", "trip_days", "days");
  const durationLabel = durationHours !== undefined
    ? `${durationHours} hour${Number(durationHours) === 1 ? "" : "s"}`
    : durationDays !== undefined
      ? `${durationDays} day${Number(durationDays) === 1 ? "" : "s"}`
      : undefined;
  const serviceTypeLabels = { temple_tour: "Temple tour", tour_quote: "Tour quotation", cab_booking: "Cab booking", attachment_enquiry: "Cab attachment", driver_application: "Driver application" };
  const serviceType = pick(data, "serviceName", "service_name", "service", "requestType", "tripType") || serviceTypeLabels[request.request_type] || request.request_type;
  const distanceLabel = (value) => {
    const distance = Number(value);
    return Number.isFinite(distance) ? `${distance.toLocaleString("en-IN", { maximumFractionDigits: 4 })} km` : undefined;
  };
  const tripRows = [
    ["Service type", serviceType],
    ["Tour package", pick(data, "packageName", "package_name", "packageId", "package_id")],
    ["Tour category", pick(data, "category")],
    ["Pickup", pick(data, "pickup", "startingLocation", "starting_location", "pickupAddress", "pickup_address", "start")],
    ["Destination", pick(data, "destination", "dropoff", "destinationAddress")],
    ["Pickup date", pick(data, "travelDate", "pickupDate", "date")], ["Pickup time", pick(data, "pickupTime", "time") ? formatTime12h(pick(data, "pickupTime", "time")) : undefined],
    ["Return date", pick(data, "returnDate", "returnTravelDate")], ["Passengers", pick(data, "passengers", "travellers")],
    ["Temples / stops", Array.isArray(data.temples) ? data.temples.map((temple) => typeof temple === "string" ? temple : pick(asObject(temple), "name", "title")).filter(Boolean).join(", ") : undefined],
    ["Vehicle", typeof data.vehicle === "object" && data.vehicle !== null ? pick(asObject(data.vehicle), "label", "name", "model", "id") : pick(data, "vehicleLabel", "vehicle", "vehicleCategory", "vehicleId")],
    ["Vehicle capacity", pick(asObject(data.vehicle), "passengers", "capacity") || data.vehiclePassengers],
    ["Vehicle identifier", pick(asObject(data.vehicle), "id", "vehicleId", "vehicle_id") || data.vehicleId],
    ["Distance", distanceLabel(pick(estimate, "distanceKm", "roadDistanceKm"))],
    ["Billed distance", distanceLabel(estimate.billedDistanceKm)],
    ["Route distance", distanceLabel(pick(data, "routeDistanceKm", "route_distance_km"))],
    ["Duration", durationLabel],
    ["Rental package", pick(data, "rentalPackage", "rental_package") || (pick(data, "includedKm", "included_km") !== undefined && data.hours !== undefined ? `${data.hours} hrs · ${pick(data, "includedKm", "included_km")} km` : undefined)],
    ["Included distance", (pick(data, "includedKm", "included_km") ?? pick(estimate, "includedKm", "included_km")) !== undefined ? `${pick(data, "includedKm", "included_km") ?? pick(estimate, "includedKm", "included_km")} km` : undefined],
    ["Trip requirement", pick(data, "tripType", "trip_type")],
    ["Customer notes", pick(data, "notes", "additionalInformation", "message")],
  ];
  const financialRows = [
    ["Estimated total", estimate.total], ["Distance charge", estimate.distanceCharge], ["Hourly / day charge", pick(estimate, "hourlyCharge", "dayCharge")],
    ["Driver allowance", estimate.driverAllowance], ["Minimum adjustment", estimate.minimumAdjustment],
    ["Tolls", pick(estimate, "tolls", "tollAmount") ?? pick(data, "tollAmount", "tolls")], ["Parking", pick(data, "parkingAmount", "parking")],
    ["Discount", pick(data, "discountAmount", "discount")], ["Tax", pick(data, "taxAmount", "tax")],
    ["Final quoted amount", request.quoted_amount], ["Amount paid", pick(data, "amountPaid", "paidAmount")], ["Outstanding balance", pick(data, "outstandingBalance", "balance")],
  ].map(([label, value]) => [label, value === undefined || value === null || value === "" ? undefined : money(value)]);
  const estimateExtraRows = flattenRequestDetails(estimate, new Set(["total", "tolls", "tollamount", "toll_amount", "distancekm", "road_distance_km", "billeddistancekm", "billed_distance_km", "packagehours", "package_hours", "includedkm", "included_km", "distancecharge", "distance_charge", "hourlycharge", "hourly_charge", "daycharge", "day_charge", "driverallowance", "driver_allowance", "minimumadjustment", "minimum_adjustment"]));
  const statusOptions = isCabBooking
    ? [...REQUEST_STATUSES.filter((item) => item !== "Confirmed" && item !== "Rejected"), ...(status === "Confirmed" ? ["Confirmed"] : []), ...(status === "Rejected" ? ["Rejected"] : [])]
    : REQUEST_STATUSES;

  async function save(event) {
    event.preventDefault();
    setError(""); setMessage("");
    if (quoteInvalid) { setError(isCabBooking ? "Enter a positive amount for the fare breakdown (up to ₹9,999,999,999.99)." : "Enter a quotation amount from ₹0 to ₹9,999,999,999.99."); return; }
    setSaving(true);
    try {
      await onSave(isAttachment
        ? { status, quoted_amount: numericQuote, quote_notes: quoteNotes, admin_notes: adminNotes }
        : { status, quoted_amount: numericQuote, quote_notes: storedQuoteNotes, admin_notes: adminNotes });
      setMessage(isAttachment ? "Attachment enquiry changes saved. Open the WhatsApp draft and press Send yourself." : isCabBooking ? status === "Approved" || status === "Confirmed" ? "Status saved. Open the confirmation in WhatsApp and press Send." : status === "On hold" ? "Status saved. Open the on-hold update in WhatsApp and press Send." : status === "Cancelled" ? "Status saved. Open the cancellation message in WhatsApp and press Send." : status === "Completed" ? "Status saved. Open the thank-you message in WhatsApp and press Send." : "Final quote saved. Open the WhatsApp draft and press Send to message the customer." : "Booking changes saved.");
    } catch (cause) { setError(cause.message || "Could not save booking changes."); }
    finally { setSaving(false); }
  }

  async function removeCabBooking() {
    setDeleteError("");
    if (!window.confirm(`Permanently delete this cab booking?\n\nCustomer: ${request.customer_name}\nBooking reference: ${String(request.request_id).slice(0, 8).toUpperCase()}\n\nThis cannot be undone.`)) return;
    setDeleting(true);
    try { await onDelete(request.request_id); }
    catch (cause) { setDeleteError(cause.message || "Could not delete this cab booking."); }
    finally { setDeleting(false); }
  }

  return <aside className="admin-panel admin-detail admin-request-detail">
    <div className="admin-detail-head"><span className="admin-record-avatar request large">↗</span><div><span className="admin-eyebrow">{request.request_type.replaceAll("_", " ").toUpperCase()}</span><h2>{request.customer_name}</h2><small>{request.mobile}</small></div><button className="admin-close-modal" type="button" aria-label="Close booking details" onClick={onClose}>×</button></div>
    <section className="admin-detail-section"><h3>{isAttachment ? "Owner & contact" : "Customer details"}</h3><DetailGrid rows={isAttachment ? [...attachmentOwnerRows, ...ownerExtraRows] : customerRows} /></section>
    {isAttachment ? <section className="admin-detail-section"><div className="admin-attachment-section-heading"><h3>Attached vehicles</h3><span>{vehicles.length} submitted</span></div>{vehicles.length ? <div className="admin-attachment-vehicles">{vehicles.map((vehicle, index) => {
      const driverAssigned = isAssigned(pick(vehicle, "driverAssigned", "driver_assigned", "hasDriver", "has_driver"));
      const driverRows = driverAssigned
        ? [["Assigned driver", pick(vehicle, "driverName", "driver_name")], ["Driver mobile", pick(vehicle, "driverMobile", "driver_mobile")], ["Driving licence", pick(vehicle, "licence", "license", "licenceStatus", "licence_status")], ["Driver badge", pick(vehicle, "badge", "badgeStatus", "badge_status")], ["Experience", pick(vehicle, "experience", "experienceYears", "experience_years") ? `${pick(vehicle, "experience", "experienceYears", "experience_years")} years` : undefined]]
        : [["Assigned driver", "Not assigned"]];
      const vehicleKnownKeys = new Set([
        "category", "type", "model", "vehiclemodel", "vehicle_model", "registration", "registrationnumber", "registration_number",
        "vehiclenumber", "vehicle_number", "commercial", "commercialregistration", "commercial_registration", "commercialstatus",
        "commercial_status", "rc", "insurance", "permit", "fitness", "puc", "driverassigned", "driver_assigned", "hasdriver",
        "has_driver", "drivername", "driver_name", "drivermobile", "driver_mobile", "licence", "license", "licencestatus",
        "licence_status", "badgestatus", "badge_status", "badge", "experience", "experienceyears", "experience_years",
      ]);
      const vehicleExtraRows = flattenRequestDetails(vehicle, vehicleKnownKeys);
      return <article className="admin-attachment-vehicle" key={`attachment-vehicle-${index}`}>
        <div className="admin-attachment-vehicle-head"><strong>Vehicle {String(index + 1).padStart(2, "0")}</strong><span>{pick(vehicle, "category") === "Other" ? pick(vehicle, "model") || "Other model not provided" : pick(vehicle, "category", "type", "model", "vehicleModel", "vehicle_model") || "Model not provided"}</span></div>
        <DetailGrid rows={[
          ["Registration", pick(vehicle, "registration", "registrationNumber", "registration_number", "vehicleNumber", "vehicle_number")],
          ["Commercial registration", pick(vehicle, "commercial", "commercialRegistration", "commercial_registration", "commercialStatus", "commercial_status")],
        ]} />
        <div className="admin-attachment-subsection"><strong>Documents</strong><DetailGrid rows={attachmentDocumentLabels.map(([key, label]) => [label, pick(vehicle, key, `${key}Status`, `${key}_status`)])} /></div>
        <div className="admin-attachment-subsection"><strong>Driver</strong><DetailGrid rows={driverRows} /></div>
        {vehicleExtraRows.length > 0 && <div className="admin-attachment-subsection"><strong>Other submitted details</strong><DetailGrid rows={vehicleExtraRows} /></div>}
      </article>;
    })}</div> : <p className="admin-detail-empty">No vehicle details were recorded with this enquiry.</p>}</section>
      : <>
        <section className="admin-detail-section"><h3>Trip details</h3><DetailGrid rows={tripRows} /></section>
        <section className="admin-detail-section"><h3>Financial details</h3><DetailGrid rows={[...financialRows, ...estimateExtraRows]} /></section>
        {requestExtraRows.length > 0 && <section className="admin-detail-section"><h3>Other submitted details</h3><DetailGrid rows={requestExtraRows} /></section>}
      </>}
    <form className="admin-quote-form" onSubmit={save}>
      <section className="admin-detail-section"><h3>{isAttachment ? "Enquiry status & notes" : "Quotation & status"}</h3>
        <label className="admin-edit-field">{isAttachment ? "Enquiry status" : "Booking status"}<select value={status} onChange={(event) => setStatus(event.target.value)}>{statusOptions.map((value) => <option key={value} value={value}>{value === "Confirmed" && isCabBooking ? "Confirmed · existing status" : value}</option>)}</select></label>
        {isCabBooking && <div className={`admin-booking-status-card status-tone-${bookingStatus.tone}`} role="status"><span className="admin-booking-status-icon" aria-hidden="true">{status === "Approved" || status === "Confirmed" ? "✓" : status === "On hold" ? "Ⅱ" : status === "Cancelled" || status === "Rejected" ? "×" : status === "Completed" ? "★" : "↗"}</span><div><strong>{bookingStatus.title}</strong><p>{bookingStatus.message}</p></div></div>}
        {isAttachment && <div className="admin-quote-breakdown">
          <p>Add an optional quotation and customer-facing note. Save first, then open the WhatsApp draft and send it yourself.</p>
          <label className="admin-edit-field">Final quotation (₹)<input type="number" inputMode="decimal" min="0" max="9999999999.99" step="0.01" value={quote} onChange={(event) => setQuote(event.target.value)} placeholder="Leave blank if not quoted" /></label>
          <div className="admin-quote-preview"><div><span>Previous amount</span><strong>{previousQuote == null ? "Not quoted" : money(previousQuote)}</strong></div><div><span>Revised amount</span><strong>{numericQuote == null || quoteInvalid ? "—" : money(numericQuote)}</strong></div><div><span>Difference</span><strong>{difference == null ? "—" : `${difference > 0 ? "+" : ""}${money(difference)}`}</strong></div></div>
          <label className="admin-edit-field">Customer-facing quote notes<textarea rows="2" maxLength="5000" value={quoteNotes} onChange={(event) => setQuoteNotes(event.target.value)} placeholder="Optional note included with the WhatsApp update" /></label>
        </div>}
        {!isAttachment && <>
          {isCabBooking ? <div className="admin-quote-breakdown">
            <p>Review the estimated base fare and add any actual trip costs. The total is saved as the final quotation.</p>
            {[["baseFare", "Base fare"], ["tolls", "FASTag tolls"], ["driverAllowance", "Driver allowance"], ["interstatePermit", "Interstate permits"]].map(([key, label]) => <label className="admin-edit-field" key={key}>{label} (₹)<input type="number" inputMode="decimal" min="0" max="9999999999.99" step="0.01" value={breakdown[key]} onChange={(event) => setBreakdown((current) => ({ ...current, [key]: event.target.value === "" ? "" : Number(event.target.value) }))} /></label>)}
            <label className="admin-edit-field">Assigned vehicle details (optional)<input type="text" maxLength="200" value={breakdown.vehicleDetails} onChange={(event) => setBreakdown((current) => ({ ...current, vehicleDetails: event.target.value }))} placeholder="Make / model / registration" /></label>
            <div className="admin-quote-total"><span>Final quotation</span><strong>{quoteInvalid ? "Check amounts" : money(numericQuote)}</strong></div>
          </div> : <label className="admin-edit-field">Final quotation (₹)<input type="number" inputMode="decimal" min="0" max="9999999999.99" step="0.01" value={quote} onChange={(event) => setQuote(event.target.value)} placeholder="Leave blank if not quoted" /></label>}
          <div className="admin-quote-preview"><div><span>Previous amount</span><strong>{previousQuote == null ? "Not quoted" : money(previousQuote)}</strong></div><div><span>Revised amount</span><strong>{numericQuote == null || quoteInvalid ? "—" : money(numericQuote)}</strong></div><div><span>Difference</span><strong>{difference == null ? "—" : `${difference > 0 ? "+" : ""}${money(difference)}`}</strong></div></div>
          <label className="admin-edit-field">Customer-facing quote notes<textarea rows="2" maxLength="5000" value={quoteNotes} onChange={(event) => setQuoteNotes(event.target.value)} placeholder="Optional note included with the WhatsApp quote" /></label>
          {isCabBooking && <p className="admin-quote-whatsapp-hint">Save the status first. Then open the matching WhatsApp draft and press Send yourself.</p>}
        </>}
        <label className="admin-edit-field">Internal admin notes<textarea rows="2" maxLength="5000" value={adminNotes} onChange={(event) => setAdminNotes(event.target.value)} placeholder="Private note for your team" /></label>
        {error && <p className="admin-error" role="alert">{error}</p>}{message && <p className="admin-feedback" role="status">{message}</p>}
        <div className="admin-save-panel">
          <div className={`admin-save-state${hasChanges ? " has-changes" : ""}`}>
            <strong>{hasChanges ? "Changes to save" : "All changes saved"}</strong>
            <span>{!hasChanges ? "Your latest edits are stored." : quoteInvalid ? "Enter a valid quotation amount before saving." : "Save before opening the WhatsApp message."}</span>
          </div>
          <button className="admin-primary admin-save-quote" type="submit" disabled={saving || !hasChanges || (!isAttachment && quoteInvalid)}>{saving ? "Saving…" : !hasChanges ? "Saved" : isAttachment ? "Save enquiry changes" : "Save booking changes"}</button>
        </div>
      </section>
    </form>
    {request.request_type === "cab_booking" && onDelete && <div className="admin-detail-actions">
      {deleteError && <p className="admin-error" role="alert">{deleteError}</p>}
      <button className="admin-secondary admin-delete-package" type="button" disabled={deleting || saving} onClick={() => void removeCabBooking()}>{deleting ? "Deleting…" : "Delete booking permanently"}</button>
    </div>}
    {!isAttachment && <section className="admin-detail-section"><h3>Quotation history</h3>{historyError ? <p className="admin-detail-empty">{historyError}</p> : history.length ? <div className="admin-audit-list">{history.map((entry) => <div className="admin-audit-row" key={entry.audit_id}><div><strong>{entry.previous_amount == null ? "Not quoted" : money(entry.previous_amount)} → {entry.revised_amount == null ? "Quote cleared" : money(entry.revised_amount)}</strong><small>{dateTime(entry.created_at)}</small></div><small>{entry.admin_user_id ? `Admin ${entry.admin_user_id.slice(0, 8)}` : "Admin identity unavailable"}</small></div>)}</div> : <p className="admin-detail-empty">No saved quotation changes yet.</p>}</section>}
    <div className="admin-contact-actions"><a href={`tel:${request.mobile}`}>Call customer</a>{whatsappDraftUrl ? <a href={whatsappDraftUrl} target="_blank" rel="noreferrer">{bookingStatus.action}</a> : <span className="admin-contact-disabled">{status === "Rejected" ? "Choose Cancelled to prepare a customer update" : hasChanges ? "Save changes to prepare WhatsApp" : "Add a final quote to prepare WhatsApp"}</span>}</div>
  </aside>;
}
