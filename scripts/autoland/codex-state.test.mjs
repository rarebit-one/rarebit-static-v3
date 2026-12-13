import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../../.github/scripts/codex-state.mjs";

const sha = "a".repeat(40);
function summary(changes = {}) {
  const code_review = { status: "completed", commit_sha: sha, has_any_findings: false,
    has_unresolved_findings: false, ...changes };
  return { user: { id: 199175422, type: "Bot", login: "chatgpt-codex-connector[bot]" },
    performed_via_github_app: { id: 1144995 },
    body: "<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 " +
      JSON.stringify({code_review}) + " -->\nSummary" };
}

test("completed review for the exact commit, including resolved findings", () => {
  assert.equal(evaluate([summary()], sha), "success");
  assert.equal(evaluate([summary({has_any_findings:true})], sha), "success");
  assert.equal(evaluate([summary({has_unresolved_findings:true})], sha), "failure");
});
test("a copied comment, stale SHA or unfinished review cannot clear a PR", () => {
  for (const comment of [{...summary(), user:{login:"chatgpt-codex-connector[bot]"}},
    {...summary(), performed_via_github_app:null}, summary({commit_sha:"b".repeat(40)}),
    summary({status:"in_progress"}), summary({status:"failed"})]) {
    assert.equal(evaluate([comment], sha), "pending");
  }
  assert.equal(evaluate([], sha), "pending");
});
test("ambiguous, malformed or incomplete state fails closed", () => {
  assert.throws(() => evaluate([summary(), summary()], sha));
  assert.throws(() => evaluate([summary({has_unresolved_findings:null})], sha));
  assert.throws(() => evaluate([summary({has_any_findings:"false"})], sha));
  assert.throws(() => evaluate([{...summary(), body:summary().body.replace("v1","v2")}], sha));
  assert.throws(() => evaluate([{...summary(), body:summary().body.replace("code_review","bad\"")}], sha));
});

test("the app identity and current review are both required", () => {
  const original = summary();
  const impostor = { ...original, performed_via_github_app: { id: 7 } };
  assert.equal(evaluate([impostor], sha), "pending");
  assert.equal(evaluate([impostor, summary({has_unresolved_findings:true})], sha), "failure");
  assert.equal(evaluate([original], "b".repeat(40)), "pending");
  assert.throws(() => evaluate([original], sha.slice(0,7)));
  assert.throws(() => evaluate([{...original, body:original.body + "\n" + original.body}], sha));
});
