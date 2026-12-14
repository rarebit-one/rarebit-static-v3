// Tests for callLLM over the headless Claude Code CLI: the arguments it passes,
// JSON extraction for `json: true` callers, and the usage-limit → graceful
// no-op classification. The CLI is replaced through the _setRunner seam, so no
// network call or installed CLI is needed.

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  callLLM,
  hasLLMCredential,
  extractJSON,
  isUsageLimit,
  LLMUsageLimitError,
  DEFAULT_MODEL,
  _setRunner,
} from "./llm.mjs";

const ok = (text) => ({
  code: 0,
  signal: null,
  stdout: JSON.stringify({ type: "result", subtype: "success", is_error: false, result: text }),
  stderr: "",
});

let calls;
let savedModel;

beforeEach(() => {
  calls = [];
  savedModel = process.env.CLAUDE_MODEL;
  delete process.env.CLAUDE_MODEL;
});

afterEach(() => {
  _setRunner();
  if (savedModel === undefined) delete process.env.CLAUDE_MODEL;
  else process.env.CLAUDE_MODEL = savedModel;
});

function stub(response) {
  _setRunner(async (args, opts) => {
    const i = args.indexOf("--system-prompt-file");
    const systemPrompt = i === -1 ? undefined : readFileSync(args[i + 1], "utf8");
    calls.push({ args, opts, systemPrompt });
    return typeof response === "function" ? response(args, opts) : response;
  });
}

const flag = (args, name) => args[args.indexOf(name) + 1];

test("runs the CLI headless: print mode, JSON output, one turn, no tools, prompt on stdin", async () => {
  stub(ok("hello"));
  assert.equal(await callLLM({ system: "be terse", prompt: "say hi" }), "hello");
  const { args, opts, systemPrompt } = calls[0];
  assert.ok(args.includes("-p"));
  assert.equal(flag(args, "--output-format"), "json");
  assert.equal(flag(args, "--max-turns"), "1");
  assert.equal(flag(args, "--tools"), "");
  assert.ok(args.includes("--strict-mcp-config"));
  assert.ok(args.includes("--no-session-persistence"));
  assert.equal(systemPrompt, "be terse");
  assert.equal(opts.input, "say hi");
  assert.ok(!args.includes("say hi"), "the prompt must go on stdin, not argv");
  // Runs in a throwaway directory (no repo CLAUDE.md pulled in), cleaned up after.
  assert.ok(!existsSync(opts.cwd), "temp dir must be removed after the call");
});

test("model comes from CLAUDE_MODEL, else the default", async () => {
  stub(ok("x"));
  await callLLM({ system: "s", prompt: "p" });
  assert.equal(flag(calls[0].args, "--model"), DEFAULT_MODEL);
  process.env.CLAUDE_MODEL = "claude-opus-test";
  await callLLM({ system: "s", prompt: "p" });
  assert.equal(flag(calls[1].args, "--model"), "claude-opus-test");
});

test("temperature and maxTokens are accepted but not forwarded", async () => {
  stub(ok("x"));
  await callLLM({ system: "s", prompt: "p", temperature: 0, maxTokens: 2048 });
  assert.ok(!calls[0].args.some((a) => /temperature|max-tokens/i.test(a)));
});

test("json: true instructs the model and returns the extracted, valid JSON", async () => {
  stub(ok('Here you go:\n```json\n{"a": 1, "b": "two"}\n```'));
  const text = await callLLM({ system: "s", prompt: "p", json: true });
  assert.deepEqual(JSON.parse(text), { a: 1, b: "two" });
  assert.match(calls[0].systemPrompt, /^s\n\nOutput format: reply with exactly ONE JSON object/);
});

test("json: true throws on a reply with no valid JSON object", async () => {
  stub(ok("I cannot help with that."));
  await assert.rejects(callLLM({ system: "s", prompt: "p", json: true }), /valid JSON object/);
});

