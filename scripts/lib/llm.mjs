// Central LLM provider module — the ONE place every content pipeline's LLM call
// lives. The provider lives here: every farm script (field-notes, voice,
// freshness, farm-feed, notebook) calls `callLLM` instead of hand-rolling a
// request, so swapping providers is a one-file change.
//
// Provider: the Claude Code CLI, run headless (`claude -p --output-format json`)
//           on the Claude subscription. Tools, MCP servers and session
//           persistence are all off and it runs in an empty temp directory, so
//           it is a single prompt → reply call with no agent loop and no repo
//           context beyond what the caller puts in the prompt.
// Auth:     CLAUDE_CODE_OAUTH_TOKEN (org secret).
// Model:    the CLAUDE_MODEL Actions variable for ALL calls (default
//           DEFAULT_MODEL below, matching the org's Claude agent workflow) — one
//           model var, no per-script overrides.
// CLI:      `claude` on PATH (the workflows install a pinned version); override
//           the binary with CLAUDE_BIN.
//
// A subscription usage limit / 429 throws LLMUsageLimitError. Callers hand any
// error to `exitIfUsageLimited` first, which turns that one case into a graceful
// no-op (exit 0 with a ::notice:: and a step-summary line) — the same outcome as
// an unset credential — so a spent quota never opens a beat-failure issue.

import { spawn } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const DEFAULT_MODEL = "claude-sonnet-5-6";
const TIMEOUT_MS = 5 * 60 * 1000;

const JSON_INSTRUCTION =
  "\n\nOutput format: reply with exactly ONE JSON object and nothing else — no prose before or after it, no Markdown code fences.";

/** Thrown when the subscription is rate- or usage-limited (HTTP 429 and friends). */
export class LLMUsageLimitError extends Error {
  constructor(message) {
    super(message);
    this.name = "LLMUsageLimitError";
  }
}

/** True when the Claude subscription token is present — callers use this to graceful-no-op. */
export function hasLLMCredential() {
  return Boolean(String(process.env.CLAUDE_CODE_OAUTH_TOKEN ?? "").trim());
}

const USAGE_LIMIT_RE =
  /\b429\b|rate[ _-]?limit|usage limit|hit your (?:usage )?limit|limit (?:reached|exceeded)|out of (?:extra )?usage|insufficient_quota|quota exceeded/i;

/** Pure: does a CLI result object (or raw CLI output) describe a usage limit? */
export function isUsageLimit(result, text = "") {
  if (result && (result.api_error_status === 429 || result.api_error_type === "rate_limit_error")) return true;
  // Only an error result can be a limit — a successful reply that happens to
  // mention "rate limit" in its prose must not be mistaken for one.
  const fromResult = result?.is_error ? [result.result, result.api_error_type] : [];
  const haystack = [...fromResult, text].filter((s) => typeof s === "string").join("\n");
  return USAGE_LIMIT_RE.test(haystack);
}

/**
 * Pure: pull the single JSON object out of a model reply. Strips code fences,
 * then falls back to the outermost {...} span. Returns the re-serialized object;
 * throws if there is no valid JSON object.
 */
export function extractJSON(text) {
  const unfenced = String(text).replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
  const candidates = [unfenced];
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start !== -1 && end > start) candidates.push(unfenced.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return JSON.stringify(parsed);
    } catch {
      // try the next candidate
    }
  }
  throw new Error(`Claude did not return a valid JSON object:\n${String(text).slice(0, 500)}`);
}

// Default runner: spawn the CLI, prompt on stdin, collect stdout/stderr.
function runCLI(args, { input, env, cwd }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || "claude", args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), TIMEOUT_MS);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`could not run the Claude CLI (${err.message}) — is it installed and on PATH?`));
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });
    child.stdin.on("error", () => {}); // the CLI may exit before reading stdin; 'close' reports why
    child.stdin.end(input);
  });
}

let runner = runCLI;
/** Test seam: replace the CLI runner. Call with no argument to restore the real one. */
export function _setRunner(fn) {
  runner = fn ?? runCLI;
}

