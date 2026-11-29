import assert from "node:assert/strict";
import test from "node:test";
import { invokeWithNetworkRetry } from "./functionInvoke.js";

test("retries a transient function fetch failure once and returns the successful response", async () => {
  let calls = 0;
  const result = await invokeWithNetworkRetry(async () => {
    calls += 1;
    return calls === 1 ? { data: null, error: { name: "FunctionsFetchError" } } : { data: { request_id: "saved" }, error: null };
  }, { wait: async () => {} });
  assert.equal(calls, 2);
  assert.equal(result.data.request_id, "saved");
});

test("does not retry a server validation or rate-limit response", async () => {
  let calls = 0;
  const result = await invokeWithNetworkRetry(async () => {
    calls += 1;
    return { data: null, error: { name: "FunctionsRelayError", context: { status: 400 } } };
  }, { wait: async () => {} });
  assert.equal(calls, 1);
  assert.equal(result.error.context.status, 400);
});

test("returns the final transport error after the retry is exhausted", async () => {
  let calls = 0;
  const result = await invokeWithNetworkRetry(async () => {
    calls += 1;
    return { data: null, error: { name: "FunctionsFetchError" } };
  }, { wait: async () => {} });
  assert.equal(calls, 2);
  assert.equal(result.error.name, "FunctionsFetchError");
});

test("retries a thrown network transport error but does not retry unrelated exceptions", async () => {
  let calls = 0;
  const success = await invokeWithNetworkRetry(async () => {
    calls += 1;
    if (calls === 1) throw Object.assign(new Error("offline"), { name: "FunctionsFetchError" });
    return { data: { request_id: "saved" }, error: null };
  }, { wait: async () => {} });
  assert.equal(success.data.request_id, "saved");

  let unexpectedCalls = 0;
  await assert.rejects(() => invokeWithNetworkRetry(async () => {
    unexpectedCalls += 1;
    throw new Error("programming error");
  }, { wait: async () => {} }), /programming error/);
  assert.equal(unexpectedCalls, 1);
});
