import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { templeCategories, temples } from "./templeData.js";
import { templePhotoCredits } from "./templePhotoCredits.js";
import {
  buildTempleWhatsAppMessage,
  buildTempleDayPlan,
  buildTempleGeocodeQuery,
  calculateTempleFare,
  filterTempleCatalogue,
  geocodeTravelStop,
  requestRoadDistance,
  requestRoadFareEstimate,
  suggestNearestOrder,
  toggleTempleSelection,
} from "./templeUtils.js";

test("catalogue records are unique and all six Arupadai temples are selectable", () => {
  assert.equal(new Set(temples.map(({ id }) => id)).size, temples.length);
  const arupadaiTemples = temples.filter(({ categories }) => categories.includes("arupadai"));
  assert.equal(arupadaiTemples.length, 6);
  assert.ok(arupadaiTemples.every(({ coordinates }) => Number.isFinite(coordinates?.lat) && Number.isFinite(coordinates?.lon)));
});

test("every temple has a local image and an image credit", () => {
  for (const temple of temples) {
    assert.ok(temple.image, `${temple.id} should have an image`);
    assert.ok(existsSync(`public${temple.image}`), `${temple.image} should exist`);
    assert.ok(templePhotoCredits[temple.image], `${temple.image} should have credit metadata`);
  }
});

test("Tirupati and Sabarimala are available as pilgrimage stops", () => {
  const tirupati = temples.find(({ id }) => id === "tirupati");
  const sabarimala = temples.find(({ id }) => id === "sabarimala");
  assert.equal(tirupati?.state, "Andhra Pradesh");
  assert.ok(tirupati?.categories.includes("pilgrimage"));
  assert.equal(sabarimala?.state, "Kerala");
  assert.ok(sabarimala?.categories.includes("sabarimala"));
  assert.equal(filterTempleCatalogue(temples, "sabarimala").length, 1);
  assert.ok(Number.isFinite(tirupati?.coordinates?.lat) && Number.isFinite(sabarimala?.coordinates?.lon));
});

test("Navatirupathi category and temples are removed from the catalogue", () => {
  const removedIds = [
    "srivaikuntam",
    "natham",
    "thirupuliyangudi",
    "alwarthirunagari",
    "thenthiruperai",
    "thirukolur",
    "tholaivillimangalam-devapiran",
    "tholaivillimangalam-aravindalochanar",
    "perungulam",
  ];
  assert.ok(templeCategories.every(({ id }) => id !== "navatirupathi"));
  assert.ok(removedIds.every((id) => !temples.some((temple) => temple.id === id)));
});

test("custom temple stops geocode and appear in route requests", () => {
  const customTemple = {
    id: "custom-kallazhagar",
    name: "Kallazhagar Temple",
    town: "Alagar Kovil, Madurai",
    district: "Madurai",
    state: "Tamil Nadu",
    categories: ["custom"],
  };
  assert.equal(filterTempleCatalogue([customTemple], "custom").length, 1);
  assert.equal(buildTempleGeocodeQuery(customTemple), "Kallazhagar Temple, Alagar Kovil, Madurai, Tamil Nadu, India");
  const message = buildTempleWhatsAppMessage({
    category: "Custom Temple Tour",
    temples: [customTemple],
    start: "Chennai, Tamil Nadu",
    days: 1,
    travellers: 2,
    vehicle: { label: "Dzire" },
  });
  assert.ok(message.includes("1. Kallazhagar Temple — Alagar Kovil, Madurai, Tamil Nadu"));
  assert.match(message, /Day 1: Kallazhagar Temple/);
  assert.match(message, /Route\/fare estimate: Not available/i);
});

test("category filtering, text search and custom browsing return relevant records", () => {
  assert.equal(filterTempleCatalogue(temples, "arupadai").length, 6);
  assert.equal(filterTempleCatalogue(temples, "amman").some(({ id }) => id === "meenakshi"), true);
  assert.equal(filterTempleCatalogue(temples, "all", "திருச்செந்தூர்")[0]?.id, "tiruchendur");
  assert.equal(filterTempleCatalogue(temples, "custom").length, temples.length);
  const tirupatiResults = filterTempleCatalogue(temples, "all", "Tirupati");
  assert.equal(tirupatiResults[0]?.id, "tirupati");
  assert.ok(tirupatiResults.some(({ id }) => id === "srikalahasti"));
  assert.equal(filterTempleCatalogue(temples, "all", "Thirupathi")[0]?.id, "tirupati");
  assert.equal(filterTempleCatalogue(temples, "all", "Kalkasthi")[0]?.id, "srikalahasti");
});

