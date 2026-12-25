import assert from "node:assert/strict";
import test from "node:test";
import { getInstallationBlockReason } from "../src/updateProtection.ts";

const cleanDocument = {
  dirty: false,
  mutationPending: false,
  savePending: false,
  documentClosing: false,
  closePromptActive: false,
};

test("a saved, idle document does not block update installation", () => {
  assert.equal(getInstallationBlockReason(cleanDocument), undefined);
});

test("unsaved document changes block installation", () => {
  assert.equal(getInstallationBlockReason({ ...cleanDocument, dirty: true }), "unsaved");
});

test("pending document mutations block installation", () => {
  assert.equal(getInstallationBlockReason({ ...cleanDocument, mutationPending: true }), "unsaved");
});

test("an active save blocks installation even if the document was clean", () => {
  assert.equal(getInstallationBlockReason({ ...cleanDocument, savePending: true }), "saving");
});

test("closing a document blocks installation", () => {
  assert.equal(getInstallationBlockReason({ ...cleanDocument, documentClosing: true }), "closing");
});

test("an active close prompt blocks installation", () => {
  assert.equal(getInstallationBlockReason({ ...cleanDocument, closePromptActive: true }), "closing");
});

test("canceling a close prompt leaves dirty changes blocked", () => {
  assert.equal(getInstallationBlockReason({ ...cleanDocument, dirty: true }), "unsaved");
});

test("save progress remains the displayed blocker during a close prompt", () => {
  assert.equal(getInstallationBlockReason({ ...cleanDocument, savePending: true, closePromptActive: true }), "saving");
});
