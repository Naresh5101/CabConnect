import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchGooglePlaceSuggestions,
  geocodeGoogleAddress,
  getDrivingDistanceMatrixKm,
  getDrivingRouteEstimate,
  getGoogleDrivingDistanceMatrixKm,
  getGoogleDrivingDistanceKm,
  loadGoogleMapsLibrary,
  resolveGooglePlacePrediction,
} from "./googleMaps.js";

async function withGoogleMaps(importLibrary, callback) {
  const previous = globalThis.google;
  globalThis.google = { maps: { importLibrary } };
  try {
    return await callback();
  } finally {
    if (previous === undefined) delete globalThis.google;
    else globalThis.google = previous;
  }
}

test("Google Maps integration reports missing browser keys", async () => {
  await assert.rejects(loadGoogleMapsLibrary("", "maps"), /VITE_GOOGLE_MAPS_API_KEY/);
});

test("Google driving routes request a driving distance and convert meters to kilometers", async () => {
  await withGoogleMaps(async (name) => {
    assert.equal(name, "routes");
    return {
      Route: {
        computeRoutes: async (request) => {
          assert.deepEqual(request.origin, { lat: 13.08, lng: 80.27 });
          assert.deepEqual(request.destination, { lat: 12.97, lng: 80.22 });
          assert.deepEqual(request.intermediates, [{ location: { lat: 12.99, lng: 80.25 } }]);
          assert.equal(request.travelMode, "DRIVING");
          assert.deepEqual(request.fields, ["distanceMeters"]);
        return { routes: [{ distanceMeters: 12450, duration: "46800s" }] };
        },
      },
    };
  }, async () => {
    const distance = await getGoogleDrivingDistanceKm([
      { lat: 13.08, lon: 80.27 },
      { lat: 12.99, lon: 80.25 },
      { lat: 12.97, lon: 80.22 },
    ], "test-key");
    assert.equal(distance, 12.45);
  });
});

test("Google toll estimates include INR FASTag prices and return the first leg distance", async () => {
  await withGoogleMaps(async () => ({
    Route: {
      computeRoutes: async (request) => {
        assert.deepEqual(request.extraComputations, ["TOLLS"]);
        assert.deepEqual(request.routeModifiers, { tollPasses: ["IN_FASTAG"] });
        assert.deepEqual(request.fields, ["distanceMeters", "duration", "legs.distanceMeters", "travelAdvisory.tollInfo"]);
        return {
          routes: [{
            distanceMeters: 49500,
            duration: "25200s",
            legs: [{ distanceMeters: 24700 }, { distanceMeters: 24800 }],
            travelAdvisory: {
              tollInfo: {
                estimatedPrice: [
                  { currencyCode: "INR", units: "20", nanos: 500000000 },
                  { currencyCode: "INR", units: "10", nanos: 250000000 },
                ],
              },
            },
          }],
        };
      },
    },
  }), async () => {
    const estimate = await getDrivingRouteEstimate([
      { lat: 13.08, lon: 80.27 },
      { lat: 12.97, lon: 80.22 },
      { lat: 13.08, lon: 80.27 },
    ], "test-key");
    assert.deepEqual(estimate, { distanceKm: 49.5, durationHours: 7, firstLegDistanceKm: 24.7, tollAmount: 31, tollEstimateIncluded: true });
  });
});

test("Google toll estimates require a price when a toll is reported", async () => {
  await withGoogleMaps(async () => ({
    Route: { computeRoutes: async () => ({ routes: [{ distanceMeters: 1000, travelAdvisory: { tollInfo: {} } }] }) },
  }), async () => {
    await assert.rejects(getDrivingRouteEstimate([
      { lat: 13.08, lon: 80.27 },
      { lat: 12.97, lon: 80.22 },
    ], "test-key"), /found tolls but could not price them/i);
  });
});

test("Google toll estimate is zero only when route data reports no tolls", async () => {
  await withGoogleMaps(async () => ({
    Route: { computeRoutes: async () => ({ routes: [{ distanceMeters: 1000 }] }) },
  }), async () => {
    const estimate = await getDrivingRouteEstimate([
      { lat: 13.08, lon: 80.27 },
      { lat: 12.97, lon: 80.22 },
    ], "test-key");
    assert.equal(estimate.tollAmount, 0);
  });
});

test("Route estimates fall back to OSRM distance without tolls when Google Maps is not configured", async () => {
  const estimate = await getDrivingRouteEstimate(
    [
      { lat: 13.08, lon: 80.27 },
      { lat: 12.97, lon: 80.22 },
      { lat: 13.08, lon: 80.27 },
    ],
    "",
    async () => ({
      ok: true,
      json: async () => ({
        code: "Ok",
        routes: [{ distance: 49500, duration: 25200, legs: [{ distance: 24700 }, { distance: 24800 }] }],
      }),
    }),
  );
  assert.deepEqual(estimate, {
    distanceKm: 49.5,
    durationHours: 7,
    firstLegDistanceKm: 24.7,
    tollAmount: 0,
    tollEstimateIncluded: false,
  });
});

