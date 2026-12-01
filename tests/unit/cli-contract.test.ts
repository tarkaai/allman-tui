/**
 * The TUI's dependencies on allman CLI behaviour (not on its JSON output).
 * The stderr strings below are the messages allman-cli 0.8.0 prints; hosts and
 * names are synthetic.
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { buildArgv } from "../../src/lib/cli.ts";
import { proxyProblem, reloginAccount } from "../../src/lib/cli-contract.ts";

describe("reloginAccount", () => {
  it("names the account by its slug", () => {
    expect(reloginAccount({ slug: "casey-example", profileId: "ACoSYNTH0001" })).toBe(
      "casey-example"
    );
  });

  it("passes nothing when the 'slug' is only the profile-id fallback", () => {
    // findAccounts() uses the directory name when the store has no alias.
    expect(reloginAccount({ slug: "ACoSYNTH0001", profileId: "ACoSYNTH0001" })).toBeUndefined();
  });

  it("passes nothing for an empty slug", () => {
    expect(reloginAccount({ slug: "  ", profileId: "ACoSYNTH0001" })).toBeUndefined();
  });
});

describe("the login command line", () => {
  let previousStore: string | undefined;
  beforeEach(() => {
    previousStore = process.env.ALLMAN_STORE;
    process.env.ALLMAN_STORE = "/tmp/synthetic-store";
  });
  afterEach(() => {
    if (previousStore === undefined) delete process.env.ALLMAN_STORE;
    else process.env.ALLMAN_STORE = previousStore;
  });

  it("re-login names the account", () => {
    const account = reloginAccount({ slug: "casey-example", profileId: "ACoSYNTH0001" });
    const argv = buildArgv(["login"], { account });
    expect(argv.slice(0, 2)).toEqual(["--account", "casey-example"]);
    expect(argv.at(-1)).toBe("login");
    expect(argv).toContain("--store");
  });

  it("first-time login stays unnamed", () => {
    const argv = buildArgv(["login"], {});
    expect(argv).not.toContain("--account");
    expect(argv.at(-1)).toBe("login");
  });
});

describe("proxyProblem", () => {
  it("recognises an unreachable proxy", () => {
    const stderr =
      "⚠ Could not reach LinkedIn through the account proxy proxy.example:8080 (ECONNREFUSED ECONNREFUSED). " +
      "Not retried over a direct connection. Check the proxy, or change it with `allman login --proxy <host:port>` " +
      "(remove it with `--no-proxy`).\n";
    expect(proxyProblem(stderr)).toBe("proxy proxy.example:8080 is unreachable");
  });

  it("recognises a proxy refusing the connection", () => {
    const stderr =
      "⚠ The account proxy proxy.example:8080 refused to connect to www.linkedin.com (HTTP 403) — this response " +
      "most likely came from the proxy, not from LinkedIn, so check the proxy before re-logging in.";
    expect(proxyProblem(stderr)).toBe("proxy proxy.example:8080 refused the connection");
  });

  it("recognises rejected proxy credentials", () => {
    const stderr =
      "The account proxy proxy.example:8080 rejected the credentials (HTTP 407). Not retried over a direct " +
      "connection. Update them with `allman login --proxy <host:port:user:pass>`.";
    expect(proxyProblem(stderr)).toBe("proxy proxy.example:8080 rejected its credentials");
  });

  it("recognises a NO_PROXY refusal", () => {
    const stderr =
      'The NO_PROXY environment variable ("*") exempts www.linkedin.com from proxying, which would send this ' +
      "account's traffic around its proxy proxy.example:8080. Request not sent.";
    expect(proxyProblem(stderr)).toMatch(/NO_PROXY/);
  });

  it("copes with a message split across lines", () => {
    expect(proxyProblem("Could not reach LinkedIn through the account\nproxy [::1]:3128 (ETIMEDOUT).")).toBe(
      "proxy [::1]:3128 is unreachable"
    );
  });

  it("ignores everything else listen writes to stderr", () => {
    for (const noise of [
      "",
      "Streaming NDJSON events to stdout. Ctrl+C to stop.",
      "LinkedIn session expired. Run `allman login` to re-authenticate.",
      "SSE reconnecting in 2000ms (attempt 2)",
      "Proxy configured: proxy.example:8080",
    ]) {
      expect(proxyProblem(noise)).toBeNull();
    }
  });

  it("never describes a proxy problem as a sign-in problem", () => {
    const messages = [
      proxyProblem("through the account proxy proxy.example:8080 (ECONNREFUSED). change it with `allman login --proxy`"),
      proxyProblem("The account proxy proxy.example:8080 refused to connect to www.linkedin.com (HTTP 401)"),
    ];
    for (const m of messages) expect(m).not.toMatch(/login|sign|session|expired/i);
  });
});