test("extractJSON: bare, fenced, and wrapped objects; rejects arrays and junk", () => {
  assert.equal(extractJSON('{"x":1}'), '{"x":1}');
  assert.equal(extractJSON('```\n{"x":1}\n```'), '{"x":1}');
  assert.equal(extractJSON('Sure! {"x":{"y":[1,2]}} Hope that helps.'), '{"x":{"y":[1,2]}}');
  assert.throws(() => extractJSON("[1,2]"), /valid JSON object/);
  assert.throws(() => extractJSON("{not json}"), /valid JSON object/);
});

test("a 429 / usage-limit result throws LLMUsageLimitError", async () => {
  stub({
    code: 1,
    signal: null,
    stdout: JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: true,
      api_error_status: 429,
      api_error_type: "rate_limit_error",
      result: "API Error: 429 rate limited",
    }),
    stderr: "",
  });
  await assert.rejects(callLLM({ system: "s", prompt: "p" }), LLMUsageLimitError);
});

test("usage-limit wording without a status is still classified as a limit", () => {
  assert.ok(isUsageLimit({ is_error: true, result: "Claude AI usage limit reached|1765700000" }));
  assert.ok(isUsageLimit({ is_error: true, result: "You've hit your limit · resets 3pm" }));
  assert.ok(isUsageLimit(undefined, "Error: 429 Too Many Requests"));
});

test("a successful reply that mentions rate limits is NOT a usage limit", async () => {
  assert.ok(!isUsageLimit({ is_error: false, result: "We added rate limiting to the API." }));
  stub(ok("We added rate limiting to the API."));
  assert.equal(await callLLM({ system: "s", prompt: "p" }), "We added rate limiting to the API.");
});

test("an auth error fails loudly (plain Error, not a usage limit)", async () => {
  stub({
    code: 1,
    signal: null,
    stdout: JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: true,
      api_error_status: 401,
      api_error_type: "authentication_error",
      result: "Failed to authenticate. API Error: 401 OAuth access token is invalid.",
    }),
    stderr: "",
  });
  await assert.rejects(callLLM({ system: "s", prompt: "p" }), (err) => {
    assert.ok(!(err instanceof LLMUsageLimitError));
    assert.match(err.message, /Claude CLI error 401/);
    return true;
  });
});

test("non-JSON CLI output and empty replies throw", async () => {
  stub({ code: 2, signal: null, stdout: "", stderr: "unknown option --frobnicate" });
  await assert.rejects(callLLM({ system: "s", prompt: "p" }), /exit 2, no JSON result — unknown option/);
  stub(ok("   "));
  await assert.rejects(callLLM({ system: "s", prompt: "p" }), /empty content/);
});

// exitIfUsageLimited calls process.exit, so drive it in a child process.
function runExitHelper(errorExpr) {
  const llm = new URL("./llm.mjs", import.meta.url).href;
  const code = `
    import { exitIfUsageLimited, LLMUsageLimitError } from ${JSON.stringify(llm)};
    exitIfUsageLimited(${errorExpr}, "draft");
    console.log("returned");
    process.exit(1);
  `;
  const env = { ...process.env };
  delete env.GITHUB_STEP_SUMMARY;
  return spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", env });
}

test("exitIfUsageLimited: a usage limit exits 0 with a notice (graceful no-op)", () => {
  const r = runExitHelper('new LLMUsageLimitError("Claude usage limit reached — resets 3pm")');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /::notice title=draft - Claude usage limit::Claude usage limit reached/);
  assert.match(r.stdout, /graceful no-op/);
  assert.doesNotMatch(r.stdout, /returned/);
});

test("exitIfUsageLimited: any other error returns so the caller fails loudly", () => {
  const r = runExitHelper('new Error("Claude CLI error 401")');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /returned/);
  assert.doesNotMatch(r.stdout, /::notice/);
});

test("hasLLMCredential reads CLAUDE_CODE_OAUTH_TOKEN (blank counts as unset)", () => {
  const saved = process.env.CLAUDE_CODE_OAUTH_TOKEN;
  try {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "  ";
    assert.equal(hasLLMCredential(), false);
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "tok";
    assert.equal(hasLLMCredential(), true);
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
    assert.equal(hasLLMCredential(), false);
  } finally {
    if (saved === undefined) delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
    else process.env.CLAUDE_CODE_OAUTH_TOKEN = saved;
  }
});