test("Route estimates retry through a secondary road router when the primary is unreachable", async () => {
  let calls = 0;
  const estimate = await getDrivingRouteEstimate([
    { lat: 13.08, lon: 80.27 },
    { lat: 12.97, lon: 80.22 },
  ], "", async () => {
    calls += 1;
    if (calls <= 2) throw new TypeError("Network unavailable");
    return { ok: true, json: async () => ({ code: "Ok", routes: [{ distance: 42000, duration: 7200, legs: [{ distance: 42000 }] }] }) };
  });
  assert.equal(calls, 3);
  assert.equal(estimate.distanceKm, 42);
  assert.equal(estimate.tollEstimateIncluded, false);
});

test("Google route matrices convert valid distances and leave unreachable stops unavailable", async () => {
  await withGoogleMaps(async (name) => {
    assert.equal(name, "routes");
    return {
      RouteMatrix: {
        computeRouteMatrix: async ({ fields, travelMode }) => {
          assert.deepEqual(fields, ["distanceMeters", "condition"]);
          assert.equal(travelMode, "DRIVING");
          return {
            matrix: {
              rows: [
                { items: [{ distanceMeters: 0 }, { distanceMeters: 6200 }] },
                { items: [{ distanceMeters: 6200 }, { condition: "ROUTE_NOT_FOUND" }] },
              ],
            },
          };
        },
      },
    };
  }, async () => {
    const matrix = await getGoogleDrivingDistanceMatrixKm([
      { lat: 13.08, lon: 80.27 },
      { lat: 12.99, lon: 80.25 },
    ], "test-key");
    assert.deepEqual(matrix, [[null, 6.2], [6.2, null]]);
  });
});

test("road distance matrices fall back to a secondary provider when the primary is unavailable", async () => {
  const urls = [];
  const matrix = await getDrivingDistanceMatrixKm([
    { lat: 13.08, lon: 80.27 },
    { lat: 12.97, lon: 77.59 },
  ], "", async (url) => {
    urls.push(String(url));
    if (String(url).includes("router.project-osrm.org")) return { ok: false, status: 503 };
    return { ok: true, json: async () => ({ code: "Ok", distances: [[0, 350000], [350000, 0]] }) };
  });
  assert.equal(urls.length, 2);
  assert.match(urls[1], /routing\.openstreetmap\.de\/routed-car\/table/);
  assert.deepEqual(matrix, [[null, 350], [350, null]]);
});

test("road distance matrices use OpenStreetMap if Google route matrix fails", async () => {
  await withGoogleMaps(async () => ({
    RouteMatrix: { computeRouteMatrix: async () => { throw new Error("Google route matrix unavailable"); } },
  }), async () => {
    const matrix = await getDrivingDistanceMatrixKm([
      { lat: 13.08, lon: 80.27 },
      { lat: 12.97, lon: 77.59 },
    ], "test-key", async () => ({
      ok: true,
      json: async () => ({ code: "Ok", distances: [[0, 350000], [350000, 0]] }),
    }));
    assert.deepEqual(matrix, [[null, 350], [350, null]]);
  });
});

test("Google place search stays within India and reuses an autocomplete session token", async () => {
  const sessionToken = { id: "session" };
  const prediction = {
    text: { toString: () => "Anna Nagar, Chennai, Tamil Nadu, India" },
  };
  await withGoogleMaps(async (name) => {
    assert.equal(name, "places");
    return {
      AutocompleteSuggestion: {
        fetchAutocompleteSuggestions: async (request) => {
          assert.equal(request.input, "Anna Nagar");
          assert.equal(request.sessionToken, sessionToken);
          assert.deepEqual(request.includedRegionCodes, ["IN"]);
          assert.deepEqual(request.locationBias.circle.center, { lat: 13.0827, lng: 80.2707 });
          return { suggestions: [{ placePrediction: prediction }, { queryPrediction: {} }] };
        },
      },
      AutocompleteSessionToken: class {},
    };
  }, async () => {
    const result = await fetchGooglePlaceSuggestions("Anna Nagar", "test-key", {
      sessionToken,
      searchContext: "Chennai, Tamil Nadu",
    });
    assert.equal(result.sessionToken, sessionToken);
    assert.deepEqual(result.suggestions, [{ placePrediction: prediction }]);
  });
});

test("Google place selection returns verified India coordinates", async () => {
  const place = {
    formattedAddress: "Anna Nagar, Chennai, Tamil Nadu, India",
    location: { lat: () => 13.0878, lng: () => 80.2089 },
    fetchFields: async ({ fields }) => assert.deepEqual(fields, ["formattedAddress", "location", "displayName"]),
  };
  const prediction = { toPlace: () => place, placeId: "place-id" };
  const result = await resolveGooglePlacePrediction(prediction);
  assert.equal(result.label, place.formattedAddress);
  assert.deepEqual(result.coordinates, { lat: 13.0878, lon: 80.2089 });
  assert.equal(result.placeId, "place-id");
});

test("Google geocoding rejects results outside the requested Indian state", async () => {
  await withGoogleMaps(async (name) => {
    assert.equal(name, "geocoding");
    return {
      Geocoder: class {
        geocode = async (request) => {
          assert.equal(request.componentRestrictions.country, "IN");
          return {
            results: [{
              formatted_address: "Example, Karnataka, India",
              geometry: { location: { lat: () => 12.97, lng: () => 77.59 } },
              address_components: [{ long_name: "Karnataka", types: ["administrative_area_level_1"] }],
            }],
          };
        };
      },
    };
  }, async () => {
    await assert.rejects(geocodeGoogleAddress("Example", "test-key", "Tamil Nadu"), /within Tamil Nadu/);
  });
});
