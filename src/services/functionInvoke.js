const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Retry only transport failures; server validation and rate-limit responses are returned unchanged. */
export async function invokeWithNetworkRetry(invoke, { attempts = 2, retryDelayMs = 350, wait = delay } = {}) {
  let result;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      result = await invoke();
    } catch (error) {
      if (error?.name !== "FunctionsFetchError" || attempt === attempts - 1) throw error;
      await wait(retryDelayMs);
      continue;
    }

    if (result?.error?.name !== "FunctionsFetchError" || attempt === attempts - 1) return result;
    await wait(retryDelayMs);
  }
  return result;
}
