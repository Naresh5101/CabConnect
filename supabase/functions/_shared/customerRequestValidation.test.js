import assert from "node:assert/strict";
import test from "node:test";
import { isValidTempleTourRequest } from "./customerRequestValidation.js";

const validTempleRequest = {
  start: "Chennai, Tamil Nadu",
  travelDate: "2026-12-10",
  days: 2,
  travellers: 4,
  vehicle: { id: "dzire", label: "Sedan", passengers: 4 },
  temples: [{ id: "palani", name: "Palani Murugan Temple" }],
};

test("accepts a Temple Tours manual quote without route coordinates or a fare estimate", () => {
  assert.equal(isValidTempleTourRequest(validTempleRequest), true);
});

test("accepts a Tempo Traveller selection and legacy string vehicle values", () => {
  assert.equal(isValidTempleTourRequest({
    ...validTempleRequest,
    travellers: 12,
    vehicle: { id: "tempo-traveller", label: "Tempo Traveller", passengers: 12 },
  }), true);
  assert.equal(isValidTempleTourRequest({ ...validTempleRequest, vehicle: "Sedan" }), true);
});

test("rejects missing, malformed, or over-capacity Temple Tours details", () => {
  assert.equal(isValidTempleTourRequest({ ...validTempleRequest, temples: [] }), false);
  assert.equal(isValidTempleTourRequest({ ...validTempleRequest, temples: [{ name: "  " }] }), false);
  assert.equal(isValidTempleTourRequest({ ...validTempleRequest, vehicle: { id: "dzire", passengers: 4 } }), false);
  assert.equal(isValidTempleTourRequest({ ...validTempleRequest, travellers: 5 }), false);
  assert.equal(isValidTempleTourRequest({ ...validTempleRequest, days: 0 }), false);
  assert.equal(isValidTempleTourRequest({ ...validTempleRequest, start: "" }), false);
  assert.equal(isValidTempleTourRequest(null), false);
});
