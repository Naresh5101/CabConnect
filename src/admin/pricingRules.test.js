import test from "node:test";
import assert from "node:assert/strict";
import { applyPricingRules, updatePricingRule, validatePricingRules } from "./pricingRules.js";
import { calculateLocalPackage, calculateOutstationFare, getHourlyRentalPackages } from "../utils/fareRules.js";

const rules = {
  tariff: { oneWayMinimumKm: 130, roundTripMinimumKmPerDay: 250, localKmPerHour: 10 },
  vehicles: {
    dzire: { perKm: 20, shortTripPerKm: 20, outstationOneWayPerKm: 15, outstationRoundTripPerKm: 14, localPackages: { 4: 1300, 8: 2300, 12: 3200 }, extraHourRate: 250, airportMinimum: 1000, driverAllowancePerDay: 500 },
    ertiga: { perKm: 28, shortTripPerKm: 30, outstationOneWayPerKm: 20, outstationRoundTripPerKm: 19, localPackages: { 4: 2000, 8: 3300, 12: 4700 }, extraHourRate: 350, airportMinimum: 1500, driverAllowancePerDay: 600 },
  },
};

test("pricing validation rejects negative or missing amounts", () => {
  assert.equal(validatePricingRules(rules), "");
  assert.match(validatePricingRules(updatePricingRule(rules, ["vehicles", "dzire", "perKm"], -1)), /valid positive amount/);
  assert.match(validatePricingRules(updatePricingRule(rules, ["vehicles", "ertiga", "localPackages", 8], "")), /valid positive amount/);
});

test("pricing rules update the matching vehicle and leave unrelated vehicle data intact", () => {
  const base = [{ id: "dzire", label: "Dzire", perKm: 10, image: "/dzire.png" }, { id: "ertiga", label: "Ertiga", perKm: 15 }];
  const updated = applyPricingRules(base, rules);
  assert.equal(updated[0].perKm, 20);
  assert.equal(updated[0].image, "/dzire.png");
  assert.equal(updated[1].perKm, 28);
});

test("saved rule values drive outstation minimums and local package distance", () => {
  const vehicle = applyPricingRules([{ id: "dzire" }], rules)[0];
  const tariff = { ...rules.tariff, oneWayMinimumKm: 150, localKmPerHour: 12 };
  const outstation = calculateOutstationFare(80, vehicle, 1, false, tariff);
  const local = calculateLocalPackage(4, vehicle, tariff);
  assert.equal(outstation.billedDistanceKm, 150);
  assert.equal(outstation.total, 2750);
  assert.equal(local.includedKm, 48);
});

test("outstation totals include the route-based toll estimate without changing the configured fare rates", () => {
  const vehicle = applyPricingRules([{ id: "dzire" }], rules)[0];
  const estimate = calculateOutstationFare(130, vehicle, 1, false, rules.tariff, 240);
  assert.equal(estimate.distanceCharge, 1950);
  assert.equal(estimate.tolls, 240);
  assert.equal(estimate.total, 2690);
  assert.throws(() => calculateOutstationFare(130, vehicle, 1, false, rules.tariff, -1), /valid route toll estimate/i);
});

test("booking outstation driver allowance starts after twelve hours and recurs every twenty-four hours", () => {
  const vehicle = applyPricingRules([{ id: "dzire" }], rules)[0];
  assert.equal(calculateOutstationFare(130, vehicle, 1, false, rules.tariff, 0, 12).driverAllowance, 0);
  assert.equal(calculateOutstationFare(130, vehicle, 1, false, rules.tariff, 0, 13).driverAllowance, 500);
  assert.equal(calculateOutstationFare(130, vehicle, 2, false, rules.tariff, 0, 36).driverAllowance, 500);
  assert.equal(calculateOutstationFare(130, vehicle, 2, false, rules.tariff, 0, 37).driverAllowance, 1000);
});

