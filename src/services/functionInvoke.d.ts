export interface InvokeRetryOptions {
  attempts?: number;
  retryDelayMs?: number;
  wait?: (milliseconds: number) => Promise<unknown>;
}

export function invokeWithNetworkRetry<T>(
  invoke: () => Promise<T>,
  options?: InvokeRetryOptions,
): Promise<T>;
