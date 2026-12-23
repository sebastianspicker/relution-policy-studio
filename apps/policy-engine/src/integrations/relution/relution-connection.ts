// Normalizes Relution connection inputs and exposes redacted public session state.
import { HttpConnectionInputError, normalizeHttpConnectionInput, requiredServiceToken } from "../../platform/network/connection-normalization.js";
import type { RelutionConnection, RelutionConnectionInput, RelutionPublicSession } from "./relution-api-types.js";

export function normalizeRelutionConnection(input: RelutionConnectionInput): RelutionConnection {
  const apiToken = requiredServiceToken(input.apiToken, "Relution");
  const connection = normalizeHttpConnectionInput({ ...input, serviceName: "Relution" });
  if (connection.protocol === "http" && !connection.allowLocalServiceHosts) {
    throw new HttpConnectionInputError("Relution needs HTTPS. Plain HTTP is only possible on the rexp command line with --allow-local-service-hosts, for local lab targets");
  }
  return {
    ...connection,
    apiToken,
    mode: "read-only",
  };
}

export function publicRelutionSession(connection: RelutionConnection | undefined): RelutionPublicSession {
  if (connection === undefined) {
    return { configured: false, tokenConfigured: false, mode: "read-only" };
  }
  return { configured: true, baseUrl: connection.baseUrl, tokenConfigured: connection.apiToken.length > 0, mode: "read-only" };
}
