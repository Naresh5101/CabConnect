import { templeCategories } from "./templeData.js";
import { calculateOutstationFare, OUTSTATION_TARIFF } from "../utils/fareRules.js";
import { geocodeGoogleAddress, getDrivingDistanceMatrixKm, getDrivingRouteDistanceKm, getDrivingRouteEstimate } from "../utils/googleMaps.js";
import { isIndianCoordinate, photonSearchParams, rankIndianPlaceFeatures } from "../utils/locationSearch.js";
import { fetchWithNetworkRetry } from "../utils/networkFetch.js";

export function filterTempleCatalogue(records, categoryId = "all", query = "") {
  const normalized = query.trim().toLocaleLowerCase();
  const categoryNamesFor = (temple) => temple.categories.map((id) => templeCategories.find((category) => category.id === id)?.label || id).join(" ");
  const searchFieldsFor = (temple) => [temple.name, temple.tamilName, temple.aliases?.join(" "), temple.deity, temple.town, temple.district, temple.state, categoryNamesFor(temple)];
  const matches = records.filter((temple) => {
    const inCategory = categoryId === "all" || categoryId === "custom" || temple.categories.includes(categoryId);
    if (!inCategory) return false;
    if (!normalized) return true;
    return searchFieldsFor(temple).filter(Boolean).join(" ").toLocaleLowerCase().includes(normalized);
  });
  if (!normalized) return matches;

  // Put name matches first, then Tamil name, aliases, deity, town, district,
  // state and category. This keeps a search such as "Tirupati" focused on the
  // temple itself while still returning nearby records whose district is Tirupati.
  const fieldScore = (temple) => searchFieldsFor(temple)
    .findIndex((value) => String(value || "").toLocaleLowerCase().includes(normalized));
  return matches
    .map((temple, index) => ({ temple, index, score: fieldScore(temple) }))
    .sort((first, second) => first.score - second.score || first.index - second.index)
    .map(({ temple }) => temple);
}

export function toggleTempleSelection(selectedIds, templeId) {
  return selectedIds.includes(templeId)
    ? selectedIds.filter((id) => id !== templeId)
    : [...selectedIds, templeId];
}

export function buildTempleDayPlan(orderedTemples = []) {
  const townGroups = orderedTemples.reduce((groups, temple) => {
    const townKey = [temple.town, temple.district, temple.state]
      .map((value) => String(value || "").trim().toLocaleLowerCase().replace(/\s+/g, " "))
      .join("|");
    const lastGroup = groups.at(-1);
    if (lastGroup?.townKey === townKey) lastGroup.temples.push(temple);
    else groups.push({ townKey, temples: [temple] });
    return groups;
  }, []);

  const days = [];
  let currentDay = [];
  for (const group of townGroups) {
    if (group.temples.length > 1) {
      if (currentDay.length) days.push(currentDay);
      days.push(group.temples);
      currentDay = [];
      continue;
    }

    currentDay.push(group.temples[0]);
    if (currentDay.length === 2) {
      days.push(currentDay);
      currentDay = [];
    }
  }
  if (currentDay.length) days.push(currentDay);

  return days.map((dayTemples, index) => ({ day: index + 1, temples: dayTemples }));
}

export function buildTempleGeocodeQuery(temple) {
  const parts = [temple.name, ...String(temple.town || "").split(","), temple.district, temple.state, "India"]
    .map((part) => String(part || "").trim())
    .filter(Boolean);
  return parts.filter((part, index) => parts.findIndex((candidate) => normalizeState(candidate) === normalizeState(part)) === index).join(", ");
}

let nextNominatimRequestAt = 0;
const templeCoordinateCache = new Map();
const CHENNAI_CITY_CENTER = { lat: 13.0827, lon: 80.2707 };

async function geocodeWithNominatim(query, expectedState, fetchImpl) {
  const waitMs = Math.max(0, nextNominatimRequestAt - Date.now());
  if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
  nextNominatimRequestAt = Date.now() + 1100;
  const params = new URLSearchParams({ q: query, format: "jsonv2", countrycodes: "in", addressdetails: "1", limit: "5" });
  const response = await fetchWithNetworkRetry(fetchImpl, `https://nominatim.openstreetmap.org/search?${params.toString()}`, { headers: { Accept: "application/json" }, referrerPolicy: "strict-origin-when-cross-origin" });
  if (!response.ok) throw new Error("Backup location lookup is unavailable.");
  const results = await response.json();
  const match = results.find((result) => {
    if (String(result.address?.country_code || "").toLowerCase() !== "in") return false;
    if (!isIndianCoordinate(Number(result.lat), Number(result.lon))) return false;
    if (!expectedState) return true;
    const state = result.address?.state || result.address?.state_district || "";
    return normalizeState(state) === normalizeState(expectedState);
  });
  if (!match) return null;
  return { lat: Number(match.lat), lon: Number(match.lon) };
}

