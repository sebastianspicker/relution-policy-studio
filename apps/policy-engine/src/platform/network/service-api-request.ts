/** Shares the validated request envelope used by external service API clients. */
import type { NormalizedConnectionBase } from "./connection-normalization.js";
import { BLOCKED_ADDRESS_CODE } from "./outbound-host-classification.js";
import {
  fetchHttpServiceUrl,
  httpServiceRequestUrl,
  REDIRECT_CODE,
  type HttpServiceTransportOptions,
} from "./http-service-transport.js";
import { isRequestUnsent } from "./http-service-unsent.js";

export interface ServiceApiRequestOptions {
  connection: NormalizedConnectionBase;
  serviceName: string;
  path: string;
  init: RequestInit;
  transportOptions: HttpServiceTransportOptions;
  serviceHeaders: Record<string, string>;
  query?: URLSearchParams;
}

/** The service answered with a non-2xx HTTP status; `status` tells callers whether the request was processed. */
export class ServiceApiStatusError extends Error {
  constructor(readonly serviceName: string, readonly status: number, statusText: string) {
    super(`${serviceName} API request failed: ${String(status)} ${statusText}`);
    this.name = "ServiceApiStatusError";
  }
}

/** The request ended without an HTTP answer. The message and cause may quote remote or secret text: for the host log only. */
export class ServiceApiNetworkError extends Error {
  /** False only when it is certain that nothing reached the service. */
  readonly mayHaveArrived: boolean;

  constructor(readonly serviceName: string, cause: unknown) {
    super(`${serviceName} API request failed before an HTTP response: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = `${serviceName}NetworkError`;
    this.mayHaveArrived = !isRequestUnsent(cause);
  }
}

const FAILURE_BY_CODE: Readonly<Record<string, string>> = {
  ECONNREFUSED: "refused the connection. Check the host, the port and whether the service runs",
  ECONNRESET: "closed the connection without an answer",
  EPIPE: "closed the connection without an answer",
  ETIMEDOUT: "did not answer in time",
  ENOTFOUND: "could not be found: its host name does not resolve on this network",
  EHOSTUNREACH: "cannot be reached from this network",
  ENETUNREACH: "cannot be reached from this network",
  [BLOCKED_ADDRESS_CODE]: "resolves to a private or local address, which is not contacted",
  [REDIRECT_CODE]: "answered with a redirect, which is not followed. Check the host and the base path",
};

/** Explains a failed service request on screen, in fixed words: remote text and raw messages stay in the host log. */
export function serviceFailureMessage(error: ServiceApiStatusError | ServiceApiNetworkError): string {
  if (error instanceof ServiceApiStatusError) {
    const hint = error.status === 401 || error.status === 403 ? ". Check the API token and its permissions"
      : error.status === 404 ? ". Check the host and the base path" : "";
    return `${error.serviceName} answered ${String(error.status)}${hint}.`;
  }
  const code = errorCode(error);
  const reason = code === undefined ? undefined : FAILURE_BY_CODE[code]
    ?? (/CERT|SIGNATURE|SSL|TLS/u.test(code) ? "could not be trusted: its TLS certificate was not accepted" : undefined);
  return `${error.serviceName} ${reason ?? "could not be reached; see the host log"}.`;
}

function errorCode(error: unknown): string | undefined {
  for (let current = error, depth = 0; current instanceof Error && depth < 8; current = current.cause, depth += 1) {
    if ("code" in current && typeof current.code === "string") return current.code;
  }
  return undefined;
}

/**
 * Builds a request inside the configured service root, uses the pinned transport,
 * and keeps failed responses free of remote response bodies.
 */
export async function fetchServiceApi(options: ServiceApiRequestOptions): Promise<Response> {
  const { connection, serviceName, path, init, transportOptions, serviceHeaders, query } = options;
  const url = httpServiceRequestUrl(connection, path, serviceName);
  if (query !== undefined) url.search = query.toString();
  let response: Response;
  try {
    response = await fetchHttpServiceUrl(connection, url, {
      ...init,
      headers: serviceRequestHeaders(init.headers, serviceHeaders),
    }, serviceName, transportOptions);
  } catch (error) {
    throw new ServiceApiNetworkError(serviceName, error);
  }
  if (!response.ok) {
    throw new ServiceApiStatusError(serviceName, response.status, response.statusText);
  }
  return response;
}

function serviceRequestHeaders(headers: HeadersInit | undefined, serviceHeaders: Record<string, string>): Record<string, string> {
  const merged = Object.fromEntries(new Headers(headers).entries());
  for (const [name, value] of Object.entries(serviceHeaders)) {
    for (const existingName of Object.keys(merged)) {
      if (existingName.toLowerCase() === name.toLowerCase()) delete merged[existingName];
    }
    merged[name] = value;
  }
  return merged;
}
