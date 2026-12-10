import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const draftSource = readFileSync(
  new URL("../components/bridge-deploy-draft.ts", import.meta.url),
  "utf8"
);
const formSource = readFileSync(
  new URL("../components/BridgeDeployForm.tsx", import.meta.url),
  "utf8"
);

test("bridge deploy draft keeps the SSH private key out of session storage", () => {
  assert.ok(!draftSource.includes("sshKey"));
  assert.ok(draftSource.includes('const DRAFT_KEY = "bridge-deploy-draft-v2";'));
  assert.ok(draftSource.includes('const LEGACY_DRAFT_KEY = "bridge-deploy-draft-v1";'));
  assert.ok(draftSource.includes("if (!legacyPurged) {"));
  assert.ok(draftSource.includes("window.sessionStorage.removeItem(LEGACY_DRAFT_KEY);"));
});

test("bridge deploy form holds the SSH key in component memory only", () => {
  assert.ok(formSource.includes('const [sshKey, setSshKey] = useState("");'));
  assert.ok(formSource.includes("value={sshKey}"));
  assert.ok(formSource.includes("onChange={(event) => setSshKey(event.target.value)}"));
  assert.ok(!formSource.includes("draft.sshKey"));
  assert.ok(!formSource.includes('updateField("sshKey"'));
  assert.ok(formSource.includes('name="sshKey"'));
});