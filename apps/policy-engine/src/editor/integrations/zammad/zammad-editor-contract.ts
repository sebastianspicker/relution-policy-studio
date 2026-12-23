/** Declares the mutable Zammad state owned by the editor server runtime. */
import type { ZammadConnection } from "../../../contracts/zammad.js";
import type { ZammadTicketOperations } from "../../../integrations/zammad/zammad-ticket-operations.js";

export interface ZammadEditorRuntime {
  connection?: ZammadConnection;
  /** One store per record directory: the data directory of the studio, or the workspace of `rexp serve`. */
  ticketOperations?: Map<string, ZammadTicketOperations>;
}
