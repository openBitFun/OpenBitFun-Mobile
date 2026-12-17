import test from "node:test";
import assert from "node:assert/strict";
import { activeModelSettings, modelSetupState } from "./modelSetup.ts";
import type { PublicModelConfig, SaveModelSettingsInput } from "../runtime/bridge";

const saved: PublicModelConfig = {
  mode: "byo", providerFormat: "openai", baseUrl: "https://example.org/v1", model: "m",
  managedEndpoint: "https://managed.example.org", managedModel: "default",
  hasApiKey: true, hasManagedToken: true, ready: true, activeLabel: "m", readinessHint: "",
};

test("a connection check applies only to the saved active configuration", () => {
  assert.ok(modelSetupState(saved, saved).configured);
  for (const changes of [{ model: "new" }, { providerFormat: "gemini" }, { apiKey: "new" }, { mode: "managed" }] as const) {
    assert.equal(modelSetupState(saved, { ...saved, ...changes }).configured, false);
  }
  assert.equal(modelSetupState(saved, { ...saved, mode: "managed" }).status, "未启用");
});

test("empty fields and switching endpoints without a new credential block saving", () => {
  for (const changes of [{ model: " " }, { baseUrl: "" }, { baseUrl: "https://other.example.org" },
    { mode: "managed", managedEndpoint: "https://other.example.org" }] as const) {
    assert.equal(modelSetupState(saved, { ...saved, ...changes }).canSave, false);
  }
  assert.ok(modelSetupState(saved, { ...saved, baseUrl: "https://other.example.org", apiKey: "new" }).canSave);
  assert.ok(modelSetupState(saved, { ...saved, baseUrl: "http://example.org:8080/v1" }).canSave);
  assert.equal(modelSetupState(saved, { ...saved, baseUrl: "https://other.example.org/v1" }).canSave, false);
  assert.equal(modelSetupState({ ...saved, ready: false, hasApiKey: false }, { ...saved, apiKey: " " }).canSave, false);
});

test("saving a tab excludes the other tab's edits and secrets", () => {
  const draft: SaveModelSettingsInput = { ...saved, model: "edit", managedModel: "another", apiKey: "a", managedToken: "b" };
  assert.deepEqual(activeModelSettings(saved, draft), {
    mode: "byo", baseUrl: saved.baseUrl, model: "edit", providerFormat: "openai", apiKey: "a",
  });
  assert.deepEqual(activeModelSettings(saved, { ...draft, mode: "managed" }), {
    mode: "managed", baseUrl: saved.baseUrl, model: saved.model, providerFormat: "openai",
    managedModel: "another", managedEndpoint: saved.managedEndpoint, managedToken: "b",
  });
});
