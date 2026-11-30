// One-time scrub of plaintext API keys persisted by older builds.
// usageHistory.apiKey and usageDaily.data.byApiKey stored the raw key; both are
// included in DB backups/exports, so replace them with the masked form.
import { scrubUsageKeys } from "../helpers/scrubUsageKeys.js";

const migration = {
  version: 2,
  name: "scrub-api-keys",
  up(db) {
    scrubUsageKeys(db);
  },
};

export default migration;
