import assert from "node:assert/strict";
import test from "node:test";
import { formatTime12h, joinTime12h, splitTime12h, timeOptionsWith } from "./timeFormat.js";

test("formats stored 24-hour times as 12-hour AM/PM labels", () => {
  assert.equal(formatTime12h("09:00"), "9:00 AM");
  assert.equal(formatTime12h("00:00"), "12:00 AM");
  assert.equal(formatTime12h("12:00"), "12:00 PM");
  assert.equal(formatTime12h("13:05"), "1:05 PM");
  assert.equal(formatTime12h("23:45"), "11:45 PM");
  assert.equal(formatTime12h("14:30:00"), "2:30 PM");
});

test("normalises existing 12-hour values without double-shifting", () => {
  assert.equal(formatTime12h("2:30 PM"), "2:30 PM");
  assert.equal(formatTime12h("12:15 am"), "12:15 AM");
  assert.equal(formatTime12h("2026-12-01T16:45"), "4:45 PM");
});

test("leaves unknown or empty values untouched", () => {
  assert.equal(formatTime12h(""), "");
  assert.equal(formatTime12h(null), "");
  assert.equal(formatTime12h("morning"), "morning");
});

test("offers every quarter hour in 12-hour form", () => {
  const options = timeOptionsWith("09:00");
  assert.equal(options.length, 96);
  assert.equal(options.find((option) => option.value === "00:00")?.label, "12:00 AM");
  assert.equal(options.find((option) => option.value === "12:00")?.label, "12:00 PM");
});

test("keeps an existing off-grid time selectable", () => {
  const options = timeOptionsWith("14:37");
  assert.equal(options.length, 97);
  assert.equal(options.find((option) => option.value === "14:37")?.label, "2:37 PM");
});

test("splits and rebuilds every minute of the day without drift", () => {
  for (let minutes = 0; minutes < 24 * 60; minutes += 1) {
    const value = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const parts = splitTime12h(value);
    assert.equal(joinTime12h(parts.hour12, parts.minute, parts.meridiem), value);
  }
});

test("maps midnight and noon to 12 AM and 12 PM", () => {
  assert.deepEqual(splitTime12h("00:07"), { hour12: 12, minute: "07", meridiem: "AM" });
  assert.deepEqual(splitTime12h("12:07"), { hour12: 12, minute: "07", meridiem: "PM" });
  assert.equal(joinTime12h(12, "07", "AM"), "00:07");
  assert.equal(joinTime12h(12, "07", "PM"), "12:07");
});
