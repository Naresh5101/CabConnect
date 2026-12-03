import { useEffect, useMemo, useRef, useState } from "react";
import { templeCategories, temples } from "./templeData.js";
import { templePhotoCredits } from "./templePhotoCredits.js";
import {
  buildTempleWhatsAppMessage,
  buildTempleDayPlan,
  calculateTempleFare,
  buildTempleGeocodeQuery,
  filterTempleCatalogue,
  geocodeTravelStop,
  requestRoadFareEstimate,
  suggestNearestOrder,
  toggleTempleSelection,
} from "./templeUtils.js";
import "./templeTours.css";
import { createSubmissionId } from "../lib/supabase";
import { submitCustomerRequest } from "../services/customerRequestService";
import { limitPhoneDigits } from "../utils/phoneInput.js";
import { getTourVehicleOptions, TEMPO_TRAVELLER_VEHICLE } from "../tours/tourVehicles.js";
import RequestConfirmation from "../components/RequestConfirmation.jsx";

const numberWords = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const countWord = (count) => numberWords[count] || String(count);
const money = (amount) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Math.round(amount));

function TempleImage({ temple }) {
  const [failed, setFailed] = useState(false);
  if (!temple.image || failed) {
    return <div className="temple-image-wrap temple-image-pending" role="img" aria-label={`${temple.name}, ${temple.town}`}>
      <span className="temple-fallback-icon" aria-hidden="true">⌂</span><small>{temple.town.split(",")[0]}</small>
    </div>;
  }
  const credit = templePhotoCredits[temple.image];
  const alt = credit?.license === "Illustrative artwork"
    ? `Illustrative artwork of ${temple.name}; a representative image, not a documentary photograph`
    : `Photograph of ${temple.name} in ${temple.town}`;
  return <div className="temple-image-wrap">
    <img className="temple-thumbnail" src={temple.image} alt={alt} loading="lazy" onError={() => setFailed(true)} />
  </div>;
}