test("selection toggles preserve order and support mixing categories", () => {
  let selected = [];
  selected = toggleTempleSelection(selected, "palani");
  selected = toggleTempleSelection(selected, "meenakshi");
  selected = toggleTempleSelection(selected, "tiruchendur");
  assert.deepEqual(selected, ["palani", "meenakshi", "tiruchendur"]);
  assert.deepEqual(toggleTempleSelection(selected, "meenakshi"), ["palani", "tiruchendur"]);
});

test("day plan keeps selected order and groups same-town temples together", () => {
  const selected = temples.slice(0, 5);
  const plan = buildTempleDayPlan(selected);
  assert.deepEqual(plan.map(({ day, temples: dayTemples }) => [day, dayTemples.map(({ id }) => id)]), [
    [1, [selected[0].id, selected[1].id]],
    [2, [selected[2].id, selected[3].id]],
    [3, [selected[4].id]],
  ]);
  assert.deepEqual(buildTempleDayPlan(), []);

  const kanchipuramTemples = temples.filter(({ categories }) => categories.includes("kanchipuram"));
  const cityPlan = buildTempleDayPlan(kanchipuramTemples);
  assert.equal(cityPlan.length, 1);
  assert.deepEqual(cityPlan[0].temples.map(({ id }) => id), kanchipuramTemples.map(({ id }) => id));
});

test("temple lookup query removes repeated name and town components", () => {
  const suryanar = temples.find(({ id }) => id === "suryanar");
  assert.equal(buildTempleGeocodeQuery(suryanar), "Suryanar Kovil, near Kumbakonam, Thanjavur, Tamil Nadu, India");
  assert.deepEqual(suryanar.coordinates, { lat: 11.02972, lon: 79.47778 });
});

test("road route service failures are reported and never become a fabricated distance", async () => {
  await assert.rejects(
    requestRoadDistance({ lat: 13, lon: 80 }, [{ lat: 10, lon: 78 }], async () => ({ ok: false })),
    /routing service is unavailable/i,
  );
  await assert.rejects(
    requestRoadDistance({ lat: 13, lon: 80 }, [{ lat: 10, lon: 78 }], async () => ({ ok: true, json: async () => ({ code: "NoRoute", routes: [] }) })),
    /complete road route could not be found/i,
  );
});

test("multi-temple fare routes sum separate road legs to avoid bad multi-stop snaps", async () => {
  const calls = [];
  const estimate = await requestRoadFareEstimate(
    { lat: 13, lon: 80 },
    [{ lat: 10, lon: 78 }, { lat: 8, lon: 78 }],
    "",
    async (url) => {
      calls.push(String(url));
      return {
        ok: true,
        json: async () => ({
          code: "Ok",
          routes: [{ distance: 100000, duration: 3600, legs: [{ distance: 100000, duration: 3600 }] }],
        }),
      };
    },
  );
  assert.equal(calls.length, 3);
  assert.equal(estimate.distanceKm, 300);
  assert.equal(estimate.durationHours, 3);
  assert.equal(estimate.firstLegDistanceKm, 100);
  assert.equal(estimate.tollEstimateIncluded, false);
});

test("temple geocoding falls back to a rate-limited India-only provider", async () => {
  const location = await geocodeTravelStop("Test Temple, Tirunelveli, Tamil Nadu", "Tamil Nadu", async (url) => {
    if (String(url).includes("nominatim.openstreetmap.org")) {
      return { ok: true, json: async () => [{ lat: "8.72", lon: "77.70", address: { country_code: "in", state: "Tamil Nadu" } }] };
    }
    throw new TypeError("Photon temporarily unreachable");
  });
  assert.deepEqual(location, { lat: 8.72, lon: 77.7 });
});

