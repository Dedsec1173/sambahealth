import { strict as assert } from "node:assert";
import { test } from "node:test";

import { normalizeCompanionActions } from "./companion.mjs";

test("older \"See pharmacies\" chips open the pharmacy picker on read", () => {
  const actions = normalizeCompanionActions([
    { type: "refill", label: "Voir les pharmacies", route: "/medications" },
    { type: "refill", label: "See pharmacies", route: "/medications" },
    { type: "refill", label: "Amlodipine 5 mg · Ndop", route: "/medications" },
    { type: "lab_booking", label: "Lab", route: "/labs" },
  ]);
  assert.equal(actions[0].route, "/pharmacy-picker");
  assert.equal(actions[1].route, "/pharmacy-picker");
  assert.equal(actions[2].route, "/medications");
  assert.equal(actions[3].route, "/labs");
  assert.deepEqual(normalizeCompanionActions(undefined), []);
});