function directionsUrl(temple) {
  const destination = [temple.name, temple.town, temple.district, temple.state, "India"].filter(Boolean).join(", ");
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

export default function TempleTours({ unpublishedTempleIds = [], AddressAutocomplete, vehicles, whatsappNumber, tariff, googleMapsApiKey = "" }) {
  const vehicleOptions = useMemo(() => getTourVehicleOptions(vehicles), [vehicles]);
  const [categoryId, setCategoryId] = useState("arupadai");
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [customTemples, setCustomTemples] = useState([]);
  const [customName, setCustomName] = useState("");
  const [customTown, setCustomTown] = useState("");
  const [customState, setCustomState] = useState("Tamil Nadu");
  const [customFormOpen, setCustomFormOpen] = useState(false);
  const [customError, setCustomError] = useState("");
  const [customMessage, setCustomMessage] = useState("");
  const [start, setStart] = useState({ value: "Chennai, Tamil Nadu", coordinates: null });
  const [travelDate, setTravelDate] = useState("");
  const [travellers, setTravellers] = useState("2");
  const [days, setDays] = useState("1");
  const [vehicleId, setVehicleId] = useState(vehicles[0]?.id || "");
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [routeEstimate, setRouteEstimate] = useState(null);
  const [coordinatesById, setCoordinatesById] = useState({});
  const attemptRef = useRef("");
  const [suggestedIds, setSuggestedIds] = useState([]);
  const [routeError, setRouteError] = useState("");
  const [estimateError, setEstimateError] = useState("");
  const [retryNonce, setRetryNonce] = useState(0);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeIsError, setNoticeIsError] = useState(false);
  const [savingRequest, setSavingRequest] = useState(false);
  const [whatsAppUrl, setWhatsAppUrl] = useState("");
  const [savedRequestId, setSavedRequestId] = useState("");
  const [submissionId, setSubmissionId] = useState(createSubmissionId);

  const selectedTemples = useMemo(() => selectedIds.map((id) => customTemples.find((temple) => temple.id === id) || temples.find((temple) => temple.id === id)).filter(Boolean), [customTemples, selectedIds]);
  const templeDayPlan = useMemo(() => buildTempleDayPlan(selectedTemples), [selectedTemples]);
  const minimumDays = Math.max(1, templeDayPlan.length);
  const tripDays = Math.max(Number(days) || 1, minimumDays);
  const dayOptions = [...new Set([1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, minimumDays, Number(days)])].sort((a, b) => a - b);
  const publishedTemples = useMemo(() => temples.filter((temple) => !unpublishedTempleIds.includes(temple.id)), [unpublishedTempleIds]);
  const visibleCatalogue = useMemo(() => filterTempleCatalogue(publishedTemples, categoryId, query), [categoryId, publishedTemples, query]);
  const visibleCustomTemples = useMemo(
    () => categoryId === "all" || categoryId === "custom" ? filterTempleCatalogue(customTemples, categoryId, query) : [],
    [categoryId, customTemples, query],
  );
  const visibleTemples = useMemo(() => [...visibleCustomTemples, ...visibleCatalogue], [visibleCatalogue, visibleCustomTemples]);
  const activeCategory = templeCategories.find((category) => category.id === categoryId) || null;
  const categoryTemples = useMemo(
    () => categoryId === "all" || categoryId === "custom" ? [] : publishedTemples.filter((temple) => temple.categories.includes(categoryId)),
    [categoryId, publishedTemples],
  );
  const categoryFullySelected = categoryTemples.length > 0 && categoryTemples.every((temple) => selectedIds.includes(temple.id));
  const catalogueCount = publishedTemples.length + customTemples.length;
  const vehicle = vehicleOptions.find((item) => item.id === vehicleId) || vehicleOptions[0];
  const routeDistance = routeEstimate?.distanceKm ?? null;
  const fare = routeEstimate && vehicle && vehicle.id !== TEMPO_TRAVELLER_VEHICLE.id
    ? calculateTempleFare(routeDistance, vehicle, tripDays, tariff, routeEstimate.tollAmount, routeEstimate.tollEstimateIncluded, routeEstimate.durationHours)
    : null;
  const today = new Date().toISOString().slice(0, 10);
  const vehicleKey = vehicle?.id || "";
  const routeKey = selectedTemples.length && start.value.trim()
    ? `${start.value.trim().toLowerCase()}::${selectedTemples.map(({ id }) => id).join(",")}`
    : "";
  const estimatePending = Boolean(routeKey) && vehicleKey !== TEMPO_TRAVELLER_VEHICLE.id && !routeEstimate && !estimateError;

  // Estimate automatically once the start point and at least one temple are set.
  // The attempt ref stops a failed lookup from retrying in a loop; "Try again"
  // bumps retryNonce to allow one deliberate retry.
  useEffect(() => {
    if (!routeKey || vehicleKey === TEMPO_TRAVELLER_VEHICLE.id) return;
    const attemptKey = `${routeKey}|${retryNonce}`;
    if (attemptRef.current === attemptKey) return;
    attemptRef.current = attemptKey;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setEstimateError("");
      try {
        const origin = start.coordinates || await geocodeTravelStop(start.value, null, fetch, googleMapsApiKey);
        const coordinates = [];
        for (const temple of selectedTemples) {
          if (cancelled) return;
          coordinates.push(temple.coordinates || await geocodeTravelStop(buildTempleGeocodeQuery(temple), temple.state, fetch, googleMapsApiKey));
        }
        if (cancelled) return;
        const estimate = await requestRoadFareEstimate(origin, coordinates, googleMapsApiKey);
        if (!cancelled) setRouteEstimate(estimate);
      } catch {
        if (!cancelled) setEstimateError("We couldn’t map this route automatically. Submit the request and we’ll quote it manually.");
      }
    }, 700);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [routeKey, retryNonce, vehicleKey, googleMapsApiKey, start.value, start.coordinates, selectedTemples]);

  function toggleTemple(templeId) {
    setSelectedIds((current) => toggleTempleSelection(current, templeId));
    setRouteEstimate(null);
    setEstimateError("");
    setSuggestedIds([]);
    setRouteError("");
    setNotice("");
  }

  function clearSelection() {
    setSelectedIds([]);
    setRouteEstimate(null);
    setEstimateError("");
    setSuggestedIds([]);
    setCoordinatesById({});
    setRouteError("");
    setNotice("");
    setCustomMessage("");
  }

  function toggleCategorySelection() {
    if (!categoryTemples.length) return;
    setSelectedIds((current) => categoryFullySelected
      ? current.filter((id) => !categoryTemples.some((temple) => temple.id === id))
      : [...new Set([...current, ...categoryTemples.map(({ id }) => id)])]);
    setRouteEstimate(null);
    setEstimateError("");
    setSuggestedIds([]);
    setRouteError("");
    setNotice("");
    setCustomMessage("");
  }

  function addCustomTemple(event) {
    event.preventDefault();
    const name = customName.trim();
    const town = customTown.trim();
    const state = customState.trim();
    if (!name || !town) {
      setCustomError("Enter the temple name and the town or city it is in.");
      return;
    }
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const customTemple = {
      id,
      name,
      deity: "Custom temple stop",
      town,
      district: town.split(",").map((part) => part.trim()).filter(Boolean).at(-1) || town,
      state: state || "Tamil Nadu",
      categories: ["custom"],
      image: null,
      coordinates: null,
      source: "Custom temple stop supplied by the traveller.",
      custom: true,
    };
    setCustomTemples((current) => [...current, customTemple]);
    setSelectedIds((current) => [...current, id]);
    setCustomName("");
    setCustomTown("");
    setCustomError("");
    setCustomFormOpen(false);
    setCustomMessage(`${name} was added to your route as a custom temple stop.`);
    setRouteEstimate(null);
    setEstimateError("");
    setSuggestedIds([]);
    setRouteError("");
    setNotice("");
  }

  function moveTemple(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= selectedIds.length) return;
    setSelectedIds((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setRouteEstimate(null);
    setEstimateError("");
    setSuggestedIds([]);
    setRouteError("");
  }

  async function getStops() {
    if (!selectedTemples.length) throw new Error("Select at least one temple first.");
    const origin = start.coordinates || await geocodeTravelStop(start.value, null, fetch, googleMapsApiKey);
    const cache = {};
    for (const temple of selectedTemples) {
      cache[temple.id] = coordinatesById[temple.id]
        || temple.coordinates
        || await geocodeTravelStop(buildTempleGeocodeQuery(temple), temple.state, fetch, googleMapsApiKey);
    }
    setCoordinatesById((current) => ({ ...current, ...cache }));
    return { origin, cache };
  }

  async function suggestOrder() {
    setSuggestLoading(true);
    setRouteError("");
    setSuggestedIds([]);
    try {
      const { origin, cache } = await getStops();
      const suggestion = await suggestNearestOrder(origin, selectedTemples, cache, fetch, googleMapsApiKey);
      setSuggestedIds(suggestion);
    } catch (error) {
      setRouteError(error.message || "Could not suggest a road-based order. You can keep your preferred order.");
    } finally {
      setSuggestLoading(false);
    }
  }

  function applySuggestedOrder() {
    if (!suggestedIds.length) return;
    setSelectedIds(suggestedIds);
    setSuggestedIds([]);
    setRouteEstimate(null);
    setEstimateError("");
  }

  async function submitTour(event) {
    event.preventDefault();
    setNotice("");
    setNoticeIsError(false);
    setWhatsAppUrl("");
    if (!selectedTemples.length) {
      setRouteError("Choose at least one temple before requesting your quotation.");
      return;
    }
    if (Number(travellers) > vehicle.passengers) {
      setRouteError(`${vehicle.label} seats up to ${vehicle.passengers} passengers. Choose a suitable vehicle or reduce the traveller count.`);
      return;
    }
    const sameCategory = categoryId !== "all" && categoryId !== "custom" && selectedTemples.every((temple) => temple.categories.includes(categoryId));
    const category = sameCategory ? templeCategories.find((item) => item.id === categoryId)?.label : "Custom Temple Tour";
    const message = buildTempleWhatsAppMessage({
      category,
      temples: selectedTemples,
      start: start.value,
      date: travelDate,
      days: tripDays,
      travellers,
      vehicle,
      fare,
      customerName,
      phone,
      notes,
    });
    const number = (whatsappNumber || "").replace(/\D/g, "");
    setSavingRequest(true);
    try {
      const requestId = await submitCustomerRequest({ type: "temple_tour", name: customerName, mobile: phone, consent: true, submissionId, data: {
        category, temples: selectedTemples.map(({ id, name, deity, town, district, state }) => ({ id, name, deity, town, district, state })),
        start: start.value, ...(googleMapsApiKey ? {} : { startCoordinates: start.coordinates }), travelDate, days: tripDays, travellers: Number(travellers),
        // Keep this as text for compatibility with the currently deployed Supabase
        // validator; the client already checks passenger capacity before submit.
        vehicle: vehicle.label, vehicleId: vehicle.id, vehiclePassengers: vehicle.passengers, notes,
        ...(routeDistance != null ? { routeDistanceKm: routeDistance } : {}),
        estimate: fare ? {
          total: fare.total,
          roadDistanceKm: fare.distanceKm,
          billedDistanceKm: fare.billedDistanceKm,
          distanceCharge: fare.distanceCharge,
          driverAllowance: fare.driverAllowance,
          tolls: fare.tolls,
          note: fare.note,
        } : null,
      } });
      setSavedRequestId(requestId);
      if (number) setWhatsAppUrl(`https://wa.me/${number}?text=${encodeURIComponent(`${message}\n\nRequest reference: ${requestId}`)}`);
      setNotice(`Temple tour request submitted successfully. Reference: ${requestId.slice(0, 8).toUpperCase()}.`);
    } catch (error) {
      setNoticeIsError(true);
      setNotice(error.message || "We could not submit your temple tour request. Please try again.");
    }
    finally { setSavingRequest(false); }
  }

  function startAnotherRequest() {
    setSelectedIds([]);
    setCustomTemples([]);
    setCustomName("");
    setCustomTown("");
    setCustomFormOpen(false);
    setCustomError("");
    setCustomMessage("");
    setStart({ value: "Chennai, Tamil Nadu", coordinates: null });
    setTravelDate("");
    setTravellers("2");
    setDays("1");
    setVehicleId(vehicles[0]?.id || "");
    setCustomerName("");
    setPhone("");
    setNotes("");
    setRouteEstimate(null);
    setEstimateError("");
    setCoordinatesById({});
    setSuggestedIds([]);
    setRouteError("");
    setNotice("");
    setNoticeIsError(false);
    setWhatsAppUrl("");
    setSavedRequestId("");
    setSubmissionId(createSubmissionId());
  }

  return (
    <section className="temple-tour-section" id="temple-tours" aria-labelledby="temple-tour-title">
      <div className="container">
        <div className="temple-tour-intro">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" /> PLAN A PILGRIMAGE</div>
            <h1 id="temple-tour-title">Temple tours,<br /><em>your way.</em></h1>
            <div className="temple-intro-points"><span><i>✓</i> Curated temple circuits</span><span><i>✓</i> Your stops, your order</span></div>
          </div>
          <p>Explore celebrated temples across South India, then shape a pilgrimage around the places and pace that matter to you.</p>
        </div>

        <div className="temple-tour-layout">
          <div className="temple-browser">
            <div className="temple-browser-heading">
              <div><span className="card-step">01 / BUILD YOUR TEMPLE LIST</span><h3>Find your temples</h3></div>
              <span className="temple-selection-count" aria-live="polite">{selectedIds.length} selected</span>
            </div>
            <p className="temple-browser-help">Browse a circuit or search by temple, town or deity. Add stops to build your route.</p>
            <div className="temple-search-row">
              <label className="temple-search"><span aria-hidden="true">⌕</span><span className="sr-only">Search temples</span><input type="search" value={query} onChange={(event) => { const value = event.target.value; setQuery(value); if (value.trim() && categoryId !== "all" && categoryId !== "custom") setCategoryId("all"); }} placeholder="Search temple, deity, town or Tamil name…" /></label>
              {query && <button type="button" className="temple-search-clear" onClick={() => setQuery("")}>Clear search</button>}
              <button type="button" className="temple-clear-button" onClick={clearSelection} disabled={!selectedIds.length}>Clear selection</button>
            </div>
            <div className="temple-category-list" role="group" aria-label="Filter temples by category">
              <button type="button" aria-pressed={categoryId === "all"} className={categoryId === "all" ? "active" : ""} onClick={() => setCategoryId("all")}>All temples <small>{catalogueCount}</small></button>
              {templeCategories.map((category) => {
                const count = category.id === "custom" ? catalogueCount : publishedTemples.filter((temple) => temple.categories.includes(category.id)).length;
                return <button type="button" key={category.id} aria-pressed={categoryId === category.id} className={categoryId === category.id ? "active" : ""} onClick={() => setCategoryId(category.id)}>{category.label}<small>{count}</small></button>;
              })}
            </div>
            {activeCategory && categoryTemples.length > 0 && <div className="temple-package-callout">
              <div>
                <strong>{activeCategory.label} · {categoryTemples.length === 1 ? "one temple" : `all ${countWord(categoryTemples.length)}`}</strong>
                <small>{categoryTemples.length === 1 ? "Add this temple" : `Add all ${countWord(categoryTemples.length)} temples in this circuit`} to your list. You can remove or reorder any stop.</small>
              </div>
              <button type="button" onClick={toggleCategorySelection} aria-pressed={categoryFullySelected}>{categoryFullySelected ? (categoryTemples.length === 1 ? "Remove temple" : "Unselect all") : categoryTemples.length === 1 ? "Add temple" : `Select all ${countWord(categoryTemples.length)}`} <span>{categoryFullySelected ? "−" : "↗"}</span></button>
            </div>}
            <div className="temple-custom-entry">
              <button type="button" className="temple-custom-toggle" aria-expanded={customFormOpen} onClick={() => { setCustomFormOpen((open) => !open); setCustomError(""); }}>
                <span>Can’t find your temple?</span> Add a custom stop <b>{customFormOpen ? "−" : "+"}</b>
              </button>
              {customFormOpen && <form className="temple-custom-form" onSubmit={addCustomTemple}>
                <p>Add any temple that is not in the catalogue. It will join your route and we’ll confirm the exact location when we quote.</p>
                <div className="temple-custom-fields">
                  <label className="field"><span>Temple name <b>*</b></span><input required maxLength={90} value={customName} onChange={(event) => setCustomName(event.target.value)} placeholder="e.g. Kallazhagar Temple" /></label>
                  <label className="field"><span>Town or city <b>*</b></span><input required maxLength={90} value={customTown} onChange={(event) => setCustomTown(event.target.value)} placeholder="e.g. Alagar Kovil, Madurai" /></label>
                  <label className="field"><span>State</span><input list="temple-state-options" maxLength={50} value={customState} onChange={(event) => setCustomState(event.target.value)} placeholder="Tamil Nadu" /></label>
                </div>
                <datalist id="temple-state-options"><option>Tamil Nadu</option><option>Puducherry</option><option>Andhra Pradesh</option><option>Kerala</option><option>Karnataka</option><option>Goa</option><option>Telangana</option></datalist>
                {customError && <p className="temple-custom-error" role="alert">{customError}</p>}
                <button type="submit" className="temple-custom-add-button">Add custom temple to route</button>
              </form>}
              {customMessage && <p className="temple-custom-message" role="status">{customMessage}</p>}
            </div>
            {categoryId === "custom" && <p className="temple-custom-hint">Custom tour mode: browse any category and add just the temples you want. Custom stops you add appear here.</p>}
            <div className="temple-results-label" aria-live="polite"><span>{visibleTemples.length} {visibleTemples.length === 1 ? "temple" : "temples"} found</span>{selectedIds.length > 0 && <span>{selectedIds.length} in your route</span>}</div>
            <div className="temple-card-list" aria-live="polite">
              {visibleTemples.map((temple) => {
                const isSelected = selectedIds.includes(temple.id);
                const photoCredit = templePhotoCredits[temple.image];
                return <article className={`temple-card ${isSelected ? "selected" : ""}`} key={temple.id}>
                  <TempleImage temple={temple} />
                  <div className="temple-card-copy">
                    <div className="temple-card-title"><h4>{temple.name}</h4><span className={`temple-state ${temple.state === "Tamil Nadu" ? "in-state" : "out-state"}`}>{temple.state === "Tamil Nadu" ? "Tamil Nadu" : `Outside Tamil Nadu · ${temple.state}`}</span></div>
                    {temple.tamilName && <p className="temple-tamil" lang="ta">{temple.tamilName}</p>}
                    <p className="temple-facts"><span>{temple.deity}</span><span>{temple.custom ? temple.town : `${temple.town} · ${temple.district} district`}</span></p>
                    <div className="temple-tags">{temple.categories.map((id) => <span key={id}>{templeCategories.find((category) => category.id === id)?.label || id}</span>)}</div>
                    <div className="temple-card-links">
                      <a href={directionsUrl(temple)} target="_blank" rel="noreferrer">Directions ↗</a>
                      {temple.source?.includes("https://") ? <a href={temple.source.slice(temple.source.indexOf("https://"))} target="_blank" rel="noreferrer">Source ↗</a> : <span className="temple-card-custom-label">Custom stop added by you</span>}
                      {photoCredit && (photoCredit.source
                        ? <a className="temple-photo-credit" href={photoCredit.source} target="_blank" rel="noreferrer">Photo: {photoCredit.artist} / {photoCredit.license} ↗</a>
                        : <span className="temple-photo-credit">Illustration: {photoCredit.artist}</span>)}
                    </div>
                  </div>
                  <button type="button" className="temple-select-button" aria-pressed={isSelected} onClick={() => toggleTemple(temple.id)}>{isSelected ? "Selected ✓" : "Add temple +"}</button>
                </article>;
              })}
              {!visibleTemples.length && <p className="temple-empty-state">No temples match this search. Try another name or category.</p>}
            </div>
          </div>

          <form className="temple-booking-card" onSubmit={submitTour}>
            {savedRequestId ? <RequestConfirmation
              name={customerName}
              noun="temple tour request"
              description={fare
                ? `Your request includes ${selectedTemples.length} temple${selectedTemples.length === 1 ? "" : "s"}, starting from ${start.value} on ${travelDate}, for ${tripDays} day${tripDays === 1 ? "" : "s"} and ${travellers} traveller${Number(travellers) === 1 ? "" : "s"} with ${vehicle.label}. We’ll review the route and vehicle options.`
                : "We received your request, but couldn't calculate a route or fare automatically. Our team will review your selected temples and send you a quotation."}
              reference={savedRequestId}
              referenceLabel="Temple tour reference"
              whatsappUrl={whatsAppUrl}
              whatsappLabel="Review temple request in WhatsApp"
              disclaimer="This is a temple tour request, not a confirmed booking. Our team will confirm the itinerary, vehicle and final fare."
              onStartAnother={startAnotherRequest}
            /> : <>
            <span className="card-step">02 / YOUR PILGRIMAGE</span>
            <h3>Plan your temple tour</h3>
            <p className="temple-booking-lede">Your selected temples stay in the order shown below. Reorder them any time.</p>

            <fieldset className="temple-booking-fields">
            <div className="selected-route-list">
              <div className="selected-route-heading"><strong>Preferred temple order</strong><span>{selectedIds.length} stops</span></div>
              {!selectedTemples.length && <div className="selected-route-empty"><span aria-hidden="true">⌖</span><strong>Your pilgrimage starts here</strong><small>Add temples from the catalogue to build your route.</small></div>}
              {selectedTemples.map((temple, index) => <div className="selected-route-stop" key={temple.id}>
                <span className="route-stop-number">{index + 1}</span><span className="route-stop-name">{temple.name}<small>{temple.town}</small></span>
                <div className="route-order-buttons"><button type="button" aria-label={`Move ${temple.name} up`} onClick={() => moveTemple(index, -1)} disabled={index === 0}>↑</button><button type="button" aria-label={`Move ${temple.name} down`} onClick={() => moveTemple(index, 1)} disabled={index === selectedTemples.length - 1}>↓</button></div>
              </div>)}
              {templeDayPlan.length > 0 && <div className="temple-day-plan">
                <div className="temple-day-plan-heading"><strong>Suggested day-wise plan</strong><span>Up to 2 temples/day · {minimumDays} day{minimumDays === 1 ? "" : "s"} minimum</span></div>
                {templeDayPlan.map(({ day, temples: dayTemples }) => <div className="temple-day-plan-row" key={day}>
                  <strong>Day {day}</strong><span>{dayTemples.map(({ name }) => name).join(" → ")}</span>
                </div>)}
                <p>Overnight hotel stays and their costs are not included in the cab estimate.</p>
              </div>}
              {selectedTemples.length > 1 && <div className="route-suggestion-actions"><button type="button" onClick={suggestOrder} disabled={suggestLoading}>{suggestLoading ? "Finding road order…" : "Suggest road-based order"}</button>{suggestedIds.length > 0 && <button type="button" className="apply-route-button" onClick={applySuggestedOrder}>Apply suggested order</button>}</div>}
            </div>

            <div className="temple-form-grid">
              <AddressAutocomplete label="Starting location" required value={start.value} coords={start.coordinates} onChange={(value, coordinates) => { setStart({ value, coordinates }); setRouteEstimate(null); setEstimateError(""); setRouteError(""); }} onMapPick={(value, coordinates) => { setStart({ value, coordinates }); setRouteEstimate(null); setEstimateError(""); setRouteError(""); }} placeholder="Chennai, Tamil Nadu" deferSuggestionsUntilFocus showCurrentLocation />
              <label className="field"><span>Travel date <b>*</b></span><input type="date" min={today} required value={travelDate} onChange={(event) => setTravelDate(event.target.value)} /></label>
              <label className="field"><span>Travellers</span><select value={travellers} onChange={(event) => setTravellers(event.target.value)}>{Array.from({ length: 12 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count} traveller{count === 1 ? "" : "s"}</option>)}</select></label>
              <label className="field"><span>Travel days</span><select value={tripDays} onChange={(event) => setDays(event.target.value)}>{dayOptions.map((count) => <option key={count} value={count} disabled={count < minimumDays}>{count} day{count === 1 ? "" : "s"}</option>)}</select></label>
              <label className="field"><span>Vehicle</span><select value={vehicleId} onChange={(event) => setVehicleId(event.target.value)}>{vehicleOptions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
              <label className="field"><span>Your name <b>*</b></span><input required autoComplete="name" value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder="Full name" /></label>
              <label className="field"><span>Mobile number <b>*</b></span><input required type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" autoComplete="tel-national" title="Enter a valid 10-digit Indian mobile number" value={phone} onChange={(event) => setPhone(limitPhoneDigits(event.target.value))} placeholder="10-digit mobile number" /></label>
              <label className="field field-full"><span>Special requests <small>(optional)</small></span><textarea rows="2" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Accessibility needs, luggage, preferred stops…" /></label>
            </div>

            {vehicleKey !== TEMPO_TRAVELLER_VEHICLE.id && selectedTemples.length > 0 && (estimatePending || estimateError || fare) && (
              <div className={`temple-fare-line${estimatePending ? " is-loading" : ""}${estimateError ? " is-fallback" : ""}`} aria-live="polite">
                {estimatePending
                  ? <span className="temple-fare-status">Estimating your fare…</span>
                  : estimateError
                    ? <><span className="temple-fare-status">{estimateError}</span><button type="button" className="temple-fare-retry" onClick={() => { setEstimateError(""); setRetryNonce((value) => value + 1); }}>Try again</button></>
                    : <><span className="temple-fare-figure"><strong>{money(fare.total)}</strong><small>estimated fare</small></span><span className="temple-fare-meta">{Math.round(fare.distanceKm).toLocaleString("en-IN")} km round trip · {fare.tollEstimateIncluded ? "estimated tolls included" : "tolls extra"} · estimate only</span></>}
              </div>
            )}
            {vehicleKey === TEMPO_TRAVELLER_VEHICLE.id && <p className="temple-fare-manual">Tempo Traveller fares are quoted manually — submit your request and we’ll confirm the price.</p>}
            {routeError && <div className="fare-error" role="alert">{routeError}</div>}
            <button className="button button-submit temple-submit" type="submit" disabled={savingRequest}>{savingRequest ? "Saving your request…" : "Save temple tour request"} <span>→</span></button>
            <p className="form-legal">Your request is shared with authorised CabConnect staff. This is not a confirmed booking.</p>
            </fieldset>
            {notice && <div className={`form-notice temple-booking-success ${noticeIsError ? "form-notice-error" : ""}`} role={noticeIsError ? "alert" : "status"}>{notice}</div>}
            </>}
          </form>
        </div>
      </div>
    </section>
  );
}
