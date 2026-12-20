/** The bits of the Credential Management API we use (not in TypeScript's DOM types). */
type PasswordCredentialConstructor = new (data: {
  id: string;
  password: string;
  name?: string;
}) => Credential;

/**
 * Asks the browser's password manager to save (or update) these credentials.
 *
 * WHY: browsers detect a login by watching a form submit and a page navigation. In
 * a single-page app the "navigation" is a client-side route change, which some
 * browsers miss, so they never offer to save. Chromium-based browsers expose
 * `PasswordCredential` for exactly this case; the browser still shows its own
 * prompt and the user decides. Other browsers fall back to their form heuristics,
 * helped by the `autocomplete="username"` / `current-password` attributes.
 *
 * The password goes to the browser's own vault, never to localStorage or our API.
 * Best effort: any failure is ignored, it must never break signing in.
 */
export function offerToSavePassword(
  id: string,
  password: string,
  name?: string,
): void {
  const Ctor = (
    globalThis as unknown as {
      PasswordCredential?: PasswordCredentialConstructor;
    }
  ).PasswordCredential;
  const container = (globalThis as { navigator?: Navigator }).navigator
    ?.credentials;
  if (!Ctor || !container) {
    return;
  }
  try {
    container.store(new Ctor({ id, password, name })).catch(() => undefined);
  } catch {
    // Constructor can throw on invalid input; saving is optional.
  }
}
