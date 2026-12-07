import { config } from "./config.js";

/**
 * Agent Vault client — FairGate's Track 2 integration surface.
 *
 * Agent Vault (by Self Labs) lets an agent sign in to regular websites
 * without ever holding the password: the operator stores the login in
 * their vault, the agent drives a browser that runs inside the vault
 * proxy, fills the form with MOCK TOKENS, and the proxy swaps in the real
 * values at fill time. Logins fill only on the site they are registered
 * for (URL locking), and the site must be a public https address.
 *
 * This client speaks MCP (JSON-RPC over streamable HTTP) to the HOSTED
 * Agent Vault MCP server. It is our own code — no Agent Vault package is
 * downloaded or executed locally. Auth is the bearer token from the
 * one-time OAuth sign-in in a browser (dashboard: Connected apps), or a
 * dashboard API key used as the bearer.
 *
 * Tool names and argument shapes follow the official tool reference
 * (docs.agentvault.io/mcp/tool-reference): get_token_catalog, open_page,
 * fill_login, click, get_session_outcome, snapshot_page, close_session.
 * On the hosted server, a result's trailing text carries the browser
 * session handle ("session: s_…"), which must be passed on later calls.
 */

const PAIRING_CODE_RE = /FG-[0-9A-F]{10}/;
const SESSION_RE = /session:\s*(s_[A-Za-z0-9_-]+)/;

export class VaultClient {
  constructor({ url = config.vaultMcpUrl, accessToken = config.vaultAccessToken, fetchImpl = fetch } = {}) {
    if (!accessToken) {
      throw new Error(
        "AGENTVAULT_ACCESS_TOKEN is not set. Connect once in a browser (hosted MCP OAuth sign-in) " +
        "or create a dashboard API key, grant it the console login, and set the token in .env.",
      );
    }
    this.url = url;
    this.accessToken = accessToken;
    this.fetch = fetchImpl;
    this.nextId = 1;
    this.session = null;
    this.initialized = false;
  }

  async #rpc(method, params) {
    const id = this.nextId++;
    const res = await this.fetch(this.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${this.accessToken}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    if (!res.ok) throw new Error(`Agent Vault MCP HTTP ${res.status}: ${await res.text().catch(() => "")}`);
    const text = await res.text();
    const messages = parseRpcMessages(text);
    const msg = messages.find((m) => m.id === id) || messages[messages.length - 1];
    if (!msg) throw new Error("Agent Vault MCP: empty response");
    if (msg.error) throw new Error(`Agent Vault MCP error: ${JSON.stringify(msg.error)}`);
    return msg.result;
  }

  async #notify(method, params) {
    await this.fetch(this.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${this.accessToken}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", method, params }),
    }).catch(() => {});
  }

  async initialize() {
    if (this.initialized) return;
    await this.#rpc("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "fairgate-agent", version: "1.0.0" },
    });
    await this.#notify("notifications/initialized", {});
    this.initialized = true;
  }

  /**
   * Call one vault tool. Returns the concatenated text items of the result
   * and captures the browser session handle for later calls.
   */
  async callTool(name, args = {}) {
    await this.initialize();
    const finalArgs = { ...args };
    if (this.session && finalArgs.session === undefined) finalArgs.session = this.session;
    const result = await this.#rpc("tools/call", { name, arguments: finalArgs });
    const texts = (result?.content || [])
      .filter((c) => c.type === "text")
      .map((c) => c.text);
    const joined = texts.join("\n");
    const m = joined.match(SESSION_RE);
    if (m) this.session = m[1];
    if (result?.isError) throw new Error(`Agent Vault tool ${name} failed: ${joined}`);
    return joined;
  }

  /**
   * The full sign-in: open the operator console in the vault proxy
   * browser, fill the login form with mock tokens (the proxy types the
   * real password — this process never sees it), land on the dashboard
   * and read the pairing code.
   * @returns {Promise<string>} the pairing code shown on the dashboard
   */
  async signInAndGetPairingCode(consoleUrl = config.consoleUrl) {
    const catalogText = await this.callTool("get_token_catalog", { url: consoleUrl });
    const tokens = findLoginTokens(catalogText, consoleUrl);
    if (!tokens) {
      throw new Error(
        "No Agent Vault login is visible for the console URL. The operator must add the console " +
        "login to their vault and grant this connection/key access to it (dashboard: Connected apps / API keys).",
      );
    }

    await this.callTool("open_page", { url: consoleUrl });
    await this.callTool("fill_login", {
      usernameSelector: "#username",
      usernameToken: tokens.username,
      passwordSelector: "#password",
      passwordToken: tokens.password,
    });
    await this.callTool("click", { selector: "#login-submit" });
    await this.callTool("get_session_outcome", {
      successSelector: "#pairing-code",
      failureSelector: "#login-error",
      timeout: 15000,
    });
    const snapshot = await this.callTool("snapshot_page", {});
    const code = snapshot.match(PAIRING_CODE_RE)?.[0];
    await this.callTool("close_session", {}).catch(() => {});
    if (!code) throw new Error("Signed in, but no pairing code was visible on the console dashboard.");
    return code;
  }
}

/** Parse a streamable-HTTP MCP response body (plain JSON or SSE) into messages. */
export function parseRpcMessages(text) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("{")) {
    try { return [JSON.parse(trimmed)]; } catch { return []; }
  }
  const out = [];
  for (const line of trimmed.split("\n")) {
    if (line.startsWith("data:")) {
      try { out.push(JSON.parse(line.slice(5).trim())); } catch { /* keepalive */ }
    }
  }
  return out;
}

/**
 * Find the mock login tokens for a site inside a token-catalog result.
 * The catalog text is JSON; login entries carry a `tokens` object whose
 * values are mock-token strings (e.g. av_login_…_password_…). We search
 * defensively instead of assuming one exact nesting.
 */
export function findLoginTokens(catalogText, _url) {
  const roots = [];
  const tryParse = (s) => { try { roots.push(JSON.parse(s)); } catch { /* not JSON */ } };
  tryParse(catalogText);
  // The hosted server appends a trailing "session: s_…" text item, so the
  // joined result is not pure JSON — also try line-by-line and the widest
  // brace slice.
  for (const line of String(catalogText).split("\n")) tryParse(line);
  const first = catalogText.indexOf("{"), last = catalogText.lastIndexOf("}");
  if (first >= 0 && last > first) tryParse(catalogText.slice(first, last + 1));
  if (!roots.length) return null;
  const candidates = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.tokens && typeof node.tokens === "object") candidates.push(node.tokens);
    for (const v of Object.values(node)) walk(v);
  };
  for (const root of roots) walk(root);
  for (const tokens of candidates) {
    const values = Object.fromEntries(Object.entries(tokens).filter(([, v]) => typeof v === "string"));
    const password = values.password || Object.entries(values).find(([k]) => /password/i.test(k))?.[1];
    const username = values.username || values.email
      || Object.entries(values).find(([k]) => /user|email|login/i.test(k))?.[1];
    if (password && username) return { username, password };
  }
  return null;
}
