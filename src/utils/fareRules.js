/** Representative Chennai operator tariff rules. Confirm partner rates before launch. */
export const OUTSTATION_TARIFF = {
  oneWayMinimumKm: 130,
  roundTripMinimumKmPerDay: 250,
  localKmPerHour: 10,
  /** Minimum fare for a daily city ride — applied per vehicle below, falls back to this if absent. */
  minCityFare: 150,
  /** Minimum distance billed for a daily city ride. */
  dailyMinimumKm: 1,
};

/** Standard hourly rental packages with per-package kilometre limits. */
export const HOURLY_RENTAL_SPECS = [
  { id: "2-20", hours: 2, kmBonus: 0 },
  { id: "2-25", hours: 2, kmBonus: 5 },
  { id: "3-30", hours: 3, kmBonus: 0 },
  { id: "4-40", hours: 4, kmBonus: 0 },
  { id: "5-50", hours: 5, kmBonus: 0 },
  { id: "6-60", hours: 6, kmBonus: 0 },
  { id: "7-70", hours: 7, kmBonus: 0 },
  { id: "8-80", hours: 8, kmBonus: 0 },
  { id: "9-90", hours: 9, kmBonus: 0 },
  { id: "10-100", hours: 10, kmBonus: 0 },
  { id: "12-120", hours: 12, kmBonus: 0 },
];

export function getHourlyRentalPackages(tariff = OUTSTATION_TARIFF) {
  const kmPerHour = Math.max(1, Number(tariff?.localKmPerHour) || OUTSTATION_TARIFF.localKmPerHour);
  return HOURLY_RENTAL_SPECS.map(({ id, hours, kmBonus }) => {
    const includedKm = hours * kmPerHour + kmBonus;
    return {
      id,
      hours,
      kmBonus,
      includedKm,
      label: `${hours} hrs ${includedKm} km`,
    };
  });
}

/**
 * Calculate a traditional chauffeur-driven outstation estimate.
 * `distanceKm` is the complete routed distance to bill: one-way for a drop,
 * or the routed return distance for a round trip.
 */
export function calculateOutstationFare(distanceKm, vehicle, days = 1, returnTrip = false, tariff = OUTSTATION_TARIFF, tolls = 0, durationHours = null) {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) throw new Error("A valid road distance is required for an outstation estimate.");
  if (!Number.isFinite(tolls) || tolls < 0) throw new Error("A valid route toll estimate is required for an outstation estimate.");
  const tripDays = Math.max(1, Number(days) || 1);
  const minimumKm = returnTrip
    ? tariff.roundTripMinimumKmPerDay * tripDays
    : tariff.oneWayMinimumKm;
  const billedDistanceKm = Math.max(distanceKm, minimumKm);
  const perKm = returnTrip ? vehicle.outstationRoundTripPerKm : vehicle.outstationOneWayPerKm;
  const distanceCharge = billedDistanceKm * perKm;
  const allowanceDays = Number.isFinite(Number(durationHours)) && durationHours !== null
    ? Math.max(tripDays - 1, Math.ceil(Math.max(0, Number(durationHours) - 12) / 24))
    : tripDays;
  const driverAllowance = vehicle.driverAllowancePerDay * allowanceDays;
  return {
    distanceKm,
    billedDistanceKm,
    minimumBillableKm: minimumKm,
    distanceCharge,
    driverAllowance,
    allowanceDays,
    tolls,
    total: distanceCharge + driverAllowance + tolls,
    tripDays,
    perKm,
    returnTrip,
  };
}

/** Chennai local packages: 2–12 hour options with per-package kilometre limits. */
export function calculateLocalPackage(hoursOrPackage, vehicle, tariff = OUTSTATION_TARIFF) {
  const selection = typeof hoursOrPackage === "object" && hoursOrPackage !== null
    ? hoursOrPackage
    : { hours: hoursOrPackage, kmBonus: 0 };
  const requestedHours = Math.max(1, Number(selection.hours) || 4);
  const kmBonus = Math.max(0, Number(selection.kmBonus) || 0);
  const kmPerHour = Math.max(1, Number(tariff?.localKmPerHour) || OUTSTATION_TARIFF.localKmPerHour);
  const packageHours = requestedHours;
  let baseCharge;
  if (packageHours < 4) {
    baseCharge = Math.round((vehicle.localPackages[4] / 4) * packageHours);
  } else if (packageHours === 4) {
    baseCharge = vehicle.localPackages[4];
  } else if (packageHours <= 8) {
    baseCharge = packageHours === 8
      ? vehicle.localPackages[8]
      : vehicle.localPackages[4] + (packageHours - 4) * vehicle.extraHourRate;
  } else if (packageHours <= 12) {
    baseCharge = packageHours === 12
      ? vehicle.localPackages[12]
      : vehicle.localPackages[8] + (packageHours - 8) * vehicle.extraHourRate;
  } else {
    baseCharge = vehicle.localPackages[12] + (packageHours - 12) * vehicle.extraHourRate;
  }
  const extraKmCharge = kmBonus > 0 ? Math.round(kmBonus * (Number(vehicle.perKm) || 0)) : 0;
  const packageCharge = baseCharge + extraKmCharge;
  const includedKm = Number.isFinite(Number(selection.includedKm)) && Number(selection.includedKm) > 0
    ? Number(selection.includedKm)
    : packageHours * kmPerHour + kmBonus;
  return {
    requestedHours,
    packageHours,
    includedKm,
    kmBonus,
    packageCharge,
  };
}
