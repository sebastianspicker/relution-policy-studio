/** Decodes service JSON without accepting replacement characters for malformed UTF-8. */
import { decodeStrictUtf8 } from "../serialization/strict-utf8.js";

/** The service answered with success, but not with what was asked for. The label starts with the name of the service. */
export class UnreadableServiceAnswerError extends Error {
  constructor(readonly label: string, problem: string) {
    super(`${label} ${problem}`);
    this.name = "UnreadableServiceAnswerError";
  }

  /** For the screen, in fixed words. */
  get explanation(): string {
    return `${this.label.split(" ")[0]!} gave an answer that could not be read. Check the host and the base path; a login or proxy page may have answered in its place.`;
  }
}

export async function strictResponseJson(response: Response, label: string): Promise<unknown> {
  try {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return JSON.parse(decodeStrictUtf8(bytes, "response")) as unknown;
  } catch {
    throw new UnreadableServiceAnswerError(label, "returned invalid JSON");
  }
}
