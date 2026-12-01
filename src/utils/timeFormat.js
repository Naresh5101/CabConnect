const TIME_PATTERN = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?$/i;

/**
 * Convert a stored 24-hour time ("14:30", "14:30:00") into a customer-facing
 * 12-hour label ("2:30 PM"). Already-formatted 12-hour values are normalised,
 * and anything unrecognised is returned unchanged.
 */
export function formatTime12h(value) {
  if (value === null || value === undefined) return "";
  const raw = String(value).trim();
  if (!raw) return "";

  const timePart = raw.includes("T") ? raw.slice(raw.indexOf("T") + 1).trim() : raw;
  const match = timePart.match(TIME_PATTERN);
  if (!match) return raw;

  let hours = Number(match[1]);
  const minutes = match[2];
  const meridiem = match[3] ? match[3].replace(/\./g, "").toUpperCase() : "";

  if (meridiem) {
    if (meridiem === "PM" && hours < 12) hours += 12;
    if (meridiem === "AM" && hours === 12) hours = 0;
  }
  if (!Number.isFinite(hours) || hours > 23) return raw;

  const suffix = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 || 12;
  return `${hour12}:${minutes} ${suffix}`;
}

/** Split a stored time into the three parts a 12-hour picker needs. */
export function splitTime12h(value) {
  const raw = String(value ?? "").trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return { hour12: 9, minute: "00", meridiem: "AM" };
  const hours = Math.min(23, Number(match[1]));
  return {
    hour12: hours % 12 || 12,
    minute: match[2],
    meridiem: hours >= 12 ? "PM" : "AM",
  };
}

/** Rebuild the stored 24-hour value from the three picker parts. */
export function joinTime12h(hour12, minute, meridiem) {
  let hours = Number(hour12) % 12;
  if (meridiem === "PM") hours += 12;
  return `${String(hours).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Every quarter-hour of the day, labelled in 12-hour format. */
export const TIME_OPTIONS = Array.from({ length: 24 * 4 }, (_, index) => {
  const totalMinutes = index * 15;
  const value = `${String(Math.floor(totalMinutes / 60)).padStart(2, "0")}:${String(totalMinutes % 60).padStart(2, "0")}`;
  return { value, label: formatTime12h(value) };
});

/** Keep an existing off-grid time (for example "14:37") selectable. */
export function timeOptionsWith(value) {
  if (!value || TIME_OPTIONS.some((option) => option.value === value)) return TIME_OPTIONS;
  const label = formatTime12h(value);
  if (!label) return TIME_OPTIONS;
  return [...TIME_OPTIONS, { value, label }].sort((a, b) => a.value.localeCompare(b.value));
}
