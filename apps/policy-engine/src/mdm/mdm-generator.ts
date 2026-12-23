/** Generates stable MDM import artifacts from the repository policy sources. */
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { MdmGeneratedFile, MdmGeneratedManifest, MdmPolicySource } from "./mdm-types.js";
import { generatedPolicyName, loadMdmPolicySources, loadMdmSourceManifest, validateMdm, verifyMdmSources } from "./mdm-validation.js";
import { loadTemplateBundle } from "../assurance/template-bundle.js";
import { validateWorkspace } from "../workspace/workspace-validation.js";
import { workspaceFor } from "./mdm-workspace.js";
import { generateEncryptedMdmArchives } from "./mdm-archive-generator.js";
import { generatedFile, sha256, sortJson, stableJson, writeStableText } from "./mdm-generation-files.js";
import { listFilesRecursively } from "../platform/filesystem/file-inventory.js";

const GENERATED_ROOT = "mdm/generated/rexp-studio";
const LAB_ROOT = `${GENERATED_ROOT}/LAB`;
const MANIFEST = `${GENERATED_ROOT}/manifest.json`;

interface LabOutputs {
  readonly files: ReadonlyArray<ReturnType<typeof generatedFile>>;
  readonly policies: Parameters<typeof generateEncryptedMdmArchives>[1];
  readonly manifest: MdmGeneratedManifest;
}

export function generateMdm(root = process.cwd()): MdmGeneratedManifest {
  const validation = validateMdm(root);
  const sourceIssues = verifyMdmSources(root);
  const errors = [...validation.issues.filter((issue) => issue.severity === "error"), ...sourceIssues];
  if (errors.length > 0) throw new Error(`MDM generation blocked:\n${errors.map((issue) => `- ${issue.path}: ${issue.message}`).join("\n")}`);
  // Everything is built and validated before the first file changes.
  const outputs = labOutputs(root);
  for (const { path, text } of outputs.files) writeStableText(resolve(root, path), text);
  writeStableText(resolve(root, MANIFEST), stableJson(outputs.manifest));
  // Nothing is deleted here: what an earlier run or somebody else left in the folder is only named.
  const others = unexpectedOutputs(root, outputs.manifest);
  if (others.length > 0) console.warn(`${LAB_ROOT} also holds files that this run did not write; delete them if they are not needed: ${others.join(", ")}`);
  generateEncryptedMdmArchives(root, outputs.policies);
  return outputs.manifest;
}

function labOutputs(root: string): LabOutputs {
  const files: ReturnType<typeof generatedFile>[] = [];
  const policies: { policyId: string; workspace: ReturnType<typeof workspaceFor> }[] = [];
  const artifacts: MdmGeneratedManifest["artifacts"] = [];
  const manualValues = new Set<string>();
  const templateBundle = loadTemplateBundle(resolve(root, "data/relution-26.1.1/template-bundle.json"));
  const sources = loadMdmPolicySources(root).filter(({ source }) => source.status === "active");
  for (const { path: sourcePath, source } of sources.sort((left, right) => left.source.policy_id.localeCompare(right.source.policy_id))) {
    for (const placeholder of source.environment_placeholders) manualValues.add(placeholder);
    const name = generatedPolicyName(source);
    files.push(generatedFile(`${LAB_ROOT}/${name}.ruleset.json`, rulesetFor(source, name), "ruleset"));
    const workspacePath = `${LAB_ROOT}/workspaces/${name}`;
    const workspace = workspaceFor(source, name);
    policies.push({ policyId: source.policy_id, workspace });
    files.push(generatedFile(`${workspacePath}/metadata.json`, workspace.metadata, "workspace"));
    files.push(generatedFile(`${workspacePath}/report.json`, workspace.report, "workspace"));
    for (const policy of workspace.policies) files.push(generatedFile(`${workspacePath}/${policy.path}`, policy.document, "workspace"));
    const workspaceValidation = validateWorkspace(workspace, templateBundle);
    if (!workspaceValidation.ok) throw new Error(`Generated workspace ${name} violates the Relution 26.1.1 schema: ${JSON.stringify(workspaceValidation.errors)}`);
    artifacts.push({
      policy_id: source.policy_id,
      source_path: sourcePath,
      ruleset_path: `${LAB_ROOT}/${name}.ruleset.json`,
      workspace_path: workspacePath,
      prerequisites: [...source.dependencies].sort(),
      required_manual_values: [...source.environment_placeholders].sort(),
      expected_create_update_behavior: "create-or-explicit-update-after-human-diff",
      rollback_reference: "mdm/runbooks/operations.md#backup-recovery-and-rollback",
      syntax_validated: true,
      schema_validated: true,
      roundtrip_imported_in_lab: false,
      applied_to_test_device: false,
      rollback_tested: false,
      production_approved: false,
    });
  }
  const sourceHashRows: Array<[string, string]> = loadMdmSourceManifest(root).sources.map((source) => [source.id, source.sha256!]);
  sourceHashRows.sort(([left], [right]) => left.localeCompare(right));
  const sourceHashes = Object.fromEntries(sourceHashRows);
  const manifest: MdmGeneratedManifest = {
    schema_version: 1,
    relution_version: "26.1.1",
    generated_ring: "LAB",
    status: "REFERENCE_VALIDATED",
    production_ready: false,
    source_hashes: sourceHashes,
    output_hashes: files.sort((left, right) => left.path.localeCompare(right.path)).map(({ path, sha256: digest, kind }): MdmGeneratedFile => ({ path, sha256: digest, kind })),
    artifacts,
    import_behavior: "create-or-explicit-update-after-human-diff",
    required_manual_values: [...manualValues].sort(),
    archive_generation: {
      runtime_key_env: "RELUTION_REXP_KEY",
      output_lane: "private/mdm-archives/LAB",
      deterministic_manifest_excludes_encrypted_archive_hashes: true,
    },
    validation: {
      syntax_validated: true,
      schema_validated: true,
      roundtrip_imported_in_lab: false,
      applied_to_test_device: false,
      rollback_tested: false,
      production_approved: false,
    },
  };
  const manifestSchema = JSON.parse(readFileSync(resolve(root, "mdm/schemas/mdm-generated-manifest.schema.json"), "utf8")) as Record<string, unknown>;
  const validateManifest = new Ajv2020({ allErrors: true, strict: false }).compile(manifestSchema);
  if (!validateManifest(manifest)) throw new Error(`Generated manifest violates its schema: ${JSON.stringify(validateManifest.errors)}`);
  return { files, policies, manifest };
}

