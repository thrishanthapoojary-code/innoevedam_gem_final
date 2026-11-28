import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const rules = fs.readFileSync("firestore.rules", "utf8");
const blueprint = JSON.parse(fs.readFileSync("firebase-blueprint.json", "utf8"));

test("firestore.rules starts with rules_version = 2 and default-deny catch-all", () => {
  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test("every collection in firebase-blueprint.json has an explicit match block", () => {
  for (const path of Object.keys(blueprint.firestore)) {
    const collectionName = path.split("/")[1];
    assert.ok(
      rules.includes(`match /${collectionName}/`),
      `Missing match block for collection /${collectionName}/`
    );
  }
});

test("bootstrapped admin requires verified email check (anti-email-spoofing)", () => {
  assert.match(rules, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rules, /request\.auth\.token\.email(?:\.lower\(\))?\s*==\s*'uxui688@gmail\.com'/);
});

test("Dirty Dozen guards: validation blueprints, hasOnly, isValidId, and server timestamp checks present", () => {
  const expectedValidators = [
    "isValidAdminMarker",
    "isValidWorkspaceUser",
    "isValidAccessRequest",
    "isValidTeam",
    "isValidDecision",
    "isValidRippleNode",
    "isValidAuditLog",
    "isValidAdminIntegrationKey",
    "isValidNotification",
  ];
  for (const fn of expectedValidators) {
    assert.ok(rules.includes(`function ${fn}(`), `Missing validator ${fn}`);
  }
  assert.match(rules, /isValidId\(/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /==\s*request\.time/);
  assert.match(rules, /existsAfter\(/);
});
