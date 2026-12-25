export type InstallationBlockReason = "unsaved" | "saving" | "closing";

export type UpdateProtectionState = {
  dirty: boolean;
  mutationPending: boolean;
  savePending: boolean;
  documentClosing: boolean;
  closePromptActive: boolean;
};

export function getInstallationBlockReason(state: UpdateProtectionState): InstallationBlockReason | undefined {
  if (state.savePending) return "saving";
  if (state.documentClosing || state.closePromptActive) return "closing";
  if (state.dirty || state.mutationPending) return "unsaved";
  return undefined;
}
