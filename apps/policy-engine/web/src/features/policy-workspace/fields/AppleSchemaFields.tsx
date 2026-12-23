/** Renders Apple schema profile controls from catalog metadata and current payload values. */
import type { JSX } from "react";
import {
  extractAppleSchemaPayloadBodyJson,
  extractAppleSchemaValues,
  updateAppleSchemaProfileDetails,
  updateAppleSchemaProfileDetailsFromPayloadBodyJson,
  type AppleSchemaEntry,
} from "../../../../../src/browser/apple.js";
import type { JsonRecord } from "../../../shared/editor-contracts.js";
import { appleSchemaControl, AppleFieldControl, applyAppleEdit } from "./apple-field-control.js";
import { InfoButton } from "./InfoButton.js";
import { PayloadJsonEditor } from "./PayloadJsonEditor.js";

export function AppleSchemaFields(props: {
  entry: AppleSchemaEntry;
  details: JsonRecord;
  onChange: (details: JsonRecord) => void;
  onError: (message: string) => void;
}): JSX.Element {
  const { entry, details } = props;
  const values = extractAppleSchemaValues(details, entry);
  const change = (next: () => JsonRecord): boolean => applyAppleEdit(props, next);
  return (
    <div className="field-grid">
      <p className="warning">
        Generated from Apple's pinned device-management schema. Saved through Relution APPLE_MOBILECONFIG; DDM is handled in the sidecar.
        <InfoButton label={entry.title} description={entry.description} facts={appleSchemaEntryFacts(entry)} source="Apple device-management schema" />
      </p>
      {entry.availability.deprecated ? <p className="warning">This Apple payload is deprecated in the pinned schema.</p> : null}
      <PayloadJsonEditor
        payloadJson={extractAppleSchemaPayloadBodyJson(details, entry)}
        onError={props.onError}
        onApply={(payloadBodyJson) => change(() => updateAppleSchemaProfileDetailsFromPayloadBodyJson(details, entry, payloadBodyJson))}
      />
      {entry.fields.map((field) => (
        <AppleFieldControl
          key={field.path}
          field={appleSchemaControl(field)}
          value={values[field.path]}
          onChange={(value) => (value !== undefined || !field.required) && change(() => updateAppleSchemaProfileDetails(details, entry, { [field.path]: value }))}
        />
      ))}
    </div>
  );
}

function appleSchemaEntryFacts(entry: AppleSchemaEntry): string[] {
  return [
    `Identifier: ${entry.identifier}`,
    `Schema source: ${entry.sourcePath}`,
    `Platforms: ${entry.availability.platforms.join(", ")}`,
    `Allow multiple: ${String(entry.availability.allowMultiple)}`,
    `Requires MDM: ${String(entry.availability.requiresMdm)}`,
  ];
}