/**
 * One Claude call via the headless CLI. Returns the assistant reply as a
 * string; with `json: true` the reply is guaranteed to be one valid JSON object
 * (re-serialized). Throws LLMUsageLimitError on a usage limit, and Error on any
 * other failure (non-zero exit, error result, empty reply, invalid JSON).
 *
 * @param {object}  opts
 * @param {string}  opts.system     system prompt (replaces the CLI's default)
 * @param {string}  opts.prompt     user prompt (sent on stdin)
 * @param {number} [opts.maxTokens] accepted for compatibility and IGNORED: the
 *                                   CLI has no per-call output cap flag, and a
 *                                   tight cap would truncate JSON replies.
 * @param {boolean}[opts.json]      require a single JSON object reply
 * @param {number} [opts.temperature] accepted for compatibility and IGNORED: the
 *                                   CLI exposes no sampling controls. Pipelines
 *                                   that must quote input exactly say so in
 *                                   their prompt, and their validators enforce it.
 * @returns {Promise<string>}
 */
export async function callLLM({ system, prompt, json = false }) {
  const model = process.env.CLAUDE_MODEL || DEFAULT_MODEL;
  // An empty working directory: no repo CLAUDE.md/AGENTS.md or project settings
  // get pulled into the context, and the system prompt travels as a file
  // rather than argv (some prompts are long).
  const dir = mkdtempSync(join(tmpdir(), "llm-"));
  try {
    const systemFile = join(dir, "system-prompt.txt");
    writeFileSync(systemFile, json ? `${system}${JSON_INSTRUCTION}` : system);
    const args = [
      "-p",
      "--output-format", "json",
      "--model", model,
      "--max-turns", "1",
      "--tools", "",
      "--strict-mcp-config",
      "--no-session-persistence",
      "--system-prompt-file", systemFile,
    ];
    const env = {
      ...process.env,
      DISABLE_AUTOUPDATER: "1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    };
    const { code, signal, stdout, stderr } = await runner(args, { input: prompt, env, cwd: dir });

    let result;
    try {
      result = JSON.parse(stdout);
    } catch {
      result = undefined;
    }

    if (isUsageLimit(result, result ? "" : `${stdout}\n${stderr}`)) {
      const detail = String(result?.result || stderr || stdout).trim().slice(0, 300);
      throw new LLMUsageLimitError(`Claude usage limit reached — ${detail}`);
    }
    if (!result || typeof result !== "object") {
      const why = signal ? `killed by ${signal}` : `exit ${code}`;
      throw new Error(`Claude CLI ${why}, no JSON result — ${String(stderr || stdout).trim().slice(0, 300)}`);
    }
    if (result.is_error || code !== 0) {
      const status = result.api_error_status ? ` ${result.api_error_status}` : "";
      throw new Error(
        `Claude CLI error${status} (${result.api_error_type ?? result.subtype ?? `exit ${code}`}) — ${String(result.result ?? "").slice(0, 300)}`
      );
    }
    const content = result.result;
    if (typeof content !== "string" || content.trim() === "") {
      throw new Error("Claude returned empty content");
    }
    return json ? extractJSON(content) : content;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * If `err` is a usage limit, end the beat as a graceful no-op: print a notice,
 * note it in the step summary, exit 0. Any other error returns, so the caller
 * keeps its fail-loud path.
 */
export function exitIfUsageLimited(err, tag) {
  if (!(err instanceof LLMUsageLimitError)) return;
  const workflow = process.env.GITHUB_WORKFLOW || tag;
  console.log(`::notice title=${tag} - Claude usage limit::${err.message.replace(/\r?\n/g, " ")}`);
  console.log(`${tag}: Claude subscription usage limit reached — skipping (graceful no-op).`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `### ⏸️ ${workflow} skipped — Claude usage limit\n\n` +
          `The Claude subscription was rate/usage-limited, so \`${tag}\` produced nothing and this run is a no-op. ` +
          "A green run here is NOT evidence that anything was published; the next scheduled run retries.\n\n"
      );
    } catch {
      // best-effort only
    }
  }
  process.exit(0);
}
