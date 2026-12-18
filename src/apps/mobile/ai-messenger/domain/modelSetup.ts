import type { PublicModelConfig, SaveModelSettingsInput } from "../runtime/bridge";

export function modelSetupState(saved: PublicModelConfig, draft: SaveModelSettingsInput) {
  const byo = draft.mode === "byo";
  const endpoint = (byo ? draft.baseUrl : draft.managedEndpoint)?.trim();
  const model = (byo ? draft.model : draft.managedModel)?.trim();
  const secret = (byo ? draft.apiKey : draft.managedToken)?.trim();
  const changedAddress = endpoint !== (byo ? saved.baseUrl : saved.managedEndpoint);
  const changed = changedAddress || !!secret || (byo
    ? draft.providerFormat !== saved.providerFormat || model !== saved.model
    : model !== saved.managedModel);
  const configured = saved.ready && draft.mode === saved.mode && !changed;
  const hasStoredSecret = byo ? saved.hasApiKey : saved.hasManagedToken;
  const requireNewSecret = changedAddress && hasStoredSecret && !secret
    && !sameCredentialHost(endpoint, byo ? saved.baseUrl : saved.managedEndpoint);
  const canSave = !!endpoint && !!model && (!!secret || hasStoredSecret) && !requireNewSecret;
  return {
    configured,
    canSave,
    requireNewSecret,
    status: configured ? "已配置" : changed ? "未保存" : hasStoredSecret ? "未启用" : "未配置",
  };
}

/** Keep a stored credential for transport changes on the same service host. */
function sameCredentialHost(next: string | undefined, previous: string | undefined): boolean {
  if (!next || !previous) return false;
  try {
    return new URL(next).hostname === new URL(previous).hostname;
  } catch {
    return false;
  }
}

// Only save edits for the visible tab. The native API requires BYO metadata in both modes.
export function activeModelSettings(saved: PublicModelConfig, draft: SaveModelSettingsInput): SaveModelSettingsInput {
  if (draft.mode === "managed") {
    return {
      mode: "managed", providerFormat: saved.providerFormat, baseUrl: saved.baseUrl, model: saved.model,
      managedEndpoint: draft.managedEndpoint?.trim(), managedModel: draft.managedModel?.trim(),
      managedToken: draft.managedToken?.trim() || undefined,
    };
  }
  return {
    mode: "byo", providerFormat: draft.providerFormat, baseUrl: draft.baseUrl.trim(), model: draft.model.trim(),
    apiKey: draft.apiKey?.trim() || undefined,
  };
}
