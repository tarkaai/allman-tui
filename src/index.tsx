#!/usr/bin/env bun
import { render } from "ink";
import { App } from "./app.tsx";
import { findAccounts } from "./lib/allman.ts";
import { resolveBin, resolveStore, spawnAllmanSync } from "./lib/cli.ts";
import { reloginAccount } from "./lib/cli-contract.ts";

type StatusEntry = {
  profileId: string;
  slug: string | null;
  name: string | null;
  status: string;
  cookiesValid: boolean;
};

/**
 * Shell out to `allman status --json` and return the parsed entries.
 * Returns [] on any failure (missing binary, no accounts, parse error) — the
 * caller treats that as "run login".
 */
function readStatuses(): StatusEntry[] {
  const result = spawnAllmanSync(["status", "--json"]);
  if (result.status !== 0) return [];
  try {
    const parsed = JSON.parse(result.stdout.trim() || "[]");
    return Array.isArray(parsed) ? (parsed as StatusEntry[]) : [];
  } catch {
    return [];
  }
}

/**
 * @param account The account being re-authenticated (see `reloginAccount`).
 *   Omit for a first-time login into an empty store.
 */
function runLogin(reason: string, account?: string): boolean {
  // Hand stdio to the allman CLI so its native login flow (browser auth,
  // prompts, etc.) can run unmodified. Ink hasn't been mounted yet so the
  // terminal is in cooked mode and the CLI gets a clean tty.
  process.stdout.write(
    `\n  Welcome to allman-tui.\n  ${reason}\n\n` +
      `  This tool accesses your LinkedIn account on your behalf.\n` +
      `  You are responsible for compliance with LinkedIn's Terms of Service.\n` +
      `  All data stays on your machine.\n\n` +
      `  (Press Ctrl-C to cancel.)\n\n`
  );
  const result = spawnAllmanSync(["login"], { stdio: "inherit", account });
  if (result.error) {
    process.stderr.write(`\nallman-tui: failed to start login: ${result.error.message}\n`);
    return false;
  }
  if (typeof result.status === "number" && result.status !== 0) {
    process.stderr.write(`\nallman-tui: login exited with code ${result.status}\n`);
    return false;
  }
  if (result.signal) {
    process.stderr.write(`\nallman-tui: login terminated by ${result.signal}\n`);
    return false;
  }
  process.stdout.write("\n  Login complete. Loading inbox…\n\n");
  return true;
}

function main() {
  let storePath: string;
  let binPath: string;
  try {
    storePath = resolveStore();
    binPath = resolveBin();
  } catch (err) {
    process.stderr.write(
      `allman-tui: ${err instanceof Error ? err.message : String(err)}\n` +
        `\n` +
        `  ALLMAN_STORE  absolute path to your .allman directory\n` +
        `  ALLMAN_BIN    absolute path to the standalone allman binary\n`
    );
    process.exit(1);
  }

  // The login flow needs a real TTY (it may prompt or open a browser), and
  // so does Ink, so check up front before either path is taken.
  if (!process.stdin.isTTY) {
    process.stderr.write("allman-tui: must be run in a TTY\n");
    process.exit(1);
  }

  let accounts = findAccounts(storePath);
  if (accounts.length === 0) {
    if (!runLogin(`No accounts in ${storePath} yet — running first-time login.`)) {
      process.exit(1);
    }
    accounts = findAccounts(storePath);
    if (accounts.length === 0) {
      process.stderr.write(
        `allman-tui: still no accounts in ${storePath} after login. ` +
          `Try running \`${binPath} --store ${storePath} login\` directly.\n`
      );
      process.exit(1);
    }
  }

  // Pick the first account, or honor ALLMAN_ACCOUNT.
  const wanted = process.env.ALLMAN_ACCOUNT;
  const pick = (list: typeof accounts) =>
    (wanted && list.find((a) => a.slug === wanted || a.profileId === wanted)) || list[0];
  let account = pick(accounts);

  // Check that the chosen account's LinkedIn cookies are still valid. Expired
  // sessions would otherwise manifest as mysterious 401s during auto-sync,
  // with the TUI stuck on an empty inbox. Trigger login here so the browser
  // flow runs before Ink takes over the terminal.
  if (account) {
    const current = account;
    const statuses = readStatuses();
    const entry = statuses.find(
      (s) => s.profileId === current.profileId || s.slug === current.slug
    );
    if (entry && !entry.cookiesValid) {
      const who = entry.name || entry.slug || entry.profileId;
      const named = reloginAccount(current);
      if (!runLogin(`Session for ${who} has expired — re-authenticating.`, named)) {
        process.exit(1);
      }
      // Re-read accounts so AUTH.json updates from the login flow are picked up.
      accounts = findAccounts(storePath);
      account = pick(accounts);
    }
  }

  if (!account) {
    process.stderr.write("allman-tui: account not found\n");
    process.exit(1);
  }

  const { waitUntilExit } = render(<App account={account} />, {
    exitOnCtrlC: true,
  });
  waitUntilExit().then(() => process.exit(0));
}

main();
