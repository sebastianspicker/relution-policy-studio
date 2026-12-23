/** Renders Apple compatibility settings with their platform constraints and descriptions. */
import type { JSX } from "react";
import {
  appleCompatHiddenContent,
  extractAppleCompatPayloadBodyJson,
  extractAppleCompatValues,
  hiddenContentMessage,
  updateAppleCompatDetails,
  updateAppleCompatDetailsFromPayloadBodyJson,
  type AppleCompatField,
  type AppleCompatSetting,
} from "../../../../../src/browser/apple.js";
import type { JsonRecord } from "../../../shared/editor-contracts.js";
import { AppleCompatObjectListInput } from "./apple-compat-field-collections.js";
import { appleCompatControl, AppleFieldControl, applyAppleEdit } from "./apple-field-control.js";
import { InfoButton } from "./InfoButton.js";
import { PayloadJsonEditor } from "./PayloadJsonEditor.js";

type AppleCompatFieldsProps = {
  setting: AppleCompatSetting;
  details: JsonRecord;
  onChange: (details: JsonRecord) => void;
  onError: (message: string) => void;
};

type AppleCompatFieldInputProps = {
  field: AppleCompatField;
  value: unknown;
  onChange: (value: unknown) => void;
};

export function AppleCompatFields(props: AppleCompatFieldsProps): JSX.Element {
  const values = extractAppleCompatValues(props.details, props.setting);
  const hiddenContent = appleCompatHiddenContent(props.details, props.setting);
  const settingFacts = [
    `Apple payload type: ${props.setting.payloadType}`,
    `Jamf feature: ${props.setting.jamfFeature}`,
    `Platforms: ${props.setting.platforms.join(", ")}`,
    `Sources: ${props.setting.sourceUrls.join(", ")}`,
  ];
  const change = (next: () => JsonRecord): boolean => applyAppleEdit(props, next);
  return (
    <div className="field-grid">
      <p className="warning">
        {props.setting.label} is marked with * because Relution 26.1.1 exposes it through APPLE_MOBILECONFIG instead of a dedicated harvested GUI configuration.
        <InfoButton label={props.setting.label} description={props.setting.description} facts={settingFacts} />
      </p>
      <PayloadJsonEditor
        payloadJson={extractAppleCompatPayloadBodyJson(props.details, props.setting)}
        onError={props.onError}
        onApply={(payloadBodyJson) => change(() => updateAppleCompatDetailsFromPayloadBodyJson(props.details, props.setting.id, payloadBodyJson))}
      />
      {hiddenContent !== undefined
        ? <p className="warning">{hiddenContentMessage(hiddenContent)}</p>
        : props.setting.fields.filter((field) => field.id !== "payloadKeysJson").map((field) => (
          <AppleCompatFieldInput key={field.id} field={field} value={values[field.id]} onChange={(value) => change(() => updateAppleCompatDetails(props.details, props.setting.id, { [field.id]: value }))} />
        ))}
    </div>
  );
}

function AppleCompatFieldInput(props: AppleCompatFieldInputProps): JSX.Element {
  if (props.field.kind === "object-list") {
    return <AppleCompatObjectListInput field={props.field} value={props.value} onChange={props.onChange} />;
  }
  return <AppleFieldControl field={appleCompatControl(props.field)} value={props.value} onChange={props.onChange} />;
}
