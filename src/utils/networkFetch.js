const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Retry one dropped public map-service connection; surface a useful fallback message if it stays offline. */
export async function fetchWithNetworkRetry(fetchImpl, input, options, { attempts = 2, retryDelayMs = 350, pause = wait } = {}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fetchImpl(input, options);
    } catch (error) {
      if (attempt === attempts - 1) {
        throw new Error("The map service could not be reached. Please retry or request a manual quotation.", { cause: error });
      }
      await pause(retryDelayMs);
    }
  }
  throw new Error("The map service could not be reached. Please retry or request a manual quotation.");
}
