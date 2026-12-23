/** Normalizes Zammad credentials and exposes its deliberately token-free session view. */
import { HttpConnectionInputError, normalizeHttpConnectionInput, requiredServiceToken } from "../../platform/network/connection-normalization.js";
import type { ZammadConnection, ZammadConnectionInput, ZammadPublicSession } from "../../contracts/zammad.js";

export function normalizeZammadConnection(input: ZammadConnectionInput): ZammadConnection {
  const apiToken = requiredServiceToken(input.apiToken, "Zammad");
  const group = requiredZammadText(input.group, "Zammad group");
  const customer = requiredZammadText(input.customer, "Zammad customer");
  const connection = normalizeHttpConnectionInput({ ...input, serviceName: "Zammad" });
  if (connection.protocol === "http" && !connection.allowLocalServiceHosts) {
    throw new HttpConnectionInputError("Zammad needs HTTPS. Plain HTTP is only possible on the rexp command line with --allow-local-service-hosts, for local lab targets");
  }
  return { ...connection, apiToken, group, customer };
}

export function publicZammadSession(connection: ZammadConnection | undefined): ZammadPublicSession {
  if (connection === undefined) return { configured: false, tokenConfigured: false };
  return {
    configured: true,
    baseUrl: connection.baseUrl,
    tokenConfigured: connection.apiToken.length > 0,
    group: connection.group,
    customer: connection.customer,
  };
}

function requiredZammadText(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) throw new HttpConnectionInputError(`${label} is required`);
  return normalized;
}
