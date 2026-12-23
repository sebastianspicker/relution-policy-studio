/** Builds the Relution workspace that a policy source describes. */
import type { MdmPolicySource } from "./mdm-types.js";
import { stableUuid } from "./mdm-generation-files.js";
import { createWorkspaceExportReport } from "../workspace/workspace-model.js";
import type { PolicyWorkspace } from "../workspace/types.js";

export function workspaceFor(source: MdmPolicySource, name: string): PolicyWorkspace {
  const policyUuid = stableUuid(`policy:${source.policy_id}`);
  const versionUuid = stableUuid(`version:${source.policy_id}`);
  const configurations = source.settings.map((setting) => ({
    uuid: stableUuid(`configuration:${source.policy_id}:${setting.configuration_type}`),
    createdBy: "reference-generator",
    creationDate: 0,
    modifiedBy: "reference-generator",
    modificationDate: 0,
    details: { uuid: stableUuid(`details:${source.policy_id}:${setting.configuration_type}`), enabled: true, type: setting.configuration_type, ...setting.values },
  })).sort((left, right) => String(left.details.type).localeCompare(String(right.details.type)));
  const policy = {
    uuid: policyUuid, createdBy: "reference-generator", creationDate: 0, modifiedBy: "reference-generator", modificationDate: 0,
    organizationUuid: null, name, description: `Reference-only ${source.model} ${source.purpose}; LAB assignment only`, platform: source.platform,
    payloadUuid: null, deletedBy: null, deletionDate: null,
    versions: [{ uuid: versionUuid, createdBy: "reference-generator", creationDate: 0, modifiedBy: "reference-generator", modificationDate: 0, version: 1, state: "PUBLISHED", name: "Version 1", description: null, publisher: null, publishDate: null, configurations }],
  };
  const report = createWorkspaceExportReport([{ uuid: policyUuid, name }]);
  return {
    metadata: { version: 1, type: "POLICY", serverVersion: "26.1.1", cipherSpecVersion: 1, digestSpecVersion: 1, archiveFormatVersion: 1, fileFormatVersion: 1 },
    report,
    policies: [{ path: `policies/policy_${policyUuid}.json`, document: policy }],
  };
}