function normalizeState(value) {
  return String(value || "").normalize("NFKD").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export async function suggestNearestOrder(startCoordinate, temples, coordinatesById, fetchImpl = fetch, googleMapsApiKey = "") {
  if (!startCoordinate || temples.length < 2) return temples.map(({ id }) => id);
  const ordered = temples.map((temple) => coordinatesById[temple.id]);
  if (ordered.some((coordinate) => !coordinate)) return Promise.reject(new Error("A selected temple could not be located. You can continue with a manual quotation request."));
  const points = [startCoordinate, ...ordered];
  const matrix = await getDrivingDistanceMatrixKm(points, googleMapsApiKey, fetchImpl);
  if (!Array.isArray(matrix) || matrix.length !== points.length || matrix.some((row) => !Array.isArray(row) || row.length !== points.length)) {
    throw new Error("A road-based order suggestion could not be calculated. Keep your preferred order or request a manual quotation.");
  }

  const count = temples.length;
  const leg = (from, to) => Number.isFinite(matrix[from]?.[to]) ? matrix[from][to] : Infinity;
  const routeCost = (route) => {
    let total = leg(0, route[0] + 1);
    for (let index = 1; index < route.length; index += 1) total += leg(route[index - 1] + 1, route[index] + 1);
    return total + leg(route.at(-1) + 1, 0);
  };

  // For normal temple tours, solve the closed route exactly. Including the
  // return to the starting point avoids a locally-nearest but much longer tour.
  if (count <= 12) {
    const stateCount = 1 << count;
    const costs = new Float64Array(stateCount * count).fill(Infinity);
    const previous = new Int16Array(stateCount * count).fill(-2);
    for (let temple = 0; temple < count; temple += 1) {
      const mask = 1 << temple;
      const distance = leg(0, temple + 1);
      if (Number.isFinite(distance)) {
        costs[mask * count + temple] = distance;
        previous[mask * count + temple] = -1;
      }
    }
    for (let mask = 1; mask < stateCount; mask += 1) {
      for (let last = 0; last < count; last += 1) {
        const currentCost = costs[mask * count + last];
        if (!Number.isFinite(currentCost) || !(mask & (1 << last))) continue;
        for (let next = 0; next < count; next += 1) {
          if (mask & (1 << next)) continue;
          const distance = leg(last + 1, next + 1);
          if (!Number.isFinite(distance)) continue;
          const nextMask = mask | (1 << next);
          const stateIndex = nextMask * count + next;
          const nextCost = currentCost + distance;
          if (nextCost < costs[stateIndex]) {
            costs[stateIndex] = nextCost;
            previous[stateIndex] = last;
          }
        }
      }
    }
    const fullMask = stateCount - 1;
    let bestLast = -1;
    let bestCost = Infinity;
    for (let last = 0; last < count; last += 1) {
      const distanceHome = leg(last + 1, 0);
      const total = costs[fullMask * count + last] + distanceHome;
      if (Number.isFinite(distanceHome) && total < bestCost) {
        bestCost = total;
        bestLast = last;
      }
    }
    if (bestLast < 0) throw new Error("A selected temple could not be connected by road. You can request a manual quotation.");
    const result = [];
    let mask = fullMask;
    let last = bestLast;
    while (last >= 0) {
      result.unshift(last);
      const prior = previous[mask * count + last];
      mask ^= 1 << last;
      last = prior;
    }
    return result.map((index) => temples[index].id);
  }

  // Large custom lists use multi-start nearest-neighbour routes, then improve
  // the complete loop with 2-opt. Every candidate includes the return leg.
  let bestRoute = null;
  let bestCost = Infinity;
  for (let first = 0; first < count; first += 1) {
    const route = [first];
    const remaining = new Set(Array.from({ length: count }, (_, index) => index).filter((index) => index !== first));
    while (remaining.size) {
      const current = route.at(-1);
      let nearest = -1;
      let nearestDistance = Infinity;
      for (const candidate of remaining) {
        const distance = leg(current + 1, candidate + 1);
        if (Number.isFinite(distance) && distance < nearestDistance) {
          nearest = candidate;
          nearestDistance = distance;
        }
      }
      if (nearest < 0) break;
      route.push(nearest);
      remaining.delete(nearest);
    }
    if (remaining.size) continue;
    let improved = true;
    while (improved) {
      improved = false;
      for (let start = 0; start < count - 1; start += 1) {
        for (let end = start + 1; end < count; end += 1) {
          const candidate = [...route.slice(0, start), ...route.slice(start, end + 1).reverse(), ...route.slice(end + 1)];
          if (routeCost(candidate) + 1e-9 < routeCost(route)) {
            route.splice(0, route.length, ...candidate);
            improved = true;
          }
        }
      }
    }
    const cost = routeCost(route);
    if (cost < bestCost) {
      bestRoute = route;
      bestCost = cost;
    }
  }
  if (!bestRoute) throw new Error("A selected temple could not be connected by road. You can request a manual quotation.");
  return bestRoute.map((index) => temples[index].id);
}

export async function geocodeTravelStop(query, expectedState, fetchImpl = fetch, googleMapsApiKey = "") {
  const cacheKey = `${query.trim().toLocaleLowerCase()}|${String(expectedState || "").toLocaleLowerCase()}`;
  if (templeCoordinateCache.has(cacheKey)) return templeCoordinateCache.get(cacheKey);
  const normalizedQuery = normalizeState(query).replace(/\bindia\b/g, "").trim();
  if ((!expectedState || normalizeState(expectedState) === "tamil nadu")
    && /^(chennai|chennai tamil nadu)$/.test(normalizedQuery)) {
    templeCoordinateCache.set(cacheKey, CHENNAI_CITY_CENTER);
    return CHENNAI_CITY_CENTER;
  }
  if (googleMapsApiKey) {
    try {
      const coordinates = (await geocodeGoogleAddress(query, googleMapsApiKey, expectedState)).coordinates;
      templeCoordinateCache.set(cacheKey, coordinates);
      return coordinates;
    } catch { /* Fall through to the OpenStreetMap geocoders if the configured provider is unavailable. */ }
  }
  const parts = [...new Set(query.split(",").map((part) => part.trim()).filter(Boolean))];
  const locationOnly = parts.slice(1).join(", ");
  // Temple labels can differ from the map provider's feature name. Retry with
  // the town and district, then the town alone, while retaining the state check.
  const townOnly = parts.length > 2 ? parts.slice(1, -1).join(", ") : "";
  const searchQueries = [...new Set([query, locationOnly, townOnly].filter(Boolean))];
  let hadServiceError = false;
  for (const searchQuery of searchQueries) {
    try {
      const params = photonSearchParams(searchQuery, { searchContext: expectedState || "", limit: 10 });
      const response = await fetchWithNetworkRetry(fetchImpl, `https://photon.komoot.io/api/?${params.toString()}`, { headers: { Accept: "application/json" } });
      if (!response.ok) {
        hadServiceError = true;
        continue;
      }
      const data = await response.json();
      const feature = rankIndianPlaceFeatures(data.features, searchQuery, expectedState)[0];
      if (feature) {
        const [lon, lat] = feature.geometry.coordinates;
        const coordinates = { lat, lon };
        templeCoordinateCache.set(cacheKey, coordinates);
        return coordinates;
      }
    } catch {
      hadServiceError = true;
    }
  }
  try {
    const coordinates = await geocodeWithNominatim(query, expectedState, fetchImpl);
    if (coordinates) {
      templeCoordinateCache.set(cacheKey, coordinates);
      return coordinates;
    }
  } catch { hadServiceError = true; }
  if (hadServiceError) throw new Error(`Location lookup is temporarily unavailable for “${query}”. Please retry or submit a manual quotation; your request can still be sent without a route estimate.`);
  throw new Error(`Could not verify “${query}” within ${expectedState || "India"}. Check the temple town or request a manual quotation.`);
}

export async function requestRoadDistance(startCoordinate, orderedTempleCoordinates, fetchImpl = fetch, googleMapsApiKey = "") {
  if (!startCoordinate || orderedTempleCoordinates.length === 0 || orderedTempleCoordinates.some((point) => !point)) {
    throw new Error("Choose at least one temple and verify every stop before calculating a route.");
  }
  const points = [startCoordinate, ...orderedTempleCoordinates, startCoordinate];
  if (googleMapsApiKey) return getDrivingRouteDistanceKm(points, googleMapsApiKey, fetchImpl);
  let distanceKm = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    distanceKm += await getDrivingRouteDistanceKm([points[index], points[index + 1]], "", fetchImpl);
  }
  return distanceKm;
}

