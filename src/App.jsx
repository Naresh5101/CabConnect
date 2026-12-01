import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import "./App.css";
import "./partner.css";
import WhatsAppWidget from "./components/WhatsAppWidget.jsx";
import RequestConfirmation from "./components/RequestConfirmation.jsx";
import PageMeta from "./components/PageMeta.jsx";
import { createSubmissionId } from "./lib/supabase";
import { submitCustomerRequest } from "./services/customerRequestService";
import { fetchPageSettings, savePageSetting, fetchBookingCategories, saveBookingCategory, fetchUnpublishedTempleIds, saveUnpublishedTempleIds } from "./services/siteSettingsService";
import { isCabAttachmentPath, isDriverAdminPath, isDriverRegisterPath, isTourPath } from "./app/routes";
import { formatTime12h, joinTime12h, splitTime12h } from "./utils/timeFormat.js";
import { getDisabledPageName } from "./app/pageAvailability.js";
import { environment } from "./config/environment";
import { temples } from "./temples/templeData.js";
import { calculateLocalPackage, calculateOutstationFare, getHourlyRentalPackages, OUTSTATION_TARIFF } from "./utils/fareRules.js";
import { applyPricingRules } from "./admin/pricingRules.js";
import { fetchPublicFarePricingRules } from "./services/farePricingService";
import { isIndianCoordinate, photonSearchParams, rankIndianPlaceFeatures } from "./utils/locationSearch.js";
import {
  fetchGooglePlaceSuggestions,
  getDrivingRouteEstimate,
  loadGoogleMapsLibrary,
  resolveGooglePlacePrediction,
  reverseGeocodeGoogleLocation,
} from "./utils/googleMaps.js";
import { limitPhoneDigits } from "./utils/phoneInput.js";
import TempleToursIntro from "./temples/TempleToursIntro.jsx";
import TourPackagesIntro from "./tours/TourPackagesIntro.jsx";
import ServiceLandingPage, { ServiceLandingLinks } from "./seo/ServiceLandingPage.jsx";
import { getServiceLandingPage } from "./seo/serviceLandingPages.js";
const TempleTours = lazy(() => import("./temples/TempleTours.jsx"));
const DriverRegistration = lazy(() => import("./drivers/DriverRegistration.jsx"));
const DriverAdmin = lazy(() => import("./pages/admin/AdminDashboard.jsx"));
const CabAttachment = lazy(() => import("./drivers/CabAttachment.jsx"));
const TourPackages = lazy(() => import("./tours/TourPackages.jsx"));
const KodaikanalTour = lazy(() => import("./pages/tours/KodaikanalTour.jsx"));

const services = [
  { id: "daily", title: "Daily rides", subtitle: "Point-to-point across Chennai", icon: "⌁" },
  { id: "oneway", title: "Outstation one-way", subtitle: "Pay for your journey", icon: "↗" },
  { id: "roundtrip", title: "Outstation round trip", subtitle: "Return travel made easy", icon: "↔" },
  { id: "rentals", title: "Hourly Rental", subtitle: "Book a cab by the hour", icon: "◷" },
];

const serviceVisuals = {
  daily: { image: "/daily-ride-passenger.webp", alt: "Passenger enjoying a daily Chennai cab ride", headline: "Everyday city rides", caption: "A comfortable ride for your Chennai day." },
  oneway: { image: "/outstation-oneway-passenger.webp", alt: "Passenger enjoying a one-way road trip", headline: "Ride out of town", caption: "Your one-way journey starts here." },
  roundtrip: { image: "/outstation-roundtrip-passenger.webp", alt: "Family enjoying an outstation return journey", headline: "Go there and back", caption: "Plan your outstation return with ease." },
  rentals: { image: "/hourly-rental-passenger.webp", alt: "Passenger using a cab for a day around Chennai", headline: "A cab by the hour", caption: "Flexible rides for plans around the city." },
};

const DEFAULT_WHATSAPP_NUMBER = "919444564127";
const DEFAULT_PAGE_SETTINGS = {
  booking_enabled: true,
  temple_tours_enabled: true,
  tour_packages_enabled: true,
  driver_registration_enabled: true,
  cab_attachment_enabled: true,
};
const PAGE_STORAGE_KEYS = {
  booking_enabled: "cabconnect-booking-enabled",
  temple_tours_enabled: "cabconnect-temple-tours-enabled",
  tour_packages_enabled: "cabconnect-tour-packages-enabled",
  driver_registration_enabled: "cabconnect-driver-registration-enabled",
  cab_attachment_enabled: "cabconnect-cab-attachment-enabled",
};
const PAGE_SETTING_BY_STORAGE_KEY = Object.fromEntries(
  Object.entries(PAGE_STORAGE_KEYS).map(([key, storageKey]) => [storageKey, key]),
);
const BOOKING_CATEGORIES = ["daily", "rentals", "oneway", "roundtrip"];
const BOOKING_CATEGORY_STORAGE_KEYS = Object.fromEntries(BOOKING_CATEGORIES.map((key) => [key, `cabconnect-booking-category-${key}-enabled`]));
const getInitialBookingService = () => {
  const requestedService = new URLSearchParams(window.location.search).get("service");
  return BOOKING_CATEGORIES.includes(requestedService) ? requestedService : "daily";
};
const homepageTemples = ["palani", "tiruchendur", "thiruthani", "swamimalai"]
  .map((id) => temples.find((temple) => temple.id === id)).filter(Boolean);

// Indicative Chennai estimates; partners must confirm availability and final quotes.
const vehicles = [
  { id: "dzire", label: "Sedan", category: "Comfort sedan", passengers: 4, luggage: 2, perKm: 20, shortTripPerKm: 20, outstationOneWayPerKm: 15, outstationRoundTripPerKm: 14, localPackages: { 4: 1300, 8: 2300, 12: 3200 }, extraHourRate: 250, driverAllowancePerDay: 500, minCityFare: 150 },
  { id: "ertiga", label: "SUV", category: "MPV", passengers: 6, luggage: 3, perKm: 28, shortTripPerKm: 30, outstationOneWayPerKm: 20, outstationRoundTripPerKm: 19, localPackages: { 4: 2000, 8: 3300, 12: 4700 }, extraHourRate: 350, driverAllowancePerDay: 600, minCityFare: 200 },
];

const money = (amount) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Math.round(amount));
const localDateValue = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const inclusiveTripDays = (start, end) => {
  if (!start || !end) return "1";
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  const startUtc = Date.UTC(startYear, startMonth - 1, startDay);
  const endUtc = Date.UTC(endYear, endMonth - 1, endDay);
  return String(Math.max(1, Math.floor((endUtc - startUtc) / 86400000) + 1));
};
const isValidCoordinates = (coordinates) => Number.isFinite(coordinates?.lat) && Number.isFinite(coordinates?.lon)
  && Math.abs(coordinates.lat) <= 90 && Math.abs(coordinates.lon) <= 180;
const isWithinIndia = (coordinates) => isValidCoordinates(coordinates)
  && isIndianCoordinate(coordinates.lat, coordinates.lon);
const initialForm = {
  pickup: "",
  pickupCoords: null,
  destination: "",
  destinationCoords: null,
  vehicle: "dzire",

  date: "",
  returnDate: "",
  time: "09:00",
  passengers: "2",
  hours: "4",
  rentalPackage: "4-40",
  tripDays: "1",
  name: "",
  phone: "",
  notes: "",
};


function MapClickHandler({ onPick }) {
  useMapEvents({
    click(event) {
      onPick({ lat: event.latlng.lat, lon: event.latlng.lng });
    },
  });
  return null;
}

function MapViewport({ center }) {
  const map = useMap();

  useEffect(() => {
    map.flyTo([center.lat, center.lon], 15, { duration: 0.8 });
  }, [center, map]);

  return null;
}

