/** Exposes Apple compatibility value conversion without coupling consumers to its internals. */
export {
  appleCompatHiddenContent,
  createAppleCompatConfiguration,
  extractAppleCompatPayloadBodyJson,
  extractAppleCompatValues,
  storedCompatValues,
  updateAppleCompatDetails,
  updateAppleCompatDetailsFromPayloadBodyJson,
} from "./apple-compat-payload-body.js";
export {
  appleCompatSettingsForPlatform,
  findAppleCompatSetting,
  findAppleCompatSettingForDetails,
} from "./apple-compat-setting-lookup.js";