export async function requestRoadFareEstimate(startCoordinate, orderedTempleCoordinates, googleMapsApiKey = "", fetchImpl = fetch) {
  if (!startCoordinate || orderedTempleCoordinates.length === 0 || orderedTempleCoordinates.some((point) => !point)) {
    throw new Error("Choose at least one temple and verify every stop before calculating a route.");
  }
  const points = [startCoordinate, ...orderedTempleCoordinates, startCoordinate];
  if (googleMapsApiKey) return getDrivingRouteEstimate(points, googleMapsApiKey, fetchImpl);
  const legs = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    legs.push(await getDrivingRouteEstimate([points[index], points[index + 1]], "", fetchImpl));
  }
  return {
    distanceKm: legs.reduce((total, leg) => total + leg.distanceKm, 0),
    durationHours: legs.reduce((total, leg) => total + leg.durationHours, 0),
    firstLegDistanceKm: legs[0].distanceKm,
    tollAmount: 0,
    tollEstimateIncluded: false,
  };
}

export function calculateTempleFare(distanceKm, vehicle, days, tariff = OUTSTATION_TARIFF, tolls = 0, tollEstimateIncluded = tolls > 0, durationHours = null) {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) throw new Error("A verified road distance is required for an estimate.");
  const estimate = calculateOutstationFare(distanceKm, vehicle, days, true, tariff, tollEstimateIncluded ? tolls : 0, durationHours);
  return {
    distanceKm,
    tripDays: estimate.tripDays,
    billedDistanceKm: estimate.billedDistanceKm,
    minimumBillableKm: estimate.minimumBillableKm,
    perKm: estimate.perKm,
    distanceCharge: estimate.distanceCharge,
    driverAllowance: estimate.driverAllowance,
    allowanceDays: estimate.allowanceDays,
    tolls: tollEstimateIncluded ? estimate.tolls : null,
    tollEstimateIncluded,
    total: estimate.total,
    note: `Road route includes the return to your pickup.${tollEstimateIncluded ? " Route toll estimate applies." : " Tolls are excluded."} Overnight hotel stays and their costs are excluded.`,
  };
}

