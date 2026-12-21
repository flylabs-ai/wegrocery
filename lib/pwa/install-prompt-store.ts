export const INSTALL_PROMPT_STATE_EVENT = "wegrocery:install-prompt-state";

export function subscribeInstallPromptState(target: EventTarget, callback: () => void): () => void {
  const listener = () => callback();
  target.addEventListener(INSTALL_PROMPT_STATE_EVENT, listener);
  return () => target.removeEventListener(INSTALL_PROMPT_STATE_EVENT, listener);
}