test("one-way and round-trip quotes use their own configured rates and minimums", () => {
  const vehicles = applyPricingRules([{ id: "dzire" }, { id: "ertiga" }], rules);
  const sedan = vehicles[0];
  const suv = vehicles[1];
  const oneWaySedan = calculateOutstationFare(80, sedan, 1, false, rules.tariff, 0, 12);
  assert.equal(oneWaySedan.billedDistanceKm, 130);
  assert.equal(oneWaySedan.distanceCharge, 1950);
  assert.equal(oneWaySedan.driverAllowance, 0);
  assert.equal(oneWaySedan.total, 1950);

  const oneWaySuv = calculateOutstationFare(200, suv, 1, false, rules.tariff, 0, 13);
  assert.equal(oneWaySuv.billedDistanceKm, 200);
  assert.equal(oneWaySuv.distanceCharge, 4000);
  assert.equal(oneWaySuv.driverAllowance, 600);
  assert.equal(oneWaySuv.total, 4600);

  const roundTripSedan = calculateOutstationFare(400, sedan, 2, true, rules.tariff, 0, 20);
  assert.equal(roundTripSedan.billedDistanceKm, 500);
  assert.equal(roundTripSedan.distanceCharge, 7000);
  assert.equal(roundTripSedan.allowanceDays, 1);
  assert.equal(roundTripSedan.total, 7500);

  const roundTripSuv = calculateOutstationFare(600, suv, 2, true, rules.tariff, 100, 37);
  assert.equal(roundTripSuv.billedDistanceKm, 600);
  assert.equal(roundTripSuv.distanceCharge, 11400);
  assert.equal(roundTripSuv.allowanceDays, 2);
  assert.equal(roundTripSuv.total, 12700);
});

test("configured 8- and 12-hour package prices drive matching estimates", () => {
  const customizedRules = structuredClone(rules);
  customizedRules.vehicles.ertiga.localPackages[8] = 3250;
  customizedRules.vehicles.ertiga.localPackages[12] = 4550;
  const vehicle = applyPricingRules([{ id: "ertiga" }], customizedRules)[0];

  assert.equal(calculateLocalPackage(8, vehicle).packageCharge, 3250);
  assert.equal(calculateLocalPackage(12, vehicle).packageCharge, 4550);
  assert.equal(calculateLocalPackage(10, vehicle).packageCharge, 3950);
});

test("minCityFare validation accepts valid amounts and rejects invalid ones", () => {
  // Rules without minCityFare should still pass (optional field)
  assert.equal(validatePricingRules(rules), "");
  // Rules with valid minCityFare should pass
  const rulesWithMin = updatePricingRule(rules, ["tariff", "minCityFare"], 150);
  assert.equal(validatePricingRules(rulesWithMin), "");
  // Rules with invalid minCityFare (zero / negative) should fail
  const rulesWithBadMin = updatePricingRule(rules, ["tariff", "minCityFare"], 0);
  assert.match(validatePricingRules(rulesWithBadMin), /minimum fare/i);
});

test("hourly rental packages expose km limits and scale 2- and 3-hour estimates", () => {
  const packages = getHourlyRentalPackages(rules.tariff);
  assert.deepEqual(
    packages.map((pkg) => pkg.label),
    [
      "2 hrs 20 km",
      "2 hrs 25 km",
      "3 hrs 30 km",
      "4 hrs 40 km",
      "5 hrs 50 km",
      "6 hrs 60 km",
      "7 hrs 70 km",
      "8 hrs 80 km",
      "9 hrs 90 km",
      "10 hrs 100 km",
      "12 hrs 120 km",
    ],
  );

  const sedan = applyPricingRules([{ id: "dzire" }], rules)[0];
  const twoHrTwenty = calculateLocalPackage(packages[0], sedan, rules.tariff);
  const twoHrTwentyFive = calculateLocalPackage(packages[1], sedan, rules.tariff);
  const threeHrThirty = calculateLocalPackage(packages[2], sedan, rules.tariff);

  assert.equal(twoHrTwenty.packageHours, 2);
  assert.equal(twoHrTwenty.includedKm, 20);
  assert.equal(twoHrTwenty.packageCharge, 650);

  assert.equal(twoHrTwentyFive.packageHours, 2);
  assert.equal(twoHrTwentyFive.includedKm, 25);
  assert.equal(twoHrTwentyFive.packageCharge, 750);

  assert.equal(threeHrThirty.packageHours, 3);
  assert.equal(threeHrThirty.includedKm, 30);
  assert.equal(threeHrThirty.packageCharge, 975);
});

test("every hourly rental option matches configured sedan and SUV prices", () => {
  const packages = getHourlyRentalPackages(rules.tariff);
  const sedan = applyPricingRules([{ id: "dzire" }], rules)[0];
  const suv = applyPricingRules([{ id: "ertiga" }], rules)[0];
  const expectedSedan = [650, 750, 975, 1300, 1550, 1800, 2050, 2300, 2550, 2800, 3200];
  const expectedSuv = [1000, 1140, 1500, 2000, 2350, 2700, 3050, 3300, 3650, 4000, 4700];
  assert.deepEqual(packages.map((pkg) => calculateLocalPackage(pkg, sedan, rules.tariff).packageCharge), expectedSedan);
  assert.deepEqual(packages.map((pkg) => calculateLocalPackage(pkg, suv, rules.tariff).packageCharge), expectedSuv);
});