export function readGeneratedManifest(root = process.cwd()): MdmGeneratedManifest {
  return JSON.parse(readFileSync(resolve(root, MANIFEST), "utf8")) as MdmGeneratedManifest;
}

interface MdmDiffReport {
  readonly ok: boolean;
  /** Listed in the manifest, but not on disk. */
  readonly missing: string[];
  /** On disk with other content than the manifest says. */
  readonly changed: string[];
  readonly unexpected: string[];
  /** What the current sources would generate differently from the manifest. */
  readonly outdated: string[];
}

export function diffMdm(root = process.cwd()): MdmDiffReport {
  const manifest = readGeneratedManifest(root);
  const missing: string[] = [];
  const changed: string[] = [];
  for (const output of manifest.output_hashes) {
    const path = resolve(root, output.path);
    try {
      if (sha256(readFileSync(path)) !== output.sha256) changed.push(output.path);
    } catch {
      missing.push(output.path);
    }
  }
  const unexpected = unexpectedOutputs(root, manifest);
  const outdated = outdatedOutputs(root, manifest);
  return { ok: [missing, changed, unexpected, outdated].every((paths) => paths.length === 0), missing, changed, unexpected, outdated };
}

function unexpectedOutputs(root: string, manifest: MdmGeneratedManifest): string[] {
  const expected = new Set(manifest.output_hashes.map((output) => output.path));
  return listFilesRecursively(resolve(root, LAB_ROOT)).map((path) => relative(root, path)).filter((path) => !expected.has(path));
}

function outdatedOutputs(root: string, manifest: MdmGeneratedManifest): string[] {
  const errors = validateMdm(root).issues.filter((issue) => issue.severity === "error");
  if (errors.length > 0) throw new Error(`The MDM sources are not valid, so they cannot be compared:\n${errors.map((issue) => `- ${issue.path}: ${issue.message}`).join("\n")}`);
  const { manifest: fresh } = labOutputs(root);
  const now = new Map(fresh.output_hashes.map((output) => [output.path, output.sha256]));
  const then = new Map(manifest.output_hashes.map((output) => [output.path, output.sha256]));
  const paths = [...new Set([...now.keys(), ...then.keys()])].filter((path) => now.get(path) !== then.get(path)).sort();
  return paths.length === 0 && stableJson(fresh) !== stableJson(manifest) ? [MANIFEST] : paths;
}

function rulesetFor(source: MdmPolicySource, name: string): unknown {
  return {
    schema_version: 1,
    policy_id: source.policy_id,
    generated_name: name,
    platform: source.platform,
    enrollment_model: source.enrollment_model,
    ring: "LAB",
    layer: source.layer,
    controls: [...source.controls].sort(),
    dependencies: [...source.dependencies].sort(),
    configurations: source.settings.map((setting) => ({
      type: setting.configuration_type,
      control_ids: [...setting.control_ids].sort(),
      values: sortJson({ enabled: true, type: setting.configuration_type, ...setting.values }),
    })).sort((left, right) => left.type.localeCompare(right.type)),
    production_ready: false,
  };
}
