import test from "node:test";
import assert from "node:assert/strict";
import { getTourVehicleOptions, TEMPO_TRAVELLER_VEHICLE } from "./tourVehicles.js";

test("Tempo Traveller is appended to tour vehicle options without changing the cab fleet", () => {
  const vehicles = [{ id: "dzire", label: "Sedan" }, { id: "ertiga", label: "SUV" }];
  const options = getTourVehicleOptions(vehicles);

  assert.deepEqual(options.slice(0, 2), vehicles);
  assert.equal(options[2], TEMPO_TRAVELLER_VEHICLE);
  assert.equal(vehicles.length, 2);
});

test("Tempo Traveller is not duplicated in tour vehicle options", () => {
  const vehicles = [{ id: "dzire" }, TEMPO_TRAVELLER_VEHICLE];
  assert.equal(getTourVehicleOptions(vehicles), vehicles);
});
