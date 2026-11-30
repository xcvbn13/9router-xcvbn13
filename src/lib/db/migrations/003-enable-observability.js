// Observability is on by default from this version. Older builds seeded
// enableObservability:false into settings, which hides the whole Usage → Details
// tab even after the default changed — mergeWithDefaults keeps stored values.
// Flip it once here; users can still turn it off again from Profile.
import { parseJson, stringifyJson } from "../helpers/jsonCol.js";

const migration = {
  version: 3,
  name: "enable-observability",
  up(db) {
    const row = db.get(`SELECT data FROM settings WHERE id = 1`);
    if (!row) return;
    const settings = parseJson(row.data, {});
    if (settings.enableObservability === true) return;
    settings.enableObservability = true;
    db.run(`UPDATE settings SET data = ? WHERE id = 1`, [stringifyJson(settings)]);
  },
};

export default migration;
