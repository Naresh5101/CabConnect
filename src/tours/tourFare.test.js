import test from "node:test";
import assert from "node:assert/strict";
import { calculateTourEstimate, getTourRoadEstimate } from "./tourFare.js";

test("tour route distance follows the selected one-way or return road route", async () => {
  const routeCalls = [];
  const fetchRoute = async (url) => {
    routeCalls.push(String(url));
    return { ok: true, json: async () => ({ code: "Ok", routes: [{ distance: 123_000, duration: 7_200, legs: [{ distance: 123_000, duration: 7_200 }] }] }) };
  };
  const start = { lat: 13.05, lon: 80.18 };
  const destination = { lat: 10.01, lon: 76.95 };
  const oneWay = await getTourRoadEstimate(start, destination, false, "", fetchRoute);
  const returnRoute = await getTourRoadEstimate(start, destination, true, "", fetchRoute);
  assert.equal(oneWay.distanceKm, 123);
  assert.equal(returnRoute.distanceKm, 123);
  assert.equal(routeCalls.length, 2);
  assert.match(routeCalls[0], /80\.18,13\.05;76\.95,10\.01/);
  assert.match(routeCalls[1], /80\.18,13\.05;76\.95,10\.01;80\.18,13\.05/);
});

test("tour estimate adds mapped route tolls to the customer total", () => {
  const vehicle = { outstationOneWayPerKm: 15, driverAllowancePerDay: 500 };
  const estimate = calculateTourEstimate(100, vehicle, 1, false, undefined, 42);

  assert.equal(estimate.distanceCharge, 1950);
  assert.equal(estimate.tolls, 42);
  assert.equal(estimate.total, 2492);
  assert.equal(estimate.tollEstimateIncluded, true);
  assert.match(estimate.note, /route toll estimate/i);
});

test("tour estimate marks tolls excluded when route toll pricing is unavailable", () => {
  const vehicle = { outstationOneWayPerKm: 15, driverAllowancePerDay: 500 };
  const estimate = calculateTourEstimate(100, vehicle, 1, false, undefined, 0, false);

  assert.equal(estimate.distanceCharge, 1950);
  assert.equal(estimate.tolls, null);
  assert.equal(estimate.tollEstimateIncluded, false);
  assert.equal(estimate.total, 2450);
  assert.match(estimate.note, /tolls.*excluded/i);
});

test("tour estimates apply the same twelve-hour allowance rule using routed duration", () => {
  const vehicle = { outstationOneWayPerKm: 15, driverAllowancePerDay: 500 };
  const beforeAllowance = calculateTourEstimate(130, vehicle, 1, false, undefined, 0, false, 12);
  const afterAllowance = calculateTourEstimate(130, vehicle, 1, false, undefined, 0, false, 13);
  assert.equal(beforeAllowance.allowanceDays, 0);
  assert.equal(beforeAllowance.total, 1950);
  assert.equal(afterAllowance.allowanceDays, 1);
  assert.equal(afterAllowance.total, 2450);
});
