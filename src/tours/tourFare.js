import { calculateOutstationFare, OUTSTATION_TARIFF } from "../utils/fareRules.js";
import { getDrivingRouteEstimate } from "../utils/googleMaps.js";

export async function getTourRoadEstimate(start, destination, returnTrip, googleMapsApiKey = "", fetchImpl = fetch) {
  if (!start || !destination) throw new Error("Select a pickup and a valid tour destination to estimate the price.");
  const points = returnTrip ? [start, destination, start] : [start, destination];
  return getDrivingRouteEstimate(points, googleMapsApiKey, fetchImpl);
}

export function calculateTourEstimate(distanceKm, vehicle, days, returnTrip, tariff = OUTSTATION_TARIFF, tolls = 0, tollEstimateIncluded = tolls > 0, durationHours = null) {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) throw new Error("A valid driving distance is required for a fare estimate.");
  const estimate = calculateOutstationFare(distanceKm, vehicle, days, returnTrip, tariff, tollEstimateIncluded ? tolls : 0, durationHours);
  return {
    roadDistanceKm: distanceKm,
    billedDistanceKm: estimate.billedDistanceKm,
    minimumBillableKm: estimate.minimumBillableKm,
    distanceCharge: estimate.distanceCharge,
    driverAllowance: estimate.driverAllowance,
    allowanceDays: estimate.allowanceDays,
    tolls: tollEstimateIncluded ? estimate.tolls : null,
    tollEstimateIncluded,
    tripDays: estimate.tripDays,
    total: estimate.total,
    note: returnTrip
      ? (tollEstimateIncluded
        ? "Round-trip estimate including route toll estimate."
        : "Round-trip estimate. Tolls are excluded.")
      : (tollEstimateIncluded
        ? "One-way estimate including route toll estimate."
        : "One-way estimate. Tolls are excluded."),
  };
}
