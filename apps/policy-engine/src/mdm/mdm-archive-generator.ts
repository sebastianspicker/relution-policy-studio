/** Publishes optional encrypted MDM archives under the shared creation-key policy. */
import { existsSync, readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import type { PolicyWorkspace } from "../workspace/types.js";
import { packWorkspace } from "../archive/rexp-packing.js";
import { verifyRexp } from "../archive/rexp-inspection.js";
import { assertNewArchiveKey } from "../archive/rexp-key-policy.js";

export function generateEncryptedMdmArchives(
  root: string,
  policies: ReadonlyArray<{ readonly policyId: string; readonly workspace: PolicyWorkspace }>,
): void {
  const key = process.env.RELUTION_REXP_KEY;
  if (key === undefined || key.length === 0) return;
  assertNewArchiveKey(key);
  const archiveRoot = resolve(root, "private/mdm-archives/LAB");
  for (const { policyId, workspace } of policies) {
    const output = resolve(archiveRoot, `${policyId}.rexp`);
    // Packed from memory: the folder on disk can hold files of an earlier run.
    packWorkspace(workspace, output, key, { force: true });
    if (!verifyRexp(output, key).ok) {
      throw new Error(`Generated archive failed verification: ${relative(root, output)}`);
    }
  }
  const current = new Set(policies.map(({ policyId }) => `${policyId}.rexp`));
  const others = existsSync(archiveRoot) ? readdirSync(archiveRoot).filter((name) => !current.has(name)) : [];
  if (others.length > 0) console.warn(`${relative(root, archiveRoot)} also holds files that this run did not write; delete them if they are not needed: ${others.join(", ")}`);
}