export function buildTempleWhatsAppMessage({ category, temples, start, date, days, travellers, vehicle, fare, customerName, phone, notes }) {
  const dayPlan = buildTempleDayPlan(temples);
  const lines = [
    "Hello CabConnect Chennai, I’d like to request a temple tour quotation.",
    "",
    `Tour: ${category}`,
    `Starting location: ${start}`,
    "Preferred temple order:",
    ...temples.map((temple, index) => `${index + 1}. ${temple.name} — ${temple.town}, ${temple.state}`),
    "Suggested day-wise plan (up to 2 temples per day):",
    ...dayPlan.map(({ day, temples: dayTemples }) => `Day ${day}: ${dayTemples.map(({ name }) => name).join(" → ")}`),
    `Travel date: ${date || "To be confirmed"}`,
    `Travel duration: ${days} day(s)`,
    `Travellers: ${travellers}`,
    `Preferred vehicle: ${vehicle.label}`,
    ...(fare ? [
      ...(Number.isFinite(fare.distanceKm) ? [`Estimated road distance: ${fare.distanceKm.toLocaleString("en-IN")} km`] : []),
      ...(Number.isFinite(fare.billedDistanceKm) && fare.billedDistanceKm !== fare.distanceKm ? [`Billable distance: ${fare.billedDistanceKm.toLocaleString("en-IN")} km`] : []),
      `Distance fare: ₹${Math.round(fare.distanceCharge).toLocaleString("en-IN")}`,
      ...(fare.driverAllowance > 0 ? [`Driver allowance: ₹${Math.round(fare.driverAllowance).toLocaleString("en-IN")}`] : []),
      ...(fare.tolls > 0 ? [`Estimated FASTag tolls: ₹${Math.round(fare.tolls).toLocaleString("en-IN")}`] : []),
      `Estimated total: ₹${Math.round(fare.total)}`,
      fare.tollEstimateIncluded !== false
        ? "Estimated total includes Google Maps route toll pricing using an India FASTag estimate; actual tolls may vary."
        : "Route tolls are excluded.",
    ] : ["Route/fare estimate: Not available; please provide a manual quotation."]),
    "Overnight hotel stays and their costs are not included in the cab quote.",
    `Name: ${customerName}`,
    `Mobile: ${phone}`,
    `Special requests: ${notes || "None"}`,
    "",
    "Please confirm route, availability and final quotation. This is a request, not a confirmed booking.",
  ];
  return lines.join("\n");
}
