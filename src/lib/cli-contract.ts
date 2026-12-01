/**
 * The few places where the TUI depends on how the allman CLI behaves rather
 * than on its JSON output. Kept together, and pure, so they can be tested
 * without spawning anything.
 */

/**
 * Environment for re-authenticating an account whose session has expired.
 *
 * The login must say which account it is for: the CLI then reuses that
 * account's saved proxy and cookies, and since allman-cli 0.8.0 an unnamed
 * `allman login` is refused when the store has several accounts and one of
 * them has a proxy.
 *
 * It is named by profile id through ALLMAN_ACCOUNT, not `--account <slug>`:
 * every account has a profile id (not every one has an alias), and only
 * `--account` makes `login` create an alias — which would repoint this
 * account's name at someone else if a different person signed in.
 */
export function reloginEnv(account: { profileId: string }): { ALLMAN_ACCOUNT: string } {
  return { ALLMAN_ACCOUNT: account.profileId };
}

/**
 * If a chunk of the CLI's stderr reports a problem with the account's proxy,
 * return a short line to show the user; otherwise null.
 *
 * allman-cli 0.8.0 never falls back to a direct connection when an account has
 * a proxy, so a proxy that is down or refusing leaves `listen` reconnecting
 * forever with nothing on stdout. Without this the TUI would just sit on
 * "starting" or "stale". These are not sign-in problems and must not be shown
 * as one.
 */
export function proxyProblem(stderr: string): string | null {
  const text = stderr.replace(/\s+/g, " ");
  if (/NO_PROXY environment variable/.test(text)) {
    return "NO_PROXY in the environment would bypass this account's proxy — unset it";
  }
  const proxy = /account proxy (\S+)/.exec(text)?.[1]?.replace(/[.,]$/, "");
  if (!proxy) return null;
  if (/rejected the credentials/.test(text)) return `proxy ${proxy} rejected its credentials`;
  if (/refused to connect/.test(text)) return `proxy ${proxy} refused the connection`;
  return `proxy ${proxy} is unreachable`;
}
