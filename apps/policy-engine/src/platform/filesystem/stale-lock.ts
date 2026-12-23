/** Lets one process at a time replace a lock whose owner is gone. */
import { randomUUID } from "node:crypto";
import { unlinkSync } from "node:fs";
import { writePrivateFileAtomic } from "./atomic-private-file.js";
import { readBoundedRegularFileNoFollow } from "./bounded-file-read.js";
import { hasErrorCode } from "./error-code.js";
import { isMissingPathError, isProcessAlive } from "./filesystem.js";

/**
 * Two processes can read the same dead owner. Without this, the slower one would delete the lock the faster one has
 * just taken. `reclaim` runs only while `<lock>.takeover` is held, and must read the owner again. Returns false when
 * another process is at it; the caller then treats the lock as busy.
 */
export function withStaleLockTakeover(lock: string, reclaim: () => boolean): boolean {
  const takeover = `${lock}.takeover`;
  const contents = Buffer.from(`${JSON.stringify({ pid: process.pid, token: randomUUID() })}\n`, "utf8");
  try {
    writePrivateFileAtomic(takeover, contents, { force: false, label: "Lock takeover marker" });
  } catch (error) {
    if (!hasErrorCode(error, "EEXIST")) throw error;
    // A crash in the middle of a takeover leaves the marker; the next attempt finds it gone.
    const pid = markerOwner(takeover);
    if (pid !== undefined && !isProcessAlive(pid)) removeIfPresent(takeover);
    return false;
  }
  try {
    return reclaim();
  } finally {
    removeIfPresent(takeover);
  }
}

function markerOwner(path: string): number | undefined {
  try {
    const { pid } = JSON.parse(readBoundedRegularFileNoFollow(path, { label: "Lock takeover marker", maxBytes: 1024 }).toString("utf8")) as { pid?: unknown };
    return typeof pid === "number" && Number.isSafeInteger(pid) && pid > 0 ? pid : undefined;
  } catch {
    return undefined;
  }
}

function removeIfPresent(path: string): void {
  try {
    unlinkSync(path);
  } catch (error) {
    if (!isMissingPathError(error)) throw error;
  }
}
