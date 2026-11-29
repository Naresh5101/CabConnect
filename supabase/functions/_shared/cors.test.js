import assert from "node:assert/strict";
import test from "node:test";
import { corsHeadersForOrigin, isAllowedOrigin } from "./cors.js";

test("allows local Vite origins and configured production origins", () => {
  assert.equal(isAllowedOrigin("http://127.0.0.1:5173"), true);
  assert.equal(isAllowedOrigin("http://localhost:5174"), true);
  assert.equal(isAllowedOrigin("https://cabconnect.example", "https://cabconnect.example, https://preview.example"), true);
});

test("sets the requesting origin for approved CORS requests and rejects unknown origins", () => {
  assert.equal(corsHeadersForOrigin("http://127.0.0.1:5173")["Access-Control-Allow-Origin"], "http://127.0.0.1:5173");
  assert.equal(corsHeadersForOrigin("https://unapproved.example", "https://cabconnect.example")["Access-Control-Allow-Origin"], undefined);
  assert.equal(isAllowedOrigin("https://unapproved.example", "https://cabconnect.example"), false);
});

test("allows dynamically selected Vite ports only on local loopback", () => {
  assert.equal(isAllowedOrigin("http://127.0.0.1:5177"), true);
  assert.equal(isAllowedOrigin("http://localhost:4173"), true);
  assert.equal(isAllowedOrigin("http://192.168.1.20:5177"), false);
  assert.equal(isAllowedOrigin("https://127.0.0.1:5177"), false);
  assert.equal(isAllowedOrigin("http://localhost:5177/path"), false);
});