test("the default Chennai start resolves without relying on a public geocoder", async () => {
  const location = await geocodeTravelStop("Chennai, Tamil Nadu", "Tamil Nadu", async () => {
    throw new Error("The test must not need an external geocoder");
  });
  assert.deepEqual(location, { lat: 13.0827, lon: 80.2707 });
});

test("road-based order suggestion is explicit and uses route table distances", async () => {
  const result = await suggestNearestOrder(
    { lat: 13, lon: 80 },
    [{ id: "far" }, { id: "near" }],
    { far: { lat: 11, lon: 78 }, near: { lat: 12, lon: 80 } },
    async () => ({ ok: true, json: async () => ({ code: "Ok", distances: [[0, 9000, 3000], [9000, 0, 5000], [3000, 5000, 0]] }) }),
  );
  assert.deepEqual(result, ["near", "far"]);
});

test("road-based order minimizes the complete loop including the return to the start", async () => {
  const result = await suggestNearestOrder(
    { lat: 13, lon: 80 },
    [{ id: "a" }, { id: "b" }, { id: "c" }],
    { a: { lat: 12, lon: 80 }, b: { lat: 11, lon: 80 }, c: { lat: 10, lon: 80 } },
    async () => ({
      ok: true,
      json: async () => ({
        code: "Ok",
        distances: [
          [0, 1_000, 2_000, 3_000],
          [1_000, 0, 1_000, 2_000],
          [1_000, 1_000, 0, 100_000],
          [1_000, 1_000, 1_000, 0],
        ],
      }),
    }),
  );
  assert.deepEqual(result, ["a", "c", "b"]);
});

test("fare recalculates from route distance, chosen vehicle and trip duration", () => {
  const dzire = { label: "Dzire", outstationRoundTripPerKm: 14, driverAllowancePerDay: 300 };
  const ertiga = { label: "Ertiga", outstationRoundTripPerKm: 17, driverAllowancePerDay: 400 };
  const first = calculateTempleFare(300, dzire, 2);
  const changed = calculateTempleFare(300, ertiga, 3);
  assert.equal(first.billedDistanceKm, 500);
  assert.equal(first.total, 7600);
  assert.match(first.note, /overnight hotel stays and their costs.*excluded/i);
  const withTolls = calculateTempleFare(300, dzire, 2, undefined, 180);
  assert.equal(withTolls.tolls, 180);
  assert.equal(withTolls.total, 7780);
  const shortRoute = calculateTempleFare(300, dzire, 2, undefined, 0, false, 12);
  assert.equal(shortRoute.allowanceDays, 1);
  assert.equal(shortRoute.total, 7300);
  assert.equal(changed.billedDistanceKm, 750);
  assert.equal(changed.total, 13950);
  assert.throws(() => calculateTempleFare(null, dzire, 2), /verified road distance/i);
});

test("WhatsApp request includes ordered stops, route kilometres and fare details", () => {
  const message = buildTempleWhatsAppMessage({
    category: "Custom Temple Tour",
    temples: [temples.find(({ id }) => id === "palani"), temples.find(({ id }) => id === "meenakshi")],
    start: "Chennai, Tamil Nadu",
    date: "2026-12-01",
    days: 3,
    travellers: 2,
    vehicle: { label: "Dzire" },
    fare: { distanceKm: 640, distanceCharge: 8960, driverAllowance: 1200, tripDays: 3, total: 10160 },
    customerName: "Test Rider",
    phone: "+91 9876543210",
    notes: "Wheelchair assistance",
  });
  assert.ok(message.includes("1. Palani Murugan Temple"));
  assert.ok(message.indexOf("Palani Murugan Temple") < message.indexOf("Meenakshi Amman Temple"));
  assert.ok(message.includes("₹10160"));
  assert.match(message, /Estimated road distance: 640 km/i);
  assert.match(message, /Distance fare: ₹8,960/i);
  assert.match(message, /Driver allowance: ₹1,200/i);
  assert.match(message, /includes Google Maps route toll pricing/i);
  assert.doesNotMatch(message, /Tolls:|toll amount:/i);
  assert.ok(message.includes("Day 1: Palani Murugan Temple → Meenakshi Amman Temple"));
  assert.match(message, /overnight hotel stays and their costs.*not included/i);
  assert.ok(message.includes("Wheelchair assistance"));
});
