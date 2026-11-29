import assert from "node:assert/strict";
import test from "node:test";
import { fetchWithNetworkRetry } from "./networkFetch.js";

test("retries a dropped map-service connection and returns the response", async () => {
  let attempts = 0;
  const response = await fetchWithNetworkRetry(async () => {
    attempts += 1;
    if (attempts === 1) throw new TypeError("Failed to fetch");
    return { ok: true };
  }, "https://maps.example/route", undefined, { pause: async () => {} });
  assert.equal(attempts, 2);
  assert.equal(response.ok, true);
});

test("replaces repeated raw fetch errors with a customer-friendly fallback", async () => {
  let attempts = 0;
  await assert.rejects(fetchWithNetworkRetry(async () => {
    attempts += 1;
    throw new TypeError("Failed to fetch");
  }, "https://maps.example/route", undefined, { pause: async () => {} }), /retry or request a manual quotation/i);
  assert.equal(attempts, 2);
});
