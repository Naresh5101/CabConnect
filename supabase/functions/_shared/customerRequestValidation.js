const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const validText = (value, max, required = false) => typeof value === "string" && value.length <= max && (!required || value.trim().length > 0);
const isIntegerBetween = (value, min, max) => Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max;

export function isValidTempleTourRequest(data) {
  if (!isRecord(data) || !validText(data.start, 300, true) || !validText(data.travelDate, 10, true)
    || !isIntegerBetween(data.days, 1, 30) || !isIntegerBetween(data.travellers, 1, 40)
    || !Array.isArray(data.temples) || data.temples.length < 1 || data.temples.length > 60
    || !data.temples.every((temple) => isRecord(temple) && validText(temple.name, 180, true))) return false;

  if (typeof data.vehicle === "string") return validText(data.vehicle, 100, true);
  if (!isRecord(data.vehicle)
    || !validText(data.vehicle.id, 40, true)
    || !validText(data.vehicle.label, 100, true)
    || !isIntegerBetween(data.vehicle.passengers, 1, 12)) return false;

  return Number(data.travellers) <= Number(data.vehicle.passengers);
}
