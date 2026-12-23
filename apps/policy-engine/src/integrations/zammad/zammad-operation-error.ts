/** Defines transport-neutral failures for durable Zammad ticket operations. */
import type { ZammadOperationErrorContext } from "../../contracts/zammad.js";

export class ZammadOperationError extends Error {
  readonly context: ZammadOperationErrorContext;

  constructor(context: ZammadOperationErrorContext, message: string) {
    super(message);
    this.name = "ZammadOperationError";
    this.context = context;
  }
}

export function isZammadOperationError(error: unknown): error is ZammadOperationError {
  return error instanceof ZammadOperationError;
}

/** A second try found no ticket. That proves nothing: the first request may still arrive, so nothing is sent. */
export function uncertainZammadOperationOutcome(operationId: string): ZammadOperationError {
  return new ZammadOperationError(
    { kind: "uncertain-outcome", operationId },
    `The outcome is uncertain: this draft was sent before without an answer, and Zammad has no ticket for it so far. It is not sent twice. Search Zammad for ${operationId}. If no ticket appears, change the title or text of the draft: a changed draft counts as a new ticket.`,
  );
}

/** The request never left this computer, so its record is gone and the next try sends the ticket. */
export function unsentZammadTicket(operationId: string, reason: string, cause: unknown): ZammadOperationError {
  const error = new ZammadOperationError({ kind: "not-sent", operationId }, `${reason} The ticket was not sent; you can try again.`);
  error.cause = cause;
  return error;
}

/** The first try ended without a clear answer, so its record stays and a second try only searches. */
export function unconfirmedZammadTicket(operationId: string, reason: string, cause: unknown): ZammadOperationError {
  const error = new ZammadOperationError(
    { kind: "unconfirmed", operationId },
    `${reason} The ticket may or may not exist. Trying again searches Zammad for it and does not create a second one. Operation: ${operationId}.`,
  );
  error.cause = cause;
  return error;
}

export function zammadOperationStoreCapacityError(message: string): ZammadOperationError {
  return new ZammadOperationError({ kind: "store-capacity" }, message);
}

export function zammadOperationStoreBusyError(): ZammadOperationError {
  return new ZammadOperationError(
    { kind: "store-busy" },
    "Zammad operation store is busy; retry after the other editor finishes. If no editor is running, remove the stale .capacity.lock directory only after confirming ticket creation has stopped.",
  );
}
