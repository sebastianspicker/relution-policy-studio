/** Remembers which failures happened before any byte of a request left this computer. */
const unsent = new WeakSet<object>();

export function markRequestUnsent(error: unknown): unknown {
  if (typeof error === "object" && error !== null) unsent.add(error);
  return error;
}

/** True only when it is certain; a failure that nobody marked may have reached the service. */
export function isRequestUnsent(error: unknown): boolean {
  return typeof error === "object" && error !== null && unsent.has(error);
}