function GoogleMapPicker({ apiKey, center, onPick }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onPickRef = useRef(onPick);
  const centerRef = useRef(center);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    onPickRef.current = onPick;
  }, [onPick]);

  useEffect(() => {
    centerRef.current = { lat: center.lat, lon: center.lon };
    if (mapRef.current) mapRef.current.panTo({ lat: center.lat, lng: center.lon });
    if (markerRef.current) markerRef.current.setPosition({ lat: center.lat, lng: center.lon });
  }, [center.lat, center.lon]);

  useEffect(() => {
    let cancelled = false;
    let clickListener;
    let marker;
    loadGoogleMapsLibrary(apiKey, "maps").then(({ Map, Marker }) => {
      if (cancelled) return;
      if (!containerRef.current) throw new Error("The map container is unavailable.");
      const current = centerRef.current;
      const map = new Map(containerRef.current, {
        center: { lat: current.lat, lng: current.lon },
        zoom: 15,
        clickableIcons: false,
        fullscreenControl: false,
        mapTypeControl: false,
        streetViewControl: false,
        gestureHandling: "greedy",
      });
      marker = new Marker({ map, position: { lat: current.lat, lng: current.lon } });
      mapRef.current = map;
      markerRef.current = marker;
      clickListener = map.addListener("click", (event) => {
        if (!event.latLng) return;
        const coordinates = { lat: event.latLng.lat(), lon: event.latLng.lng() };
        marker.setPosition({ lat: coordinates.lat, lng: coordinates.lon });
        onPickRef.current(coordinates);
      });
    }).catch((error) => {
      if (!cancelled) setLoadError(error.message || "Check that the Maps JavaScript API is enabled for this key.");
    });

    return () => {
      cancelled = true;
      clickListener?.remove();
      marker?.setMap(null);
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [apiKey]);

  return (
    <>
      <div className="location-map" ref={containerRef} />
      {loadError && <p className="map-google-error" role="alert">Google Maps could not load: {loadError}</p>}
    </>
  );
}

function getLocationErrorMessage(error) {
  if (error?.code === 1) return "Location permission denied. Allow location access for this site in browser settings, then try again.";
  if (error?.code === 2) return "Your device could not determine its location. Turn on Location Services and try again.";
  if (error?.code === 3) return "Location lookup timed out. Try again or place the pin manually.";
  return "Location unavailable. Check browser location permission or place the pin manually.";
}

function LocationPicker({ title, initialCoords, onClose, onConfirm }) {
  const [selected, setSelected] = useState(initialCoords || { lat: 13.0827, lon: 80.2707 });
  const [locationStatus, setLocationStatus] = useState(initialCoords ? "selected" : "ready");
  const [locationError, setLocationError] = useState("");
  const [saving, setSaving] = useState(false);
  const [mapSearch, setMapSearch] = useState("");

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      setLocationStatus("unavailable");
      return;
    }

    setLocationStatus("locating");
    setLocationError("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const currentLocation = { lat: coords.latitude, lon: coords.longitude };
        setSelected(currentLocation);
        setLocationStatus("found");
        setLocationError("");
        void confirmLocation(currentLocation);
      },
      (error) => {
        setLocationStatus("unavailable");
        setLocationError(getLocationErrorMessage(error));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  async function confirmLocation(coordinates) {
    setSaving(true);
    try {
      await onConfirm(coordinates);
    } finally {
      setSaving(false);
    }
  }

  function confirmSelection() {
    void confirmLocation(selected);
  }

  return (
    <div className="map-picker-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="map-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="map-picker-title">
        <header className="map-picker-header">
          <div><span className="card-step">PIN YOUR LOCATION</span><h3 id="map-picker-title">Choose {title.toLowerCase()} on map</h3></div>
          <button className="map-picker-close" type="button" onClick={onClose} aria-label="Close map">×</button>
        </header>
        <div className="map-picker-search">
          <AddressAutocomplete
            id="map-location-search"
            label="Search for a place or landmark"
            value={mapSearch}
            onChange={(value, coordinates) => {
              setMapSearch(value);
              if (coordinates) {
                setSelected(coordinates);
                setLocationStatus("selected");
                setLocationError("");
              }
            }}
            placeholder="Temple, street, area or landmark"
            searchContext=""
            showMap={false}
          />
        </div>
        <div className="map-picker-tools">
          <p className={`map-picker-help ${locationStatus === "unavailable" ? "location-error" : ""}`} role="status" aria-live="polite">{locationStatus === "locating" ? "Finding your current location…" : locationStatus === "unavailable" ? locationError : "Pan and zoom to the exact spot, then tap the map to place your pin."}</p>
          <button className="map-current-location" type="button" onClick={useCurrentLocation} disabled={locationStatus === "locating" || saving}>◎ <span>{saving ? "Selecting…" : locationStatus === "locating" ? "Locating…" : "Use my location"}</span></button>
        </div>
        {environment.googleMapsApiKey ? (
          <GoogleMapPicker
            apiKey={environment.googleMapsApiKey}
            center={selected}
            onPick={(coordinates) => { setSelected(coordinates); setMapSearch(""); setLocationStatus("selected"); }}
          />
        ) : (
          <MapContainer center={[selected.lat, selected.lon]} zoom={13} scrollWheelZoom className="location-map">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <MapViewport center={selected} />
            <MapClickHandler onPick={(coordinates) => { setSelected(coordinates); setMapSearch(""); setLocationStatus("selected"); }} />
            <CircleMarker center={[selected.lat, selected.lon]} radius={10} pathOptions={{ color: "#fff", weight: 3, fillColor: "#d94e3b", fillOpacity: 1 }} />
          </MapContainer>
        )}
        <footer className="map-picker-footer">
          <span>{selected.lat.toFixed(5)}, {selected.lon.toFixed(5)}</span>
          <div><button className="map-picker-cancel" type="button" onClick={onClose} disabled={saving}>Cancel</button><button className="map-picker-confirm" type="button" onClick={confirmSelection} disabled={saving}>{saving ? "Saving…" : "Use this location"}</button></div>
        </footer>
      </section>
    </div>
  );
}

async function reverseGeocodeLocation(coordinates, apiKey) {
  if (apiKey) return reverseGeocodeGoogleLocation(coordinates, apiKey);
  const params = new URLSearchParams({ lat: coordinates.lat, lon: coordinates.lon, lang: "en" });
  try {
    const response = await fetch(`https://photon.komoot.io/reverse?${params.toString()}`);
    if (!response.ok) throw new Error("Photon reverse lookup failed");
    const data = await response.json();
    const properties = data.features?.[0]?.properties;
    const place = properties?.name || properties?.street || properties?.locality || properties?.city;
    const area = [properties?.district, properties?.city, properties?.state].filter((part) => part && part !== place);
    if (place) return [place, ...area].join(", ");
  } catch {
    // Try the secondary OpenStreetMap geocoder below.
  }

  const fallbackParams = new URLSearchParams({ lat: coordinates.lat, lon: coordinates.lon, format: "jsonv2", "accept-language": "en" });
  const fallbackResponse = await fetch(`https://nominatim.openstreetmap.org/reverse?${fallbackParams.toString()}`, {
    headers: { Accept: "application/json" },
    referrerPolicy: "strict-origin-when-cross-origin",
  });
  if (!fallbackResponse.ok) throw new Error("The address lookup service is unavailable.");
  const fallbackData = await fallbackResponse.json();
  if (!fallbackData.display_name) throw new Error("No nearby street or area name was found.");
  return fallbackData.display_name;
}

const PINNED_LOCATION_LABEL = "Map pin selected (address unavailable)";

function AddressAutocomplete({ label, value, onChange, placeholder, required = false, coords, onMapPick, minChars = 3, id, error, showMap = true, showCurrentLocation = false, className = "", searchContext = "", stateOnly = "", deferSuggestionsUntilFocus = true }) {
  const selectedAddressRef = useRef("");
  const googleSessionTokenRef = useRef(null);
  const selectionRequestRef = useRef(0);
  const [autocompleteActive, setAutocompleteActive] = useState(!deferSuggestionsUntilFocus);
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searchMessage, setSearchMessage] = useState("");
  const [mapOpen, setMapOpen] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");
  const [hideLocationConfirmation, setHideLocationConfirmation] = useState(false);

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      setLocationMessage("This browser does not support device location.");
      return;
    }

    setLocationLoading(true);
    setLocationMessage("Finding your current location…");
    navigator.geolocation.getCurrentPosition(async ({ coords: current }) => {
      const coordinates = { lat: current.latitude, lon: current.longitude };
      let address = PINNED_LOCATION_LABEL;
      let addressUnavailable = false;
      try {
        address = await reverseGeocodeLocation(coordinates, environment.googleMapsApiKey);
      } catch {
        addressUnavailable = true;
      }
      selectedAddressRef.current = address;
      onChange(address, coordinates);
      setSuggestions([]);
      setOpen(false);
      setHideLocationConfirmation(true);
      setLocationMessage(addressUnavailable
        ? "Nearby address lookup is unavailable; add a landmark if needed."
        : "");
      setLocationLoading(false);
    }, (error) => {
      const message = error.code === 1
        ? "Location access was denied. Allow it in browser settings and try again."
        : error.code === 3
          ? "Location lookup timed out. Please try again."
          : "Could not get your location. Turn on device location and try again.";
      setLocationMessage(message);
      setLocationLoading(false);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }

  useEffect(() => {
    if (!autocompleteActive) return undefined;
    const query = value.trim();
    if (query.length < minChars || query === selectedAddressRef.current) return;

    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setSearchMessage("");
      try {
        let results;
        if (environment.googleMapsApiKey) {
          const result = await fetchGooglePlaceSuggestions(query, environment.googleMapsApiKey, {
            sessionToken: googleSessionTokenRef.current,
            searchContext,
          });
          googleSessionTokenRef.current = result.sessionToken;
          results = result.suggestions.map(({ placePrediction }) => {
            const label = placePrediction.text?.toString?.() || "";
            const main = placePrediction.mainText?.toString?.() || label;
            const detail = placePrediction.secondaryText?.toString?.() || "";
            return { label, main, detail, placePrediction };
          }).filter((item) => item.label);
        } else {
          const params = photonSearchParams(query, { searchContext, stateOnly, limit: 10 });
          let data;
          try {
            const response = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
              signal: controller.signal,
              headers: { Accept: "application/json" },
            });
            if (!response.ok) throw new Error("Photon address search unavailable");
            data = await response.json();
          } catch (error) {
            if (controller.signal.aborted) throw error;
            const fallbackParams = new URLSearchParams({
              q: [query, searchContext].filter(Boolean).join(", "),
              format: "jsonv2",
              addressdetails: "1",
              countrycodes: "in",
              limit: "10",
            });
            const fallbackResponse = await fetch(`https://nominatim.openstreetmap.org/search?${fallbackParams.toString()}`, {
              signal: controller.signal,
              headers: { Accept: "application/json" },
              referrerPolicy: "strict-origin-when-cross-origin",
            });
            if (!fallbackResponse.ok) throw error;
            const fallbackResults = await fallbackResponse.json();
            results = fallbackResults.map((place) => ({
              label: place.display_name,
              main: place.name || place.address?.amenity || place.address?.road || place.address?.suburb || place.address?.city || place.display_name,
              detail: "OpenStreetMap address data",
              coordinates: [Number(place.lon), Number(place.lat)],
            })).filter((item) => item.label && Number.isFinite(item.coordinates[0]) && Number.isFinite(item.coordinates[1]));
          }
          if (data) {
            results = rankIndianPlaceFeatures(data.features, query, stateOnly).map((feature) => {
              const p = feature.properties || {};
              const main = p.name || p.street || p.locality || p.city || p.county || "";
              const parts = [p.street && p.street !== main ? p.street : "", p.district, p.city, p.state, p.country]
                .filter((part, index, all) => part && all.indexOf(part) === index && part !== main);
              return {
                label: [main, ...parts].filter(Boolean).join(", "),
                main: main || [p.city, p.state, p.country].filter(Boolean).join(", "),
                detail: parts.join(", "),
                coordinates: feature.geometry?.coordinates || null,
              };
            }).filter((item, index, all) => item.label && all.findIndex((other) => other.label === item.label) === index);
          }
        }
        if (cancelled) return;
        setSuggestions(results);
        setSearchMessage(results.length ? "" : "No close match found in India. Add the area or city name, or pin the exact spot on the map.");
        setOpen(true);
      } catch (error) {
        if (!cancelled && error.name !== "AbortError") {
          setSuggestions([]);
          setSearchMessage(environment.googleMapsApiKey
            ? "Google Maps search is temporarily unavailable. Check that Places API (New) is enabled and choose the exact spot on the map."
            : "Location search is temporarily unavailable. You can still choose the exact spot on the map.");
          setOpen(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, minChars, searchContext, stateOnly, autocompleteActive]);

  async function choose(item) {
    const requestId = selectionRequestRef.current + 1;
    selectionRequestRef.current = requestId;
    let selectedPlace = item;
    setLoading(Boolean(item.placePrediction));
    try {
      if (item.placePrediction) {
        selectedPlace = await resolveGooglePlacePrediction(item.placePrediction);
      } else if (item.coordinates) {
        selectedPlace = { ...item, coordinates: { lon: item.coordinates[0], lat: item.coordinates[1] } };
      }
      if (requestId !== selectionRequestRef.current) return;
    } catch (error) {
      if (requestId !== selectionRequestRef.current) return;
      setSuggestions([]);
      setSearchMessage(error.message || "The selected place could not be verified.");
      setOpen(true);
      return;
    } finally {
      if (requestId === selectionRequestRef.current) setLoading(false);
    }
    selectedAddressRef.current = selectedPlace.label;
    googleSessionTokenRef.current = null;
    onChange(selectedPlace.label, selectedPlace.coordinates || null);
    setHideLocationConfirmation(false);
    setLocationMessage("");
    setSearchMessage("");
    setSuggestions([]);
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleKeyDown(event) {
    if (!open || suggestions.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
    } else if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      choose(suggestions[activeIndex]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className={`field field-full address-field ${className}`}>
      {label && <label className="address-label" htmlFor={id}>{label} {required && <b>*</b>}</label>}
      <div className="address-input-row">
        <div className="address-input-wrap">
        <input
          id={id}
          required={required}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          value={value}
          onChange={(event) => {
            const nextValue = event.target.value;
            selectionRequestRef.current += 1;
            setLoading(false);
            if (selectedAddressRef.current) googleSessionTokenRef.current = null;
            selectedAddressRef.current = "";
            onChange(nextValue, null);
            setHideLocationConfirmation(false);
            setLocationMessage("");
            setAutocompleteActive(true);
            setActiveIndex(-1);
            setSuggestions([]);
            setOpen(false);
            setSearchMessage("");
            if (nextValue.trim().length < minChars) {
              setLoading(false);
            }
          }}
          onFocus={() => { setAutocompleteActive(true); if (suggestions.length) setOpen(true); }}
          onBlur={() => setTimeout(() => setOpen(false), 140)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
        />
        {loading && <span className="address-loading" aria-label="Searching addresses" />}
        {open && (suggestions.length > 0 || searchMessage) && (
          <div className="address-suggestions" role="listbox">
            {suggestions.map((item, index) => (
              <button
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className={`address-suggestion ${index === activeIndex ? "active" : ""}`}
                key={`${item.label}-${index}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(item)}
              >
                <span className="suggestion-pin">⌖</span>
                <span className="suggestion-copy">
                  <strong>{item.main}</strong>
                  {item.detail && <small>{item.detail}</small>}
                </span>
                <span className="suggestion-arrow">↗</span>
              </button>
            ))}
            {searchMessage && <div className="suggestion-empty" role="status">{searchMessage}</div>}
            {suggestions.length > 0 && <div className={`suggestion-attribution ${environment.googleMapsApiKey ? "google-maps-attribution" : ""}`}>{environment.googleMapsApiKey ? "Google Maps" : "Address data © OpenStreetMap contributors"}</div>}
          </div>
        )}
        </div>
        {showCurrentLocation && <button className="current-location-button" type="button" onClick={useCurrentLocation} disabled={locationLoading}><span aria-hidden="true">◎</span>{locationLoading ? "Locating…" : "Use my location"}</button>}
        {showMap && <button className="map-pick-button" type="button" onClick={() => setMapOpen(true)} aria-label={`Choose ${typeof label === "string" ? label : "location"} on map`} title="Choose on map">
          <span aria-hidden="true">⌖</span><span>Map</span>
        </button>}
      </div>
      {error && <small className="driver-error" id={`${id}-error`}>{error}</small>}
      {locationMessage && <small className="current-location-message" role="status">{locationMessage}</small>}
      {coords && !locationMessage && !hideLocationConfirmation && <span className="location-confirmed">Precise location coordinates saved</span>}
      {mapOpen && <LocationPicker
        title={typeof label === "string" ? label : "destination"}
        initialCoords={coords}
        onClose={() => setMapOpen(false)}
        onConfirm={async (coordinates) => {
          let address = PINNED_LOCATION_LABEL;
          try {
            address = await reverseGeocodeLocation(coordinates, environment.googleMapsApiKey);
            setLocationMessage("");
          } catch {
            setLocationMessage("The map pin and coordinates were saved, but the address lookup is unavailable. You can enter a nearby landmark for clarity.");
          }
          selectedAddressRef.current = address;
          setHideLocationConfirmation(false);
          onMapPick(address, coordinates);
          setMapOpen(false);
        }}
      />}
    </div>
  );
}

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [templePage, setTemplePage] = useState(() => window.location.hash === "#temple-tours");
  const [showTempleIntro, setShowTempleIntro] = useState(() => window.location.hash === "#temple-tours");
  const [showTourIntro, setShowTourIntro] = useState(() => isTourPath(window.location.pathname));
  const [driverPage, setDriverPage] = useState(() => isDriverRegisterPath(window.location.pathname));
  const [driverAdminPage, setDriverAdminPage] = useState(() => isDriverAdminPath(window.location.pathname));
  const [attachmentPage, setAttachmentPage] = useState(() => isCabAttachmentPath(window.location.pathname));
  const [menuOpen, setMenuOpen] = useState(false);
  const [pageSettings, setPageSettings] = useState(() => Object.fromEntries(
    Object.entries(PAGE_STORAGE_KEYS).map(([key, storageKey]) => {
      const stored = window.localStorage.getItem(storageKey);
      return [key, stored === null ? DEFAULT_PAGE_SETTINGS[key] : stored !== "false"];
    }),
  ));
  const [bookingCategories, setBookingCategories] = useState(() => Object.fromEntries(BOOKING_CATEGORIES.map((key) => {
    const stored = window.localStorage.getItem(BOOKING_CATEGORY_STORAGE_KEYS[key]);
    return [key, stored === null ? true : stored !== "false"];
  })));
  const [unpublishedTempleIds, setUnpublishedTempleIds] = useState(() => {
    try { return JSON.parse(window.localStorage.getItem("cabconnect-unpublished-temple-ids") || "[]"); }
    catch { return []; }
  });
  const [bookingSettingsReady, setBookingSettingsReady] = useState(environment.isDevelopment);
  const [bookingSettingsMessage, setBookingSettingsMessage] = useState(() => environment.isDevelopment
    ? "Local preview only. To control pages for all visitors, apply the site settings migration in Supabase and publish the updated site."
    : "");
  const [pricingRules, setPricingRules] = useState(null);
  const lastPathRef = useRef(window.location.pathname);
  const handleTempleIntroComplete = useCallback(() => setShowTempleIntro(false), []);
  const handleTourIntroComplete = useCallback(() => setShowTourIntro(false), []);
  useEffect(() => {
    if (environment.isDevelopment) {
      const syncLocalSetting = (event) => {
        if (!event.key) return;
        const key = PAGE_SETTING_BY_STORAGE_KEY[event.key];
        if (!key || event.newValue === null) return;
        setPageSettings((current) => ({ ...current, [key]: event.newValue !== "false" }));
      };
      window.addEventListener("storage", syncLocalSetting);
      const syncLocalCategory = (event) => {
        const key = Object.keys(BOOKING_CATEGORY_STORAGE_KEYS).find((category) => BOOKING_CATEGORY_STORAGE_KEYS[category] === event.key);
        if (key && event.newValue !== null) setBookingCategories((current) => ({ ...current, [key]: event.newValue !== "false" }));
      };
      window.addEventListener("storage", syncLocalCategory);
      return () => { window.removeEventListener("storage", syncLocalSetting); window.removeEventListener("storage", syncLocalCategory); };
    }

    let active = true;
    const loadSetting = () => Promise.all([fetchPageSettings(), fetchBookingCategories(), fetchUnpublishedTempleIds()]).then(([settings, categories, hiddenTemples]) => {
      if (!active) return;
      setPageSettings(settings);
      setBookingCategories(categories);
      setUnpublishedTempleIds(hiddenTemples);
      Object.entries(settings).forEach(([key, enabled]) => {
        window.localStorage.setItem(PAGE_STORAGE_KEYS[key], String(enabled));
      });
      setBookingSettingsMessage("");
      setBookingSettingsReady(true);
    }).catch((error) => {
      if (!active) return;
      setBookingSettingsMessage(error.message || "Website booking settings could not be loaded.");
      setBookingSettingsReady(false);
    });
    const syncLocalSetting = (event) => {
      if (!active || !event.key) return;
      const key = PAGE_SETTING_BY_STORAGE_KEY[event.key];
      if (key && event.newValue !== null) setPageSettings((current) => ({ ...current, [key]: event.newValue !== "false" }));
      const category = Object.keys(BOOKING_CATEGORY_STORAGE_KEYS).find((item) => BOOKING_CATEGORY_STORAGE_KEYS[item] === event.key);
      if (category && event.newValue !== null) setBookingCategories((current) => ({ ...current, [category]: event.newValue !== "false" }));
    };
    void loadSetting();
    const refreshInterval = window.setInterval(() => { if (document.visibilityState === "visible") void loadSetting(); }, 30000);
    window.addEventListener("focus", loadSetting);
    window.addEventListener("storage", syncLocalSetting);
    return () => {
      active = false;
      window.clearInterval(refreshInterval);
      window.removeEventListener("focus", loadSetting);
      window.removeEventListener("storage", syncLocalSetting);
    };
  }, []);

  const updateUnpublishedTemple = useCallback(async (templeId, published) => {
    const next = published
      ? unpublishedTempleIds.filter((id) => id !== templeId)
      : [...new Set([...unpublishedTempleIds, templeId])];
    if (environment.isDevelopment) {
      window.localStorage.setItem("cabconnect-unpublished-temple-ids", JSON.stringify(next));
      setUnpublishedTempleIds(next);
      return;
    }
    const saved = await saveUnpublishedTempleIds(next);
    setUnpublishedTempleIds(saved);
  }, [unpublishedTempleIds]);
  useEffect(() => {
    let active = true;
    fetchPublicFarePricingRules().then((rules) => { if (active) setPricingRules(rules); }).catch(() => {
      // Until the pricing migration is configured, retain the established fare defaults.
    });
    return () => { active = false; };
  }, []);
  const activeVehicles = useMemo(() => applyPricingRules(vehicles, pricingRules), [pricingRules]);
  const activeTariff = pricingRules?.tariff || OUTSTATION_TARIFF;
  const rentalPackages = useMemo(() => getHourlyRentalPackages(activeTariff), [activeTariff]);
  const updatePageSetting = useCallback(async (key, enabled) => {
    if (environment.isDevelopment) {
      window.localStorage.setItem(PAGE_STORAGE_KEYS[key], String(enabled));
      setPageSettings((current) => ({ ...current, [key]: enabled }));
      return "local";
    }
    const saved = await savePageSetting(key, enabled);
    window.localStorage.setItem(PAGE_STORAGE_KEYS[key], String(saved));
    setPageSettings((current) => ({ ...current, [key]: saved }));
    setBookingSettingsMessage("");
    return "site";
  }, []);
  const updateBookingCategory = useCallback(async (key, enabled) => {
    if (environment.isDevelopment) {
      window.localStorage.setItem(BOOKING_CATEGORY_STORAGE_KEYS[key], String(enabled));
      setBookingCategories((current) => ({ ...current, [key]: enabled }));
      return "local";
    }
    const saved = await saveBookingCategory(key, enabled);
    window.localStorage.setItem(BOOKING_CATEGORY_STORAGE_KEYS[key], String(saved));
    setBookingCategories((current) => ({ ...current, [key]: saved }));
    setBookingSettingsMessage("");
    return "site";
  }, []);

  useEffect(() => {
    const syncPage = () => {
      const hash = window.location.hash;
      const nextPath = window.location.pathname;
      const pathChanged = nextPath !== lastPathRef.current;
      lastPathRef.current = nextPath;
      setPathname(nextPath);
      setDriverPage(isDriverRegisterPath(nextPath));
      setDriverAdminPage(isDriverAdminPath(nextPath));
      setAttachmentPage(isCabAttachmentPath(nextPath));
      setTemplePage(hash === "#temple-tours");
      setShowTempleIntro(hash === "#temple-tours");
      if (!isTourPath(nextPath)) setShowTourIntro(false);
      else if (pathChanged) setShowTourIntro(true);
      if (hash && hash !== "#temple-tours") {
        requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView());
      }
    };
    window.addEventListener("hashchange", syncPage);
    window.addEventListener("popstate", syncPage);
    return () => {
      window.removeEventListener("hashchange", syncPage);
      window.removeEventListener("popstate", syncPage);
    };
  }, []);
  const [serviceState, setService] = useState(getInitialBookingService);
  // 0 = route panel, 1 = details/contact panel
  const [bookingStep, setBookingStep] = useState(0);
  const bookingFormRef = useRef(null);
  const bookingStageRef = useRef(null);
  const lastBookingStepRef = useRef(bookingStep);
  // Per-vehicle fares shown on vehicle cards (Ola/Uber style)
  const [allFares, setAllFares] = useState({});
  const [allFaresLoading, setAllFaresLoading] = useState(false);
  const autoFareTimerRef = useRef(null);
  const bookingCategoryEnabled = (key) => bookingCategories[key] !== false;
  const firstEnabledBookingCategory = () => BOOKING_CATEGORIES.find(bookingCategoryEnabled);
  const service = pageSettings.booking_enabled && !bookingCategoryEnabled(serviceState)
    ? firstEnabledBookingCategory() || serviceState
    : serviceState;
  const confirmationServiceName = services.find((item) => item.id === service)?.title || service;
  const isOutstation = ["oneway", "roundtrip"].includes(service);
  const activeRideTab = service === "rentals" ? "rentals" : isOutstation ? "outstation" : "daily";
  const departureMode = "schedule";
  const [form, setForm] = useState(initialForm);
  const confirmationVehicle = activeVehicles.find((item) => item.id === form.vehicle);
  const [notice, setNotice] = useState("");
  const [bookingReceipt, setBookingReceipt] = useState(null);
  const [allFaresError, setAllFaresError] = useState("");
  const [bookingSaving, setBookingSaving] = useState(false);
  const [whatsappLink, setWhatsappLink] = useState("");
  const [submissionId, setSubmissionId] = useState(createSubmissionId);
  const allFaresRequestRef = useRef(0);

  useEffect(() => {
    if (lastBookingStepRef.current === bookingStep) return;
    lastBookingStepRef.current = bookingStep;
    bookingStageRef.current?.focus({ preventScroll: true });
    if (window.matchMedia("(max-width: 700px)").matches) {
      bookingStageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [bookingStep]);

  const today = useMemo(() => localDateValue(new Date()), []);
  const selectedRentalPackage = useMemo(
    () => rentalPackages.find((item) => item.id === form.rentalPackage)
      || rentalPackages.find((item) => String(item.hours) === String(form.hours))
      || rentalPackages.find((item) => item.id === "4-40")
      || rentalPackages[0],
    [rentalPackages, form.rentalPackage, form.hours],
  );
  const selectedRideFare = allFares[form.vehicle] || null;
  const timeParts = splitTime12h(form.time);
  const selectedRide = activeVehicles.find((vehicle) => vehicle.id === form.vehicle);
  const hasFareRoute = service === "rentals"
    ? form.pickup.trim().length > 0
    : form.pickup.trim().length > 0 && isValidCoordinates(form.pickupCoords)
      && form.destination.trim().length > 0 && isValidCoordinates(form.destinationCoords);
  const fareCalculationPending = allFaresLoading || (hasFareRoute && !allFaresError && Object.keys(allFares).length === 0);
  const tourRoute = isTourPath(pathname);
  const serviceLandingPage = getServiceLandingPage(pathname);
  const homeHref = (section) => `${driverPage || driverAdminPage || attachmentPage || tourRoute || serviceLandingPage ? "/" : ""}#${section}`;

  function clearAllFares() {
    allFaresRequestRef.current += 1;
    if (autoFareTimerRef.current) window.clearTimeout(autoFareTimerRef.current);
    autoFareTimerRef.current = null;
    setAllFares({});
    setAllFaresError("");
    setAllFaresLoading(false);
  }

  function update(field, value, coordinates = undefined) {
    const nextValue = field === "phone" ? limitPhoneDigits(value) : value;
    setForm((current) => {
      const next = {
        ...current,
        [field]: nextValue,
        ...(field === "pickup" ? { pickupCoords: coordinates } : {}),
        ...(field === "destination" ? { destinationCoords: coordinates } : {}),
      };
      if (field === "rentalPackage") {
        const pkg = rentalPackages.find((item) => item.id === nextValue);
        if (pkg) next.hours = String(pkg.hours);
      }
      if (field === "passengers" && Number(nextValue) > (activeVehicles.find((vehicle) => vehicle.id === next.vehicle)?.passengers || 0)) {
        const suitableVehicle = activeVehicles.find((vehicle) => Number(nextValue) <= vehicle.passengers);
        if (suitableVehicle) next.vehicle = suitableVehicle.id;
      }
      if (field === "date" && next.returnDate && next.returnDate < nextValue) next.returnDate = "";
      if (field === "date" || field === "returnDate") next.tripDays = inclusiveTripDays(next.date, next.returnDate);
      return next;
    });
    setNotice("");
    setWhatsappLink("");
    if (["pickup", "destination", "tripDays", "rentalPackage"].includes(field)) {
      clearAllFares();
    }
  }

  /** Calculate all displayed vehicle fares from the selected route. */
  async function calculateAllFares(requestId) {
    try {
      const days = Math.max(1, Number(form.tripDays) || 1);
      let distanceKm = null;
      let routeDurationHours = null;
      let tollEstimateIncluded = false;
      let tolls = null;

      if (service !== "rentals") {
        const pickup = form.pickupCoords;
        const destination = form.destinationCoords;
        if (!isWithinIndia(pickup) || !isWithinIndia(destination)) {
          throw new Error("Choose pickup and destination locations within India.");
        }
        const routePoints = service === "roundtrip" ? [pickup, destination, pickup] : [pickup, destination];
        const routeEstimate = await getDrivingRouteEstimate(routePoints, environment.googleMapsApiKey);
        distanceKm = service === "roundtrip" ? routeEstimate.firstLegDistanceKm : routeEstimate.distanceKm;
        routeDurationHours = routeEstimate.durationHours ?? 0;
        if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
          throw new Error("A complete road route could not be verified. Please request a manual quotation.");
        }
        tollEstimateIncluded = service !== "daily" && Boolean(routeEstimate.tollEstimateIncluded);
        // Route/toll estimates already cover the full return route for round trips.
        tolls = tollEstimateIncluded ? routeEstimate.tollAmount : null;
      }

      const fares = {};
      for (const vehicle of activeVehicles) {
        if (service === "rentals") {
          const rental = calculateLocalPackage(selectedRentalPackage, vehicle, activeTariff);
          fares[vehicle.id] = {
            total: rental.packageCharge,
            tolls: null,
            tollEstimateIncluded: false,
            packageHours: rental.packageHours,
            includedKm: rental.includedKm,
            distanceCharge: 0,
            hourlyCharge: rental.packageCharge,
            driverAllowance: 0,
          };
          continue;
        }

        const ratePerKm = ["oneway", "roundtrip"].includes(service)
          ? service === "oneway" ? vehicle.outstationOneWayPerKm : vehicle.outstationRoundTripPerKm
          : distanceKm < 20 ? vehicle.shortTripPerKm : vehicle.perKm;
        let distanceCharge = 0;
        let driverAllowance = 0;
        let allowanceDays = 0;
        let billedDistanceKm = distanceKm;
        let pricedDistanceKm = distanceKm;
        if (service === "daily") {
          billedDistanceKm = Math.max(distanceKm, Number(activeTariff.dailyMinimumKm) || 1);
          const minFare = vehicle.minCityFare ?? activeTariff.minCityFare ?? 150;
          distanceCharge = Math.max(billedDistanceKm * ratePerKm, minFare);
        } else if (service === "oneway") {
          const estimate = calculateOutstationFare(distanceKm, vehicle, days, false, activeTariff, tolls || 0, routeDurationHours);
          distanceCharge = estimate.distanceCharge;
          driverAllowance = estimate.driverAllowance;
          allowanceDays = estimate.allowanceDays;
          billedDistanceKm = estimate.billedDistanceKm;
        } else if (service === "roundtrip") {
          // The routed return journey already consists of the outbound and return legs.
          // Extra calendar days affect the daily minimum and allowance, not route kilometres.
          pricedDistanceKm = distanceKm * 2;
          const estimate = calculateOutstationFare(pricedDistanceKm, vehicle, days, true, activeTariff, tolls || 0, routeDurationHours);
          distanceCharge = estimate.distanceCharge;
          driverAllowance = estimate.driverAllowance;
          allowanceDays = estimate.allowanceDays;
          billedDistanceKm = estimate.billedDistanceKm;
        }
        fares[vehicle.id] = {
          total: distanceCharge + driverAllowance + (tolls || 0),
          tolls,
          tollEstimateIncluded,
          distanceKm: pricedDistanceKm,
          billedDistanceKm,
          distanceCharge,
          hourlyCharge: 0,
          driverAllowance,
          allowanceDays,
          ratePerKm,
          tripDays: days,
        };
      }
      if (requestId !== allFaresRequestRef.current) return;
      setAllFares(fares);
      setAllFaresError("");
    } catch (error) {
      if (requestId !== allFaresRequestRef.current) return;
      setAllFares({});
      setAllFaresError(error.message || "We couldn't price this route. You can continue with a manual quotation.");
    } finally {
      if (requestId === allFaresRequestRef.current) setAllFaresLoading(false);
    }
  }

  // Calculate prices only after the user selects precise route locations.
  useEffect(() => {
    if (autoFareTimerRef.current) window.clearTimeout(autoFareTimerRef.current);
    if (!hasFareRoute) return undefined;
    const requestId = ++allFaresRequestRef.current;
    const timer = window.setTimeout(() => {
      if (requestId !== allFaresRequestRef.current) return;
      setAllFares({});
      setAllFaresError("");
      setAllFaresLoading(true);
      void calculateAllFares(requestId);
    }, 500);
    autoFareTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (autoFareTimerRef.current === timer) autoFareTimerRef.current = null;
      if (allFaresRequestRef.current === requestId) allFaresRequestRef.current += 1;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTariff, activeVehicles, form.destination, form.destinationCoords, form.pickup, form.pickupCoords, form.rentalPackage, form.tripDays, hasFareRoute, selectedRentalPackage, service]);

  function chooseService(nextService) {
    setService(nextService);
    setBookingStep(0);
    setNotice("");
    clearAllFares();
  }

  function advanceBookingStep() {
    if (!bookingFormRef.current?.reportValidity()) return;
    if (fareCalculationPending) return;
    if (service !== "rentals" && (!isValidCoordinates(form.pickupCoords) || !isValidCoordinates(form.destinationCoords)) && !allFaresError) {
      setAllFaresError("We couldn't verify this route for an automatic estimate. Continue to send a manual quotation request.");
    }
    if (!selectedRide) {
      setAllFaresError("Choose a Sedan or SUV for this ride.");
      return;
    }
    if (Number(form.passengers) > selectedRide.passengers) {
      setAllFaresError(`${selectedRide.label} seats up to ${selectedRide.passengers} passengers. Choose a larger vehicle.`);
      return;
    }
    if (!selectedRideFare && !allFaresError) {
      setAllFaresError("An automatic estimate isn't available. Continue to send a manual quotation request.");
    }
    setBookingStep(1);
  }

  function handleBookingSubmit(event) {
    if (bookingStep < 1) {
      event.preventDefault();
      advanceBookingStep();
      return;
    }
    void submitBooking(event);
  }

  async function submitBooking(event) {
    event.preventDefault();
    setBookingSaving(true);
    setNotice("");
    setWhatsappLink("");
    setBookingReceipt(null);
    const number = (environment.whatsappNumber || DEFAULT_WHATSAPP_NUMBER).replace(/\D/g, "");
    const serviceName = services.find((item) => item.id === service)?.title || service;
    const travelDate = form.date;
    const pickupTime = form.time;
    const selectedVehicle = activeVehicles.find((item) => item.id === form.vehicle);
    if (!selectedVehicle) { setNotice("Choose a vehicle before requesting your quotation."); setBookingSaving(false); return; }
    if (Number(form.passengers) > selectedVehicle.passengers) {
      setNotice(`${selectedVehicle.label} seats up to ${selectedVehicle.passengers} passengers. Choose a suitable vehicle or reduce the passenger count.`);
      setBookingSaving(false);
      return;
    }
    const lines = [
      "Hello CabConnect Chennai, I'd like to request a cab quotation.",
      "",
      `Service: ${serviceName}`,
      `Pickup: ${form.pickup}`,
      `Destination: ${form.destination || "Not specified"}`,
      `Departure: ${travelDate} at ${formatTime12h(pickupTime)}`,
      ...(service === "roundtrip" ? [`Return date: ${form.returnDate}`] : []),
      `Passengers: ${form.passengers}`,
      `Vehicle preference: ${selectedVehicle.label}`,
      ...(selectedRideFare ? [
        `Estimated fare: ${money(selectedRideFare.total)}`,
        ...(selectedRideFare.tollEstimateIncluded
          ? ["Estimated total includes Google Maps route toll pricing using an India FASTag estimate; actual tolls may vary."]
          : [service === "daily"
            ? "Local ride estimate; any applicable FASTag tolls and interstate permits will be confirmed separately."
            : service === "rentals"
            ? "Hourly package estimate; route tolls are not included and need confirmation."
            : "Route toll pricing is unavailable and not included; please confirm the complete quotation."]),
        "Estimate only; final price subject to vehicle availability and quotation approval.",
      ] : ["Fare estimate: Not calculated; please provide a quotation."]),
      ...(service === "rentals" ? [`Rental package: ${selectedRentalPackage.label} (${selectedRentalPackage.includedKm} km limit)`] : []),
      ...(["oneway", "roundtrip"].includes(service) ? [`Trip duration (days): ${form.tripDays}`] : []),
      `Name: ${form.name}`,
      `Phone: ${form.phone}`,
      `Additional details: ${form.notes || "None"}`,
      "",
      "Please confirm availability and share the quotation. I understand this is a request, not a confirmed booking.",
    ];
    try {
      const requestId = await submitCustomerRequest({
        type: "cab_booking", name: form.name, mobile: form.phone, consent: true, submissionId,
        data: {
          service, serviceName, pickup: form.pickup,
          ...(!environment.googleMapsApiKey && isValidCoordinates(form.pickupCoords) ? { pickupCoords: form.pickupCoords } : {}),
          destination: form.destination,
          ...(!environment.googleMapsApiKey && isValidCoordinates(form.destinationCoords) ? { destinationCoords: form.destinationCoords } : {}),
          departureMode, travelDate,
          ...(service === "roundtrip" ? { returnDate: form.returnDate } : {}),
          pickupTime, passengers: Number(form.passengers),
          hours: service === "rentals" ? selectedRentalPackage.hours : null,
          includedKm: service === "rentals" ? selectedRentalPackage.includedKm : null,
          rentalPackage: service === "rentals" ? selectedRentalPackage.label : null,
          tripDays: ["oneway", "roundtrip"].includes(service) ? Number(form.tripDays) : null,
          vehicleId: form.vehicle, vehicleLabel: selectedVehicle.label, notes: form.notes,
          estimatedFare: selectedRideFare ? {
            total: selectedRideFare.total,
            tolls: selectedRideFare.tolls,
            tollEstimateIncluded: selectedRideFare.tollEstimateIncluded,
            ...(selectedRideFare.packageHours ? { packageHours: selectedRideFare.packageHours, includedKm: selectedRideFare.includedKm } : {}),
            ...(selectedRideFare.distanceKm != null ? { distanceKm: selectedRideFare.distanceKm } : {}),
            ...(selectedRideFare.billedDistanceKm != null ? { billedDistanceKm: selectedRideFare.billedDistanceKm } : {}),
            distanceCharge: selectedRideFare.distanceCharge,
            hourlyCharge: selectedRideFare.hourlyCharge,
            driverAllowance: selectedRideFare.driverAllowance,
            ...(selectedRideFare.ratePerKm != null ? { ratePerKm: selectedRideFare.ratePerKm } : {}),
            ...(selectedRideFare.allowanceDays != null ? { allowanceDays: selectedRideFare.allowanceDays } : {}),
          } : null,
        },
      });
      const bookingReference = requestId.slice(0, 8).toUpperCase();
      if (number) setWhatsappLink(`https://wa.me/${number}?text=${encodeURIComponent(`${lines.join("\n")}\n\nBooking reference: ${bookingReference}`)}`);
      setBookingReceipt({ reference: bookingReference, whatsappAvailable: Boolean(number), hasEstimate: Boolean(selectedRideFare) });
      setSubmissionId(createSubmissionId());
    } catch (error) {
      setNotice(error.message || "We could not save your request. No booking enquiry was recorded; please try again.");
    } finally {
      setBookingSaving(false);
    }
  }

  function startAnotherBooking() {
    setForm(initialForm);
    setBookingStep(0);
    setNotice("");
    setWhatsappLink("");
    setBookingReceipt(null);
    setSubmissionId(createSubmissionId());
    clearAllFares();
  }

  const hasBookingCategory = BOOKING_CATEGORIES.some(bookingCategoryEnabled);
  const publicWhatsAppNumber = String(environment.whatsappNumber || DEFAULT_WHATSAPP_NUMBER).replace(/\D/g, "");
  const supportWhatsAppUrl = `https://wa.me/${publicWhatsAppNumber}?text=${encodeURIComponent("Hi CabConnect Chennai, I have a question about a cab enquiry.")}`;
  if (driverAdminPage) return <Suspense fallback={<main className="admin-page"><div className="admin-loading">Loading administrator workspace…</div></main>}><DriverAdmin pageSettings={pageSettings} bookingCategories={bookingCategories} unpublishedTempleIds={unpublishedTempleIds} bookingSettingsReady={bookingSettingsReady} bookingSettingsMessage={bookingSettingsMessage} onPageSettingEnabledChange={updatePageSetting} onBookingCategoryEnabledChange={updateBookingCategory} onTemplePublishedChange={updateUnpublishedTemple} /></Suspense>;

  const disabledPageName = getDisabledPageName({
    driverPage,
    attachmentPage,
    templePage,
    tourRoute,
    pageSettings,
  });

  if (disabledPageName) return (
    <main className="page-disabled-state">
      <section>
        <span className="page-disabled-icon" aria-hidden="true">—</span>
        <p className="eyebrow">PAGE UNAVAILABLE</p>
        <h1>{disabledPageName} is currently unavailable.</h1>
        <p>This page is temporarily disabled. Please return to the home page or contact CabConnect for assistance.</p>
        <a className="button button-primary" href="/">Back to home</a>
      </section>
    </main>
  );

  return (
    <div className="site-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      {!driverPage && !attachmentPage && !templePage && !tourRoute && !serviceLandingPage && <div className="page-ride-backdrop" aria-hidden="true"><img src={serviceVisuals[service].image} alt="" decoding="async" /></div>}
      <div className="top-strip">
        <div className="container top-strip-inner">
          <span>Chennai rides, made refreshingly simple</span>
          <span className="top-contact"><span className="status-dot" /> Commercial cabs · Manual confirmation</span>
        </div>
      </div>

      <header className="site-header">
        <div className="container nav-inner">
          <a className="brand" href={homeHref("home")}>
            <span className="brand-mark">C<span>+</span></span>
            <span className="brand-copy"><strong>CabConnect</strong><small>CHENNAI</small></span>
            <span className="sr-only"> home</span>
          </a>
          <button className="mobile-menu-toggle" type="button" aria-label={menuOpen ? "Close navigation" : "Open navigation"} aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><span /><span /><span /></button>
          <nav className={`main-nav ${menuOpen ? "menu-open" : ""}`} aria-label="Main navigation">
            {pageSettings.booking_enabled && hasBookingCategory && <a href={homeHref("book")} onClick={() => setMenuOpen(false)}>Book a Cab</a>}
            {pageSettings.temple_tours_enabled && <a href={homeHref("temple-tours")} aria-current={templePage ? "page" : undefined} onClick={() => setMenuOpen(false)}>Temple Tours</a>}
            {pageSettings.tour_packages_enabled && <a href="/tour-packages" aria-current={tourRoute ? "page" : undefined} onClick={() => setMenuOpen(false)}>Tour Packages</a>}
            {pageSettings.driver_registration_enabled && <a href="/driver-register" aria-current={driverPage ? "page" : undefined} onClick={() => setMenuOpen(false)}>For Drivers</a>}
            {pageSettings.cab_attachment_enabled && <a href="/cab-attachment" aria-current={attachmentPage ? "page" : undefined} onClick={() => setMenuOpen(false)}>Attach Your Cab</a>}
          </nav>
          {pageSettings.booking_enabled && hasBookingCategory && <a className="nav-cta" href={homeHref("book")}>Book a Cab <span>↗</span></a>}
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        <Suspense fallback={<div className="route-loading" role="status">Loading…</div>}>
        {driverPage ? <DriverRegistration whatsappNumber={environment.whatsappNumber || DEFAULT_WHATSAPP_NUMBER} /> : attachmentPage ? <CabAttachment whatsappNumber={environment.whatsappNumber || DEFAULT_WHATSAPP_NUMBER} /> : templePage ? <>{showTempleIntro && <TempleToursIntro onComplete={handleTempleIntroComplete} />}<PageMeta title="Temple Tours in Tamil Nadu | CabConnect Chennai" description="Build a temple tour across Tamil Nadu with curated circuits, flexible stops and a clear fare estimate from CabConnect Chennai." path="/#temple-tours" image="/temple-tour-background.webp" imageAlt="Temples included in a CabConnect Chennai temple tour" /><TempleTours unpublishedTempleIds={unpublishedTempleIds} AddressAutocomplete={AddressAutocomplete} vehicles={activeVehicles} tariff={activeTariff} whatsappNumber={environment.whatsappNumber || DEFAULT_WHATSAPP_NUMBER} googleMapsApiKey={environment.googleMapsApiKey} /></> : serviceLandingPage ? <ServiceLandingPage page={serviceLandingPage} /> : tourRoute ? <>{showTourIntro && <TourPackagesIntro onComplete={handleTourIntroComplete} />}<Suspense fallback={<div className="tour-loading" role="status">Loading tour details…</div>}>{pathname === "/tour-packages/kodaikanal" ? <KodaikanalTour AddressAutocomplete={AddressAutocomplete} vehicles={activeVehicles} tariff={activeTariff} whatsappNumber={environment.whatsappNumber || DEFAULT_WHATSAPP_NUMBER} googleMapsApiKey={environment.googleMapsApiKey} /> : <TourPackages pathname={pathname} AddressAutocomplete={AddressAutocomplete} vehicles={activeVehicles} tariff={activeTariff} whatsappNumber={environment.whatsappNumber || DEFAULT_WHATSAPP_NUMBER} googleMapsApiKey={environment.googleMapsApiKey} />}</Suspense></> : <>
        <PageMeta title="CabConnect Chennai | City, Airport & Outstation Cabs" description="Request Chennai city and airport rides, outstation cabs, temple tours and South India tour quotations from CabConnect Chennai." path="/" />
        <section className="hero" id="home" style={{ "--hero-ride-image": `url(${serviceVisuals[service].image})` }}>
          <div className="hero-glow hero-glow-one" />
          <div className="hero-glow hero-glow-two" />
          <div className="container hero-grid">
            <div className="hero-copy">
              <div className="eyebrow"><span className="eyebrow-line" /> YOUR CITY. YOUR RIDE.</div>
              <span className="hero-selected-service">{serviceVisuals[service].headline}</span>
              <h1>Your trusted taxi<br /><em>partner in Chennai.</em></h1>
              <p className="hero-lede">Local rides, outstation trips and temple tours—with a clear estimate and personal confirmation.</p>
              <div className="hero-actions">
                {pageSettings.booking_enabled && hasBookingCategory && <a className="button button-primary" href="#book">Plan your ride <span>↗</span></a>}
                <a className="text-link" href="#services">Explore services <span>→</span></a>
              </div>
              <div className="trust-row">
                <div className="trust-avatars" aria-hidden="true"><span>CC</span><span>24</span><span>✓</span></div>
                <div><strong>Local support, human confirmation</strong><small>No surprise instant fare estimates</small></div>
              </div>
            </div>
            <div className="hero-visual" aria-label="CabConnect ride information">
              <div className="visual-topline"><span className="live-pill"><i /> BOOKING MADE PERSONAL</span><span className="visual-number">CC / 01</span></div>
              <div className="route-art">
                <div className="route-map-lines" />
                <div className="route-path"><span className="route-point point-a" /><span className="route-point point-b" /><span className="route-point point-c" /></div>
                <div className="map-label label-a"><small>STARTING FROM</small><strong>Chennai</strong></div>
                <div className="map-label label-b"><small>YOUR DESTINATION</small><strong>Wherever next</strong></div>
                <div className="car-illustration">
                  <div className="car-shadow" /><div className="car-body"><div className="car-window" /><div className="car-hood" /><div className="car-light" /><div className="car-wheel wheel-left" /><div className="car-wheel wheel-right" /></div>
                </div>
              </div>
              <div className="visual-bottom">
                <div><small>YOUR RIDE, YOUR WAY</small><strong>One simple request.</strong></div>
                <span className="arrow-circle">↗</span>
              </div>
            </div>
          </div>
          <div className="container hero-foot"><span>LOCAL · OUTSTATION</span><span className="foot-rule" /><span>MADE FOR THE WAY CHENNAI MOVES</span></div>
        </section>

        {pageSettings.booking_enabled && hasBookingCategory && <section className="booking-section" id="book">
          <div className="container booking-layout">
            <div className="section-intro">
              <div className="eyebrow"><span className="eyebrow-line" /> START YOUR JOURNEY</div>
              <h2>Let's get you<br />there.</h2>
              <p>Choose a sedan or SUV for your trip, then get a clear estimate and personal confirmation.</p>
              <div className="service-ride-panel" key={service} style={{ "--service-ride-image": `url(${serviceVisuals[service].image})` }}>
                <img className="service-ride-image" src={serviceVisuals[service].image} alt={serviceVisuals[service].alt} loading="lazy" decoding="async" />
                <div className="service-ride-caption"><span>CHENNAI · {service === "rentals" ? "HOURLY RENTAL" : service === "daily" ? "DAILY RIDES" : "OUTSTATION"}</span><h3>{serviceVisuals[service].headline}</h3><p>{serviceVisuals[service].caption}</p></div>
              </div>
              <div className="booking-note"><span className="note-icon">i</span><span><strong>Transparent by design</strong><small>See a rate-based estimate, then confirm the final fare and vehicle availability with our team.</small></span></div>
            </div>
            <div className="booking-card">
              <div className={`booking-card-head${bookingReceipt ? " booking-card-head-success" : ""}`}><div><span className="card-step">{bookingReceipt ? "CABCONNECT · REQUEST RECEIVED" : `STEP ${bookingStep + 1} OF 2 · REQUEST A RIDE`}</span><h3>{bookingReceipt ? "Thanks, your request is in." : "Plan your Chennai ride"}</h3></div>{bookingReceipt && <span className="booking-step-counter booking-success-counter" aria-hidden="true">✓</span>}</div>
              {bookingReceipt ? <RequestConfirmation
                showHeading={false}
                name={form.name}
                noun="ride request"
                description={bookingReceipt.hasEstimate
                  ? `We’ll check ${confirmationVehicle?.label || "vehicle"} availability for your ${confirmationServiceName.toLowerCase()}${form.pickup ? ` from ${form.pickup}` : ""}${form.destination ? ` to ${form.destination}` : ""} on ${form.date} at ${formatTime12h(form.time)} for ${form.passengers} passenger${Number(form.passengers) === 1 ? "" : "s"}, then confirm your final quotation.`
                  : "We received your request, but couldn't calculate a route or fare automatically. Our team will review your trip details and send you a quotation."}
                reference={bookingReceipt.reference}
                referenceLabel="Booking reference"
                whatsappUrl={bookingReceipt.whatsappAvailable ? whatsappLink : ""}
                whatsappLabel="Review request in WhatsApp"
                disclaimer="This is a request, not a confirmed booking. We’ll contact you to confirm."
                onStartAnother={startAnotherBooking}
              /> : <>
              <div className="booking-service-tabs" role="tablist" aria-label="Choose ride category">
                {bookingCategoryEnabled("daily") && <button type="button" role="tab" aria-selected={activeRideTab === "daily"} className={activeRideTab === "daily" ? "selected" : ""} onClick={() => chooseService("daily")}>Daily rides</button>}
                {bookingCategoryEnabled("rentals") && <button type="button" role="tab" aria-selected={activeRideTab === "rentals"} className={activeRideTab === "rentals" ? "selected" : ""} onClick={() => chooseService("rentals")}>Hourly Rental</button>}
                {(bookingCategoryEnabled("oneway") || bookingCategoryEnabled("roundtrip")) && <button type="button" role="tab" aria-selected={activeRideTab === "outstation"} className={activeRideTab === "outstation" ? "selected" : ""} onClick={() => chooseService(["oneway", "roundtrip"].includes(service) && bookingCategoryEnabled(service) ? service : bookingCategoryEnabled("oneway") ? "oneway" : "roundtrip")}>Outstation</button>}
              </div>
              {activeRideTab === "outstation" && <div className="outstation-trip-tabs" role="group" aria-label="Outstation journey type">{bookingCategoryEnabled("oneway") && <button type="button" aria-pressed={service === "oneway"} className={service === "oneway" ? "selected" : ""} onClick={() => chooseService("oneway")}>One way</button>}{bookingCategoryEnabled("roundtrip") && <button type="button" aria-pressed={service === "roundtrip"} className={service === "roundtrip" ? "selected" : ""} onClick={() => chooseService("roundtrip")}>Round trip</button>}</div>}
              <ol className="booking-wizard-progress" aria-label="Booking progress">
                {["Your trip & fare", "Your details"].map((label, index) => (
                  <li key={label}>
                    <button type="button" className={`${bookingStep === index ? "current" : ""} ${bookingStep > index ? "complete" : ""}`} aria-current={bookingStep === index ? "step" : undefined} disabled={index > bookingStep} onClick={() => setBookingStep(index)}>
                      <span>{bookingStep > index ? "✓" : index + 1}</span>{label}
                    </button>
                  </li>
                ))}
              </ol>
              <form ref={bookingFormRef} onSubmit={handleBookingSubmit}>
                {bookingStep === 0 && <section className="booking-wizard-stage" aria-labelledby="booking-trip-heading">
                <h4 id="booking-trip-heading" tabIndex={-1} ref={bookingStageRef}>Where are you headed?</h4>
                <p className="booking-stage-hint">Add your route, travel date and pickup time. We confirm availability before a ride is booked.</p>
                <section className="booking-main-column" aria-label="Trip details">
                <div className="booking-trip-fields">
                  <div className="booking-route-fields">
                    <AddressAutocomplete id="booking-pickup" className="booking-location-field" label="From" required value={form.pickup} coords={form.pickupCoords} onChange={(value, coordinates) => update("pickup", value, coordinates)} onMapPick={(value, coordinates) => update("pickup", value, coordinates)} placeholder="Pickup area or landmark" searchContext="Chennai, Tamil Nadu" showCurrentLocation showMap={false} />
                    <AddressAutocomplete id="booking-destination" className="booking-location-field" label={<>To {service === "rentals" && <small>(optional)</small>}</>} required={service !== "rentals"} value={form.destination} coords={form.destinationCoords} onChange={(value, coordinates) => update("destination", value, coordinates)} onMapPick={(value, coordinates) => update("destination", value, coordinates)} placeholder="Drop-off area or landmark" searchContext={service === "daily" ? "Chennai, Tamil Nadu" : ""} showMap={false} />
                  </div>
                  <div className={`booking-schedule-row${service === "roundtrip" ? " has-return-date" : ""}`}>
                    <label className="field"><span>Travel date <b>*</b></span><input id="booking-date" type="date" min={today} required value={form.date} onChange={(e) => update("date", e.target.value)} /></label>
                    {service === "roundtrip" && <label className="field"><span>Return date <b>*</b></span><input id="booking-return-date" type="date" min={form.date || today} required value={form.returnDate} onChange={(e) => update("returnDate", e.target.value)} /></label>}
                    <div className="field booking-time-field">
                      <span id="booking-time-label">Pickup time <b>*</b></span>
                      <div className="time-parts" role="group" aria-labelledby="booking-time-label">
                        <select id="booking-time" aria-label="Pickup hour" value={timeParts.hour12} onChange={(e) => update("time", joinTime12h(e.target.value, timeParts.minute, timeParts.meridiem))}>
                          {Array.from({ length: 12 }, (_, index) => index + 1).map((hour) => <option key={hour} value={hour}>{hour}</option>)}
                        </select>
                        <select aria-label="Pickup minute" value={timeParts.minute} onChange={(e) => update("time", joinTime12h(timeParts.hour12, e.target.value, timeParts.meridiem))}>
                          {Array.from({ length: 60 }, (_, index) => String(index).padStart(2, "0")).map((minute) => <option key={minute} value={minute}>{minute}</option>)}
                        </select>
                        <select aria-label="AM or PM" value={timeParts.meridiem} onChange={(e) => update("time", joinTime12h(timeParts.hour12, timeParts.minute, e.target.value))}>
                          <option value="AM">AM</option>
                          <option value="PM">PM</option>
                        </select>
                      </div>
                    </div>
                  </div>
                  <label className="field booking-passenger-field"><span>Passengers</span><select value={form.passengers} onChange={(e) => update("passengers", e.target.value)}>{Array.from({ length: 6 }, (_, index) => String(index + 1)).map((n) => <option key={n} value={n}>{n} passenger{n === "1" ? "" : "s"}</option>)}</select></label>
                  {(service === "rentals" || isOutstation) && <div className="booking-trip-extras">
                    {service === "rentals" && <>
                      <label className="field"><span>Package (hours &amp; km limit)</span><select value={selectedRentalPackage.id} onChange={(e) => update("rentalPackage", e.target.value)}>{rentalPackages.map((pkg) => <option key={pkg.id} value={pkg.id}>{pkg.label}</option>)}</select></label>
                      <p className="rental-package-note">Package includes the selected hours and kilometres. Extra time or distance, tolls and parking may cost extra; final charges are confirmed before booking.</p>
                    </>}
                    {service === "oneway" && <label className="field"><span>Trip duration</span><select value={form.tripDays} onChange={(e) => update("tripDays", e.target.value)}>{["1","2","3","4","5","7","10","14"].map((n) => <option key={n} value={n}>{n} day{n === "1" ? "" : "s"}</option>)}</select></label>}
                  </div>}
                  <fieldset className="ride-vehicle-picker" aria-describedby="ride-vehicle-note">
                    <legend>Choose your ride</legend>
                    <p id="ride-vehicle-note">
                      {fareCalculationPending
                        ? "Calculating route fares…"
                        : allFaresError
                          ? "A complete fare is unavailable for this route. You can continue with a manual quotation."
                          : "Select your route to see vehicle prices. The final fare is confirmed by our team."}
                    </p>
                    <div className="ride-vehicle-list">
                      {activeVehicles.map((vehicle) => (
                        <label className={`ride-vehicle-card ${form.vehicle === vehicle.id ? "selected" : ""}`} key={vehicle.id}>
                          <input type="radio" name="bookingVehicle" value={vehicle.id} required checked={form.vehicle === vehicle.id} disabled={Number(form.passengers) > vehicle.passengers} onChange={(e) => update("vehicle", e.target.value)} />
                          <span className="ride-vehicle-copy">
                            <strong>{vehicle.label}</strong>
                            <small>{Number(form.passengers) > vehicle.passengers ? `Seats up to ${vehicle.passengers}` : "Available on request"}</small>
                          </span>
                          <span className="ride-vehicle-price" aria-live="polite">
                            {fareCalculationPending ? "Calculating…" : allFares[vehicle.id] ? money(allFares[vehicle.id].total) : allFaresError ? "Manual quote" : hasFareRoute ? "Manual quote" : "Enter route"}
                          </span>
                          <span className="ride-vehicle-indicator" aria-hidden="true" />
                        </label>
                      ))}
                    </div>
                    {allFaresError && <p className="fare-error" role="alert">{allFaresError}</p>}
                    {!allFaresError && !fareCalculationPending && Object.keys(allFares).length > 0 && selectedRideFare && !selectedRideFare.tollEstimateIncluded && isOutstation && (
                      <p className="fare-help" role="status">Toll pricing is unavailable for this route, so the displayed estimate does not include tolls. Choose manual quote for an all-in price.</p>
                    )}
                  </fieldset>
                </div>
                </section>
                <div className="booking-step-actions"><span className="booking-secure-note">No payment required to request a quote</span><button className="booking-next-button" type="button" onClick={advanceBookingStep} disabled={fareCalculationPending}>Continue <span>→</span></button></div>
                </section>}
                {bookingStep === 1 && <section className="booking-wizard-stage" aria-labelledby="booking-contact-heading">
                <h4 id="booking-contact-heading" tabIndex={-1} ref={bookingStageRef}>Your contact details</h4>
                <p className="booking-stage-hint">We’ll use these details to follow up about your request.</p>
                <div className="form-grid">
                  <label className="field"><span>Your name <b>*</b></span><input id="booking-name" required autoComplete="name" value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="Full name" /></label>
                  <label className="field"><span>Mobile number <b>*</b></span><input id="booking-phone" required type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" autoComplete="tel-national" value={form.phone} onChange={(e) => update("phone", e.target.value)} placeholder="10-digit mobile number" title="Enter a valid 10-digit Indian mobile number" /></label>
                  <label className="field field-full"><span>Anything else? <small>(optional)</small></span><textarea rows="3" value={form.notes} onChange={(e) => update("notes", e.target.value)} placeholder="Luggage, flight number, accessibility needs, or other requests…" /></label>
                </div>
                <div className="booking-fare-confirmation" aria-live="polite">
                  <div><span className="card-step">YOUR TRIP</span><strong>{selectedRide?.label || "Choose a vehicle"}</strong><small>{form.pickup} → {form.destination || "Hourly local hire"}</small></div>
                  {selectedRideFare
                    ? <div className="booking-fare-confirmation-price"><span>Estimated total</span><strong>{money(selectedRideFare.total)}</strong><small>{selectedRideFare.tollEstimateIncluded ? "Estimated route tolls included" : service === "daily" ? "Local ride fare estimate" : service === "rentals" ? "Tolls depend on your final itinerary" : "Tolls not included; final quote required"}</small></div>
                    : <div className="booking-fare-confirmation-price"><span>Fare</span><strong>Manual quote</strong><small>Our team will confirm the full price</small></div>}
                </div>
                {selectedRideFare && isOutstation && <div className="booking-fare-breakdown" aria-label="Outstation fare breakdown">
                  <div><span>Distance charge</span><strong>{Math.round(selectedRideFare.billedDistanceKm).toLocaleString("en-IN")} km × {money(selectedRideFare.ratePerKm)}/km · {money(selectedRideFare.distanceCharge)}</strong></div>
                  {selectedRideFare.billedDistanceKm > selectedRideFare.distanceKm && <div><span>Minimum distance</span><strong>{Math.round(selectedRideFare.billedDistanceKm).toLocaleString("en-IN")} km billed for this trip</strong></div>}
                  <div><span>Driver allowance</span><strong>{selectedRideFare.allowanceDays ? `${money(selectedRideFare.driverAllowance / selectedRideFare.allowanceDays)} × ${selectedRideFare.allowanceDays} day${selectedRideFare.allowanceDays === 1 ? "" : "s"} · ` : ""}{money(selectedRideFare.driverAllowance)}</strong></div>
                  <div><span>Tolls</span><strong>{selectedRideFare.tollEstimateIncluded ? `${money(selectedRideFare.tolls)} estimated, included` : "Not included; charged as applicable"}</strong></div>
                  <p>Waiting, parking, permits, night or hill charges are not included unless shown in your confirmed quote.</p>
                </div>}
                <div className="booking-step-actions"><button className="booking-back-button" type="button" onClick={() => setBookingStep(0)}>← Back to trip</button><button className="button button-submit" type="submit" disabled={bookingSaving}>{bookingSaving ? "Sending request…" : "Send ride request"} <span>→</span></button></div>
                <p className="form-legal">Sending a request does not confirm a booking. CabConnect will contact you to confirm availability and the final quotation.</p>
                {whatsappLink && <a className="booking-whatsapp-followup" href={whatsappLink} target="_blank" rel="noreferrer">Continue to WhatsApp ↗</a>}
                {notice && <div className="form-notice" role="status">{notice}</div>}
                </section>}
              </form>
              <p className="booking-extra-cost-note"><strong>Please note:</strong> Outstation estimates include the configured distance rate and driver allowance. Tolls, parking, waiting, night, hill and interstate permit charges are included only when shown in the breakdown; otherwise, our team will confirm applicable charges with your final quote.</p>
              </>}
            </div>
          </div>
        </section>}

        <ServiceLandingLinks />

        <section className="how-section" id="how-it-works">
          <div className="container how-grid">
            <div><div className="eyebrow"><span className="eyebrow-line" /> EASY AS ONE, TWO, THREE</div><h2>A better ride<br /><em>starts here.</em></h2><p className="how-intro">No complicated checkout. No mystery fare. Just a straightforward request and a real person to confirm the details.</p></div>
            <div className="steps">
              <div className="step"><span className="step-no">01</span><div><h3>Tell us your plan</h3><p>Choose your trip type, pickup, destination and timing.</p></div><span className="step-symbol">↗</span></div>
              <div className="step"><span className="step-no">02</span><div><h3>Get a personal quote</h3><p>Our team checks vehicle availability and shares a quote.</p></div><span className="step-symbol">₹</span></div>
              <div className="step"><span className="step-no">03</span><div><h3>Confirm your booking</h3><p>Review the quote and confirm directly with our team on WhatsApp.</p></div><span className="step-symbol">✓</span></div>
            </div>
          </div>
        </section>

        <section className="home-trust-section" id="why-us" aria-labelledby="home-trust-title">
          <div className="container home-trust-layout">
            <div className="home-trust-copy">
              <span className="eyebrow">YOUR JOURNEY, WITH CARE</span>
              <h2 id="home-trust-title">Your peace of mind<br /><em>comes first.</em></h2>
              <p>Clear estimates, reviewed driver and vehicle information, and direct confirmation help you know what to expect before your ride.</p>
              <div className="home-trust-grid">
                <article><span aria-hidden="true">✓</span><div><h3>Driver and vehicle details reviewed</h3><p>Driver applications and vehicle details are reviewed by the CabConnect team.</p></div></article>
                <article><span aria-hidden="true">↗</span><div><h3>Human-confirmed rides</h3><p>Your request is not a booking until availability and the final quote are confirmed.</p></div></article>
                <article><span aria-hidden="true">₹</span><div><h3>Estimates explained</h3><p>Review indicative fares and see which trip costs may be extra.</p></div></article>
                <article><span aria-hidden="true">◉</span><div><h3>Direct support</h3><p>Contact the team with questions and follow up on your request.</p></div></article>
              </div>
            </div>
            <figure className="home-trust-visual">
              <img src="/driver-recruitment-hero.jpg" alt="A driver standing beside a cab on a Chennai street" loading="lazy" />
              <figcaption><span aria-hidden="true">✓</span><span><strong>Clear, personal confirmation</strong><small>We confirm availability and final fare with you.</small></span></figcaption>
            </figure>
          </div>
        </section>

        <section className="service-guidance" aria-labelledby="service-guidance-title">
          <div className="container">
            <div className="service-guidance-heading"><span className="eyebrow">CLEAR BEFORE YOU TRAVEL</span><h2 id="service-guidance-title">Know what to expect.</h2><p>Every request is reviewed by our team. We share availability, final fare, and any applicable trip terms before you confirm.</p></div>
            <div className="service-guidance-grid">
              <article><span aria-hidden="true">⌖</span><h3>Where we serve</h3><p>Chennai city rides and outstation journeys. Other pickup areas and destinations can be checked with our team.</p></article>
              <article><span aria-hidden="true">₹</span><h3>What the estimate covers</h3><p>Fare estimates show one indicative total based on our configured rates. Route tolls are excluded when toll pricing is unavailable, and the final fare is confirmed before booking.</p></article>
              <article><span aria-hidden="true">↻</span><h3>Changes or cancellations</h3><p>Ask our team about change and cancellation terms before confirming. Any terms that apply are shared with your final quotation.</p></article>
            </div>
            <a className="service-guidance-contact" href={supportWhatsAppUrl} target="_blank" rel="noreferrer">Ask us on WhatsApp <span aria-hidden="true">↗</span></a>
          </div>
        </section>

        <section className="homepage-temples" aria-labelledby="homepage-temples-title">
          <div className="container"><div className="home-temples-heading"><div><span className="eyebrow">JOURNEYS WITH MEANING</span><h2 id="homepage-temples-title">Popular temple tours</h2><p>Explore sacred destinations across Tamil Nadu with a route planned around your stops.</p></div><a href="#temple-tours">View all temples <span>↗</span></a></div>
            <div className="home-temple-grid">{homepageTemples.filter((temple) => !unpublishedTempleIds.includes(temple.id)).map((temple) => <a className="home-temple-card" href="#temple-tours" key={temple.id}><img src={temple.image || "/temple-tour-background.webp"} alt={`${temple.name} temple`} loading="lazy" /><span><strong>{temple.name}</strong><small>{temple.town} · Murugan temple</small></span></a>)}</div>
          </div>
        </section>
        </>}
        </Suspense>
      </main>

      <footer className="site-footer"><div className="container footer-main"><a className="brand brand-footer" href={homeHref("home")}><span className="brand-mark">C<span>+</span></span><span className="brand-copy"><strong>CabConnect</strong><small>CHENNAI</small></span></a><p>Good journeys begin with a better connection.</p></div><div className="container footer-bottom"><span>© {new Date().getFullYear()} CabConnect Chennai</span><span>Bookings are subject to availability and manual confirmation.</span></div></footer>
      <WhatsAppWidget phone={environment.whatsappNumber || DEFAULT_WHATSAPP_NUMBER} />
    </div>
  );
}
